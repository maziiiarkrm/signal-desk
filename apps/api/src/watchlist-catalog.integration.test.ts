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
    const metadataResolver = {
      resolve: async () => ({
        name: null,
        symbol: null,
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
    });

    const personResponse = await app.inject({
      method: 'POST',
      url: '/api/v1/watchlist/people',
      headers: headers(userA),
      payload: { name: 'Alex' },
    });
    expect(personResponse.statusCode).toBe(201);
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
    const deleteWithoutLabels = await app.inject({
      method: 'DELETE',
      url: `/api/v1/watchlist/people/${personId}`,
      headers: headers(userA),
      payload: {},
    });
    expect(deleteWithoutLabels.statusCode).toBe(400);
    expect(
      await db.watchlistWallet.findUnique({ where: { id: walletId } }),
    ).toMatchObject({ personId });

    const deleteWithLabels = await app.inject({
      method: 'DELETE',
      url: `/api/v1/watchlist/people/${personId}`,
      headers: headers(userA),
      payload: { walletLabels: { [walletId]: 'After Alex' } },
    });
    expect(deleteWithLabels.statusCode).toBe(204);
    expect(
      await db.watchlistWallet.findUnique({ where: { id: walletId } }),
    ).toMatchObject({ personId: null, label: 'After Alex' });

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
  });
});
