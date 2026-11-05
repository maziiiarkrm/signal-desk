import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { Keypair } from '@solana/web3.js';
import type { FastifyInstance } from 'fastify';
import type { TokenMetadataResolver } from './providers/token-metadata.js';
import { createApiApp } from './app.js';

const enabled = process.env.RUN_DB_INTEGRATION === 'true';
const describeDatabase = describe.skipIf(!enabled);
const db = new PrismaClient();

describeDatabase('watchlist catalog PostgreSQL/API integration', () => {
  let app: FastifyInstance | undefined;
  const emailA = `catalog-a-${randomUUID()}@example.test`;
  const emailB = `catalog-b-${randomUUID()}@example.test`;
  const suffix = randomUUID().replaceAll('-', '').slice(0, 20);
  const solanaAddress = 'So11111111111111111111111111111111111111112';
  const evmAddress = `0x${suffix.padEnd(40, 'a').slice(0, 40)}`;
  const monitoredWallet = Keypair.generate().publicKey.toBase58();
  const lookupTraderWallet = Keypair.generate().publicKey.toBase58();
  const previousWorkerToken = process.env.WORKER_INGEST_TOKEN;

  afterAll(async () => {
    await app?.close();
    await db.trade.deleteMany({
      where: { externalId: { startsWith: `solana:helius:${suffix}:` } },
    });
    await db.chainHoldingSnapshot.deleteMany({
      where: { normalizedWalletAddress: monitoredWallet },
    });
    await db.providerSyncState.deleteMany({
      where: { resourceKey: `solana:${monitoredWallet}` },
    });
    await db.wallet.deleteMany({
      where: { chain: 'solana', normalizedAddress: monitoredWallet },
    });
    await db.user.deleteMany({ where: { email: { in: [emailA, emailB] } } });
    await db.$disconnect();
    if (previousWorkerToken === undefined)
      delete process.env.WORKER_INGEST_TOKEN;
    else process.env.WORKER_INGEST_TOKEN = previousWorkerToken;
  });

  it('enforces ownership, wallet/person label rules, legacy confirmation, and unresolved coin persistence', async () => {
    process.env.WORKER_INGEST_TOKEN = `worker-${suffix}`;
    let metadataImageUrl: string | null = 'https://example.test/coin.png';
    const metadataResolver = {
      resolve: async () => ({
        name: null,
        symbol: null,
        imageUrl: metadataImageUrl,
        source: null,
        status: 'unresolved' as const,
        fetchedAt: new Date(),
      }),
    } as TokenMetadataResolver;
    app = await createApiApp({
      prisma: db,
      tokenMetadataResolver: metadataResolver,
    });

    const register = async (email: string) => {
      const response = await app!.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: { email, password: 'correct horse battery staple' },
      });
      expect(response.statusCode).toBe(201);
      const userId = response.json().data.user.id as string;
      return {
        cookie: String(response.headers['set-cookie']).split(';')[0]!,
        csrf: response.json().csrfToken as string,
        userId,
        workspaceId: (await db.workspace.findUniqueOrThrow({
          where: { ownerUserId: userId },
          select: { id: true },
        })).id,
      };
    };
    const userA = await register(emailA);
    const userB = await register(emailB);
    const headers = (user: typeof userA) => ({
      cookie: user.cookie,
      'x-csrf-token': user.csrf,
      'content-type': 'application/json',
    });

    const unauthenticated = await app.inject({
      method: 'GET',
      url: '/api/v1/watchlist/catalog',
    });
    expect(unauthenticated.statusCode).toBe(401);

    const coinLookup = await app.inject({
      method: 'GET',
      url: `/api/v1/coins/lookup/solana/${solanaAddress}`,
    });
    expect(coinLookup.statusCode).toBe(200);
    expect(coinLookup.json().data).toMatchObject({
      network: 'solana',
      address: solanaAddress,
      metadataStatus: 'unresolved',
      metadataImageUrl: 'https://example.test/coin.png',
    });

    const personResponse = await app.inject({
      method: 'POST',
      url: '/api/v1/watchlist/people',
      headers: headers(userA),
      payload: { name: 'Alex' },
    });
    expect(personResponse.statusCode).toBe(201);
    expect(personResponse.json().data.source).toBe('manual');
    const personId = personResponse.json().data.id as string;

    const lookupTraderName = `Lookup trader ${suffix}`;
    const lookupTrader = await app.inject({
      method: 'POST',
      url: '/api/v1/watchlist/people',
      headers: headers(userA),
      payload: {
        name: lookupTraderName,
        wallet: {
          network: 'solana',
          address: lookupTraderWallet,
        },
      },
    });
    expect(lookupTrader.statusCode).toBe(201);
    expect(lookupTrader.json().data).toMatchObject({
      name: lookupTraderName,
      wallets: [
        {
          network: 'solana',
          address: lookupTraderWallet,
          label: null,
        },
      ],
    });
    const catalogAfterLookupSave = await app.inject({
      method: 'GET',
      url: '/api/v1/watchlist/catalog',
      headers: { cookie: userA.cookie },
    });
    expect(catalogAfterLookupSave.json().data.people).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: lookupTraderName }),
      ]),
    );
    expect(catalogAfterLookupSave.json().data.wallets).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ address: lookupTraderWallet }),
      ]),
    );
    expect(catalogAfterLookupSave.json().data.legacyWallets).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ subject: lookupTraderWallet }),
      ]),
    );

    const walletResponse = await app.inject({
      method: 'POST',
      url: '/api/v1/watchlist/wallets',
      headers: headers(userA),
      payload: {
        network: 'solana',
        address: solanaAddress,
        label: 'Trading wallet',
      },
    });
    expect(walletResponse.statusCode).toBe(201);
    const walletId = walletResponse.json().data.id as string;
    expect(walletResponse.json().data.label).toBe('Trading wallet');
    const duplicateWallet = await app.inject({
      method: 'POST',
      url: '/api/v1/watchlist/wallets',
      headers: headers(userA),
      payload: {
        network: 'solana',
        address: solanaAddress,
        label: 'Duplicate',
      },
    });
    expect(duplicateWallet.statusCode).toBe(409);

    const foreignAssignment = await app.inject({
      method: 'PATCH',
      url: `/api/v1/watchlist/wallets/${walletId}`,
      headers: headers(userB),
      payload: { personId },
    });
    expect(foreignAssignment.statusCode).toBe(404);

    const assigned = await app.inject({
      method: 'PATCH',
      url: `/api/v1/watchlist/wallets/${walletId}`,
      headers: headers(userA),
      payload: { personId },
    });
    expect(assigned.statusCode).toBe(200);
    expect(assigned.json().data).toMatchObject({ personId, label: null });

    const lockedLabel = await app.inject({
      method: 'PATCH',
      url: `/api/v1/watchlist/wallets/${walletId}`,
      headers: headers(userA),
      payload: { label: 'Separate wallet name' },
    });
    expect(lockedLabel.statusCode).toBe(409);

    const missingDetachLabel = await app.inject({
      method: 'PATCH',
      url: `/api/v1/watchlist/wallets/${walletId}`,
      headers: headers(userA),
      payload: { personId: null },
    });
    expect(missingDetachLabel.statusCode).toBe(400);

    const detached = await app.inject({
      method: 'PATCH',
      url: `/api/v1/watchlist/wallets/${walletId}`,
      headers: headers(userA),
      payload: { personId: null, label: 'New wallet label' },
    });
    expect(detached.statusCode).toBe(200);
    expect(detached.json().data).toMatchObject({
      personId: null,
      label: 'New wallet label',
    });

    await app.inject({
      method: 'PATCH',
      url: `/api/v1/watchlist/wallets/${walletId}`,
      headers: headers(userA),
      payload: { personId },
    });
    const foreignTraderDelete = await app.inject({
      method: 'DELETE',
      url: `/api/v1/watchlist/people/${personId}`,
      headers: headers(userB),
      payload: {},
    });
    expect(foreignTraderDelete.statusCode).toBe(404);
    expect(
      await db.watchlistWallet.findUnique({ where: { id: walletId } }),
    ).toMatchObject({ personId });

    const deleteTrader = await app.inject({
      method: 'DELETE',
      url: `/api/v1/watchlist/people/${personId}`,
      headers: headers(userA),
      payload: {},
    });
    expect(deleteTrader.statusCode).toBe(204);
    expect(
      await db.watchlistWallet.findUnique({ where: { id: walletId } }),
    ).toBeNull();
    expect(await db.watchlistPerson.findUnique({ where: { id: personId } })).toBeNull();

    const existingTrader = await app.inject({ method: 'POST', url: '/api/v1/watchlist/people', headers: headers(userA), payload: { name: `Existing Trader ${suffix}` } });
    expect(existingTrader.statusCode).toBe(201);
    const convertExistingAddress = Keypair.generate().publicKey.toBase58();
    const convertExistingWallet = await app.inject({ method: 'POST', url: '/api/v1/watchlist/wallets', headers: headers(userA), payload: { network: 'solana', address: convertExistingAddress, label: 'Wallet before conversion' } });
    expect(convertExistingWallet.statusCode).toBe(201);
    const assignedToTrader = await app.inject({
      method: 'POST', url: `/api/v1/watchlist/wallets/${convertExistingWallet.json().data.id}/assign-trader`,
      headers: headers(userA), payload: { personId: existingTrader.json().data.id },
    });
    expect(assignedToTrader.statusCode).toBe(200);
    expect(assignedToTrader.json().data).toMatchObject({ person: { id: existingTrader.json().data.id, name: `Existing Trader ${suffix}` }, wallet: { personId: existingTrader.json().data.id, label: null } });
    const duplicateAssignment = await app.inject({
      method: 'POST', url: `/api/v1/watchlist/wallets/${convertExistingWallet.json().data.id}/assign-trader`,
      headers: headers(userA), payload: { personId: existingTrader.json().data.id },
    });
    expect(duplicateAssignment.statusCode).toBe(409);
    expect(duplicateAssignment.json().error.message).toContain(`“Existing Trader ${suffix}”`);

    const convertNewAddress = Keypair.generate().publicKey.toBase58();
    const convertNewWallet = await app.inject({ method: 'POST', url: '/api/v1/watchlist/wallets', headers: headers(userA), payload: { network: 'solana', address: convertNewAddress, label: 'Create trader from wallet' } });
    const createAndAssign = await app.inject({
      method: 'POST', url: `/api/v1/watchlist/wallets/${convertNewWallet.json().data.id}/assign-trader`,
      headers: headers(userA), payload: { name: `Created from wallet ${suffix}` },
    });
    expect(createAndAssign.statusCode).toBe(200);
    expect(createAndAssign.json().data).toMatchObject({
      person: { name: `Created from wallet ${suffix}`, source: 'manual', wallets: [{ id: convertNewWallet.json().data.id }] },
      wallet: { id: convertNewWallet.json().data.id, personId: createAndAssign.json().data.person.id, label: null },
    });
    expect(await db.watchlistPerson.count({ where: { workspaceId: userA.workspaceId, name: `Created from wallet ${suffix}` } })).toBe(1);

    const coinResponse = await app.inject({
      method: 'POST',
      url: '/api/v1/watchlist/coins',
      headers: headers(userA),
      payload: { network: 'robinhood', address: evmAddress, alias: 'My coin' },
    });
    expect(coinResponse.statusCode).toBe(201);
    expect(coinResponse.json().data).toMatchObject({
      network: 'robinhood',
      normalizedAddress: evmAddress.toLowerCase(),
      alias: 'My coin',
      metadataName: null,
      metadataSymbol: null,
      metadataStatus: 'unresolved',
    });
    const duplicateCoin = await app.inject({
      method: 'POST',
      url: '/api/v1/watchlist/coins',
      headers: headers(userA),
      payload: { network: 'robinhood', address: evmAddress },
    });
    expect(duplicateCoin.statusCode).toBe(409);
    expect(coinResponse.json().data.metadataImageUrl).toBe('https://example.test/coin.png');
    const unauthorizedRefresh = await app.inject({ method: 'POST', url: `/api/v1/watchlist/coins/${coinResponse.json().data.id}/refresh-metadata`, headers: headers(userB), payload: {} });
    expect(unauthorizedRefresh.statusCode).toBe(404);
    metadataImageUrl = null;
    const refreshWithoutImage = await app.inject({ method: 'POST', url: `/api/v1/watchlist/coins/${coinResponse.json().data.id}/refresh-metadata`, headers: headers(userA), payload: {} });
    expect(refreshWithoutImage.statusCode).toBe(200);
    expect(refreshWithoutImage.json().data.metadataImageUrl).toBe('https://example.test/coin.png');
    metadataImageUrl = 'https://example.test/coin.png';

    const solanaCoin = await app.inject({
      method: 'POST',
      url: '/api/v1/watchlist/coins',
      headers: headers(userA),
      payload: { network: 'solana', address: solanaAddress },
    });
    expect(solanaCoin.statusCode).toBe(201);
    const monitoringWalletEntry = await app.inject({
      method: 'POST',
      url: '/api/v1/watchlist/wallets',
      headers: headers(userA),
      payload: {
        network: 'solana',
        address: monitoredWallet,
        label: 'Monitoring integration wallet',
      },
    });
    expect(monitoringWalletEntry.statusCode).toBe(201);

    const observation = {
      provider: 'helius',
      network: 'solana',
      walletAddress: monitoredWallet,
      observedAt: '2026-10-30T12:00:00.000Z',
      cursor: `signature-${suffix}`,
      capabilities: { holdings: 'supported', trades: 'supported' },
      holdings: [
        {
          tokenAddress: solanaAddress,
          tokenSymbol: 'WSOL',
          quantity: '1.25',
        },
      ],
      trades: [
        {
          externalId: `helius:${suffix}:buy`,
          providerTradeId: `helius:${suffix}:buy`,
          transactionId: `signature-${suffix}`,
          eventIndex: 0,
          tokenAddress: solanaAddress,
          tokenSymbol: 'WSOL',
          side: 'buy',
          amount: '1.25',
          tradedAt: '2026-10-30T11:59:00.000Z',
          sourceTimestamp: '2026-10-30T11:59:00.000Z',
        },
      ],
    };
    const workerHeaders = {
      'x-worker-token': process.env.WORKER_INGEST_TOKEN!,
    };
    const ingest = () =>
      app!.inject({
        method: 'POST',
        url: '/internal/v1/chain-monitoring/observations',
        headers: workerHeaders,
        payload: observation,
      });
    const firstIngest = await ingest();
    expect(firstIngest.statusCode).toBe(200);
    expect(firstIngest.json().data).toMatchObject({
      tradesWritten: 1,
      holdingsWritten: 1,
    });
    const replayIngest = await ingest();
    expect(replayIngest.statusCode).toBe(200);
    expect(replayIngest.json().data).toMatchObject({
      tradesWritten: 0,
      holdingsWritten: 0,
    });
    expect(
      await db.trade.count({
        where: { externalId: `solana:helius:${suffix}:buy` },
      }),
    ).toBe(1);
    expect(
      await db.chainHoldingSnapshot.count({
        where: {
          normalizedWalletAddress: monitoredWallet,
          normalizedTokenAddress: solanaAddress,
        },
      }),
    ).toBe(1);
    expect(
      await db.providerSyncState.findUnique({
        where: {
          provider_resourceKey: {
            provider: 'helius',
            resourceKey: `solana:${monitoredWallet}`,
          },
        },
      }),
    ).toMatchObject({
      cursor: `signature-${suffix}`,
      holdingsStatus: 'supported',
      tradesStatus: 'supported',
      lastErrorCode: null,
    });

    const legacyWallet = await db.watchlistEntry.create({
      data: {
        userId: userA.userId,
        workspaceId: userA.workspaceId,
        kind: 'wallet',
        subject: evmAddress.toLowerCase(),
        label: 'Old label is not reused',
      },
    });
    const legacyConvert = await app.inject({
      method: 'POST',
      url: `/api/v1/watchlist/legacy-wallets/${legacyWallet.id}/convert`,
      headers: headers(userA),
      payload: { network: 'robinhood', label: 'Confirmed Robinhood wallet' },
    });
    expect(legacyConvert.statusCode).toBe(201);
    expect(legacyConvert.json().data).toMatchObject({
      network: 'robinhood',
      normalizedAddress: evmAddress.toLowerCase(),
      label: 'Confirmed Robinhood wallet',
    });
    expect(
      await db.watchlistEntry.findUnique({ where: { id: legacyWallet.id } }),
    ).toBeNull();

    const userBList = await app.inject({
      method: 'GET',
      url: '/api/v1/watchlist/catalog',
      headers: { cookie: userB.cookie },
    });
    expect(userBList.json().data).toMatchObject({
      people: [],
      wallets: [],
      coins: [],
    });
    const importedWallet = Keypair.generate().publicKey.toBase58();
    const importRequest = {
      name: `FOMO Trader ${suffix}`,
      avatarUrl: 'https://example.test/trader.png',
      wallets: [{ network: 'solana', address: importedWallet }, { network: 'robinhood', address: `0x${'b'.repeat(40)}` }],
    };
    const imported = await app.inject({ method: 'POST', url: '/api/v1/watchlist/people/import', headers: headers(userA), payload: importRequest });
    expect(imported.statusCode).toBe(201);
    expect(imported.json().data.wallets).toHaveLength(2);
    expect(imported.json().data.workspaceId).toBe(userA.workspaceId);
    expect(imported.json().data.avatarUrl).toBe('https://example.test/trader.png');
    expect(imported.json().data.source).toBe('manual');
    const refreshedAvatar = await app.inject({ method: 'POST', url: '/api/v1/watchlist/people/import', headers: headers(userA), payload: { ...importRequest, avatarUrl: 'https://example.test/new-picture.png' } });
    expect(refreshedAvatar.statusCode).toBe(201);
    expect(refreshedAvatar.json().data).toMatchObject({ id: imported.json().data.id, avatarUrl: 'https://example.test/new-picture.png' });
    const conflicting = await app.inject({ method: 'POST', url: '/api/v1/watchlist/people/import', headers: headers(userA), payload: { ...importRequest, name: `Duplicate ${suffix}` } });
    expect(conflicting.statusCode).toBe(409);
    expect(await db.watchlistPerson.findFirst({ where: { userId: userA.userId, name: `Duplicate ${suffix}` } })).toBeNull();
    const separateWorkspace = await app.inject({ method: 'POST', url: '/api/v1/watchlist/people/import', headers: headers(userB), payload: importRequest });
    expect(separateWorkspace.statusCode).toBe(201);
    expect(separateWorkspace.json().data.workspaceId).toBe(userB.workspaceId);
    // Simulate pre-provenance imports without guessing their original source.
    await db.watchlistPerson.updateMany({ where: { id: { in: [imported.json().data.id, separateWorkspace.json().data.id] } }, data: { source: null } });
    const importedProfile = {
      platform: 'fomo', handle: `fomo_${suffix}`, externalId: randomUUID(),
      displayName: importRequest.name, bio: 'Saved provider bio',
    };
    const attachProfile = await app.inject({ method: 'POST', url: '/api/v1/watchlist/people/import', headers: headers(userA), payload: { ...importRequest, profile: importedProfile } });
    expect(attachProfile.statusCode).toBe(201);
    expect(attachProfile.json().data).toMatchObject({
      id: imported.json().data.id, source: 'fomo', providerHandle: importedProfile.handle,
      providerProfileId: importedProfile.externalId, providerDisplayName: importRequest.name, providerBio: importedProfile.bio,
    });
    const customName = `My custom Trader ${suffix}`;
    const renameImported = await app.inject({ method: 'PATCH', url: `/api/v1/watchlist/people/${imported.json().data.id}`, headers: headers(userA), payload: { name: customName } });
    expect(renameImported.statusCode).toBe(200);
    expect(renameImported.json().data).toMatchObject({ name: customName, providerHandle: importedProfile.handle, providerDisplayName: importRequest.name });
    const refreshRenamed = await app.inject({ method: 'POST', url: '/api/v1/watchlist/people/import', headers: headers(userA), payload: { ...importRequest, profile: importedProfile, avatarUrl: 'https://example.test/refreshed.png' } });
    expect(refreshRenamed.statusCode).toBe(201);
    expect(refreshRenamed.json().data).toMatchObject({ id: imported.json().data.id, name: customName, avatarUrl: 'https://example.test/refreshed.png' });
    const otherPlatform = await app.inject({ method: 'POST', url: '/api/v1/watchlist/people/import', headers: headers(userA), payload: { ...importRequest, name: customName, profile: { ...importedProfile, platform: 'pumpfun' } } });
    expect(otherPlatform.statusCode).toBe(409);
    expect(otherPlatform.json().error.message).toContain('wallet is already saved under');
    expect(otherPlatform.json().error.message).toContain(customName);
    expect(otherPlatform.json().error.traders).toEqual([{ id: imported.json().data.id, name: customName, source: 'fomo' }]);
    const reusedHandle = await app.inject({ method: 'POST', url: '/api/v1/watchlist/people/import', headers: headers(userA), payload: { ...importRequest, profile: { ...importedProfile, externalId: randomUUID() } } });
    expect(reusedHandle.statusCode).toBe(409);
    const sameProviderNewWallet = await app.inject({ method: 'POST', url: '/api/v1/watchlist/people/import', headers: headers(userA), payload: { ...importRequest, profile: importedProfile, wallets: [{ network: 'solana', address: Keypair.generate().publicKey.toBase58() }] } });
    expect(sameProviderNewWallet.statusCode).toBe(409);
    const pumpTrader = await app.inject({ method: 'POST', url: '/api/v1/watchlist/people/import', headers: headers(userA), payload: {
      name: customName, profile: { ...importedProfile, platform: 'pumpfun' },
      wallets: [{ network: 'solana', address: Keypair.generate().publicKey.toBase58() }],
    } });
    expect(pumpTrader.statusCode).toBe(201);
    expect(pumpTrader.json().data).toMatchObject({ source: 'pumpfun', providerDisplayName: importedProfile.displayName });
    expect(pumpTrader.json().data.id).not.toBe(imported.json().data.id);
    const manualSameName = await app.inject({ method: 'POST', url: '/api/v1/watchlist/people', headers: headers(userA), payload: { name: customName } });
    expect(manualSameName.statusCode).toBe(201);
    expect(manualSameName.json().data.source).toBe('manual');
    const manualDuplicate = await app.inject({ method: 'POST', url: '/api/v1/watchlist/people', headers: headers(userA), payload: { name: customName.toUpperCase() } });
    expect(manualDuplicate.statusCode).toBe(409);
    const duplicateSource = await app.inject({ method: 'POST', url: '/api/v1/watchlist/people/import', headers: headers(userA), payload: {
      name: customName.toUpperCase(), profile: { ...importedProfile, platform: 'pumpfun', handle: `other_${suffix}`, externalId: randomUUID() },
      wallets: [{ network: 'solana', address: Keypair.generate().publicKey.toBase58() }],
    } });
    expect(duplicateSource.statusCode).toBe(409);
    const secondPump = await app.inject({ method: 'POST', url: '/api/v1/watchlist/people/import', headers: headers(userA), payload: {
      name: `Another Pump ${suffix}`, profile: { ...importedProfile, platform: 'pumpfun', handle: `second_${suffix}`, externalId: randomUUID() },
      wallets: [{ network: 'solana', address: Keypair.generate().publicKey.toBase58() }],
    } });
    expect(secondPump.statusCode).toBe(201);
    const renameSameSource = await app.inject({ method: 'PATCH', url: `/api/v1/watchlist/people/${secondPump.json().data.id}`, headers: headers(userA), payload: { name: customName } });
    expect(renameSameSource.statusCode).toBe(409);
    const renameOtherSource = await app.inject({ method: 'PATCH', url: `/api/v1/watchlist/people/${secondPump.json().data.id}`, headers: headers(userA), payload: { name: 'Alex' } });
    expect(renameOtherSource.statusCode).toBe(200);
    await expect(db.watchlistPerson.create({ data: { userId: userA.userId, workspaceId: userA.workspaceId, name: customName, normalizedName: customName.toLowerCase(), source: null } })).rejects.toMatchObject({ code: 'P2002' });
    const attachOtherWorkspace = await app.inject({ method: 'POST', url: '/api/v1/watchlist/people/import', headers: headers(userB), payload: { ...importRequest, profile: importedProfile } });
    expect(attachOtherWorkspace.statusCode).toBe(201);
    expect(attachOtherWorkspace.json().data).toMatchObject({ id: separateWorkspace.json().data.id, workspaceId: userB.workspaceId });
    const savedCatalog = await app.inject({ method: 'GET', url: '/api/v1/watchlist/catalog', headers: headers(userA) });
    expect(savedCatalog.json().data.people).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: imported.json().data.id, name: customName, source: 'fomo', providerHandle: importedProfile.handle }),
      expect.objectContaining({ id: pumpTrader.json().data.id, source: 'pumpfun' }),
    ]));
    expect(savedCatalog.json().data.people.filter((person: { name: string }) => person.name === customName).map((person: { source: string }) => person.source).sort()).toEqual(['fomo', 'manual', 'pumpfun']);
    const originalWallets = imported.json().data.wallets as Array<{ id: string }>;
    const removedTrader = await app.inject({
      method: 'DELETE', url: `/api/v1/watchlist/people/${imported.json().data.id}`, headers: headers(userA),
      payload: {},
    });
    expect(removedTrader.statusCode).toBe(204);
    expect(await db.watchlistWallet.count({ where: { id: { in: originalWallets.map((wallet) => wallet.id) } } })).toBe(0);
    expect(await db.watchlistWallet.findUnique({ where: { id: monitoringWalletEntry.json().data.id } })).not.toBeNull();
    expect(await db.watchlistWallet.count({ where: { workspaceId: userB.workspaceId, personId: separateWorkspace.json().data.id } })).toBe(2);
    const readd = await app.inject({ method: 'POST', url: '/api/v1/watchlist/people/import', headers: headers(userA), payload: importRequest });
    expect(readd.statusCode).toBe(201);
    expect(readd.json().data.wallets).toHaveLength(2);
    expect(readd.json().data.wallets.every((wallet: { id: string }) => !originalWallets.some((original) => original.id === wallet.id))).toBe(true);
    const looseAddress = Keypair.generate().publicKey.toBase58();
    const looseWallet = await app.inject({ method: 'POST', url: '/api/v1/watchlist/wallets', headers: headers(userA), payload: { network: 'solana', address: looseAddress, label: 'Existing standalone' } });
    expect(looseWallet.statusCode).toBe(201);
    const reuseRequest = { name: `Reuse Trader ${suffix}`, wallets: [{ network: 'solana', address: looseAddress }] };
    const unconfirmedReuse = await app.inject({ method: 'POST', url: '/api/v1/watchlist/people/import', headers: headers(userA), payload: reuseRequest });
    expect(unconfirmedReuse.statusCode).toBe(409);
    expect(unconfirmedReuse.json().error.code).toBe('REUSE_STANDALONE_WALLETS');
    const confirmedReuse = await app.inject({ method: 'POST', url: '/api/v1/watchlist/people/import', headers: headers(userA), payload: { ...reuseRequest, reuseExistingWallets: true } });
    expect(confirmedReuse.statusCode).toBe(201);
    expect(confirmedReuse.json().data.wallets[0]).toMatchObject({ id: looseWallet.json().data.id, label: null });
    const moveOtherTrader = await app.inject({ method: 'POST', url: '/api/v1/watchlist/people/import', headers: headers(userA), payload: { ...importRequest, name: `Another ${suffix}`, reuseExistingWallets: true } });
    expect(moveOtherTrader.statusCode).toBe(409);
    const eventId = `pumpdev-scope-${suffix}`;
    const streamEvent = {
      id: eventId, platform: 'pumpfun', type: 'pumpdev_trade', chain: 'solana',
      trader: { wallet: monitoredWallet }, tokenAddress: Keypair.generate().publicKey.toBase58(), side: 'buy',
    };
    const ingestStream = await app.inject({ method: 'POST', url: '/internal/v1/alerts', headers: workerHeaders, payload: streamEvent });
    expect(ingestStream.statusCode).toBe(202);
    expect(await db.alert.findMany({ where: { externalId: eventId }, select: { workspaceId: true } })).toEqual([{ workspaceId: userA.workspaceId }]);
    const duplicateStream = await app.inject({ method: 'POST', url: '/internal/v1/alerts', headers: workerHeaders, payload: streamEvent });
    expect(duplicateStream.json().data.duplicate).toBe(true);
    await db.ingestionEvent.deleteMany({ where: { externalId: eventId } });
  });
});
