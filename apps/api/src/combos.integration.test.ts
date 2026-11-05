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

describeDatabase('combo watchlist PostgreSQL/API integration', () => {
  let app: FastifyInstance | undefined;
  const suffix = randomUUID().replaceAll('-', '').slice(0, 20);
  const emailA = `combo-a-${randomUUID()}@example.test`;
  const emailB = `combo-b-${randomUUID()}@example.test`;
  const previousWorkerToken = process.env.WORKER_INGEST_TOKEN;

  afterAll(async () => {
    await app?.close();
    await db.user.deleteMany({ where: { email: { in: [emailA, emailB] } } });
    await db.$disconnect();
    if (previousWorkerToken === undefined)
      delete process.env.WORKER_INGEST_TOKEN;
    else process.env.WORKER_INGEST_TOKEN = previousWorkerToken;
  });

  it('scopes CRUD to owners and rejects invalid thresholds and duplicate holders', async () => {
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
      return {
        cookie: String(response.headers['set-cookie']).split(';')[0]!,
        csrf: response.json().csrfToken as string,
        userId: response.json().data.user.id as string,
      };
    };
    const userA = await register(emailA);
    const userB = await register(emailB);
    const headers = (user: typeof userA) => ({
      cookie: user.cookie,
      'x-csrf-token': user.csrf,
      'content-type': 'application/json',
    });

    const createPerson = async (name: string) => {
      const response = await app!.inject({
        method: 'POST',
        url: '/api/v1/watchlist/people',
        headers: headers(userA),
        payload: { name },
      });
      expect(response.statusCode).toBe(201);
      return response.json().data.id as string;
    };
    const personId = await createPerson(`Person ${suffix}`);
    await db.watchlistPerson.update({ where: { id: personId }, data: { avatarUrl: 'https://example.test/trader.png' } });
    const personWalletAddress = Keypair.generate().publicKey.toBase58();
    const personWalletResponse = await app.inject({
      method: 'POST',
      url: '/api/v1/watchlist/wallets',
      headers: headers(userA),
      payload: {
        network: 'solana',
        address: personWalletAddress,
        label: 'Person wallet',
      },
    });
    expect(personWalletResponse.statusCode).toBe(201);
    const personWalletId = personWalletResponse.json().data.id as string;
    const attachWallet = await app.inject({
      method: 'PATCH',
      url: `/api/v1/watchlist/wallets/${personWalletId}`,
      headers: headers(userA),
      payload: { personId },
    });
    expect(attachWallet.statusCode).toBe(200);

    const standaloneAddress = Keypair.generate().publicKey.toBase58();
    const standaloneResponse = await app.inject({
      method: 'POST',
      url: '/api/v1/watchlist/wallets',
      headers: headers(userA),
      payload: {
        network: 'solana',
        address: standaloneAddress,
        label: 'Standalone wallet',
      },
    });
    expect(standaloneResponse.statusCode).toBe(201);
    const standaloneWalletId = standaloneResponse.json().data.id as string;

    const coinResponse = await app.inject({
      method: 'POST',
      url: '/api/v1/watchlist/coins',
      headers: headers(userA),
      payload: {
        network: 'solana',
        address: 'So11111111111111111111111111111111111111112',
      },
    });
    expect(coinResponse.statusCode).toBe(201);
    const coinId = coinResponse.json().data.id as string;
    await db.watchedCoin.update({ where: { id: coinId }, data: { metadataImageUrl: 'https://example.test/coin.png' } });

    const definition = {
      name: `Combo ${suffix}`,
      personIds: [personId],
      walletIds: [standaloneWalletId],
      coinIds: [coinId],
      holderThreshold: { mode: 'any' },
      coinThreshold: { mode: 'all' },
      notificationFrequency: 'limited',
      notificationLimit: 3,
    };
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/watchlist/combos',
      headers: headers(userA),
      payload: definition,
    });
    expect(created.statusCode).toBe(201);
    const comboId = created.json().data.id as string;
    const protectedConvert = await app.inject({
      method: 'POST', url: `/api/v1/watchlist/wallets/${standaloneWalletId}/assign-trader`,
      headers: headers(userA), payload: { personId },
    });
    expect(protectedConvert.statusCode).toBe(409);
    expect(protectedConvert.json().error.code).toBe('COMBO_HOLDER_OVERLAP');
    expect(await db.watchlistWallet.findUnique({ where: { id: standaloneWalletId } })).toMatchObject({ personId: null });
    expect(created.json().data).toMatchObject({
      enabled: true,
      isActive: false,
      evaluationStatus: 'indeterminate',
      holderThresholdMode: 'any',
      coinThresholdMode: 'all',
    });
    const holderDeliveryPreference = await app.inject({
      method: 'PATCH',
      url: `/api/v1/delivery/holders/person/${personId}`,
      headers: headers(userA),
      payload: { emailEnabled: true },
    });
    expect(holderDeliveryPreference.statusCode).toBe(200);
    const comboDeliveryPreference = await app.inject({
      method: 'PATCH',
      url: `/api/v1/watchlist/combos/${comboId}/delivery`,
      headers: headers(userA),
      payload: { emailEnabled: true },
    });
    expect(comboDeliveryPreference.statusCode).toBe(200);

    const workerHeaders = {
      'x-worker-token': process.env.WORKER_INGEST_TOKEN!,
    };
    const coinAddress = 'So11111111111111111111111111111111111111112';
    const ingest = (
      walletAddress: string,
      observedAt: Date,
      quantity: string | null,
      trade?: boolean | 'buy' | 'sell',
      holdingsStatus = 'supported',
      cycleId?: string,
    ) =>
      app!.inject({
        method: 'POST',
        url: '/internal/v1/chain-monitoring/observations',
        headers: workerHeaders,
        payload: {
          provider: 'helius',
          network: 'solana',
          walletAddress,
          observedAt: observedAt.toISOString(),
          ...(cycleId ? { cycleId } : {}),
          cursor: `combo-${suffix}-${walletAddress.slice(-5)}-${observedAt.getTime()}`,
          capabilities: { holdings: holdingsStatus, trades: 'supported' },
          holdings:
            quantity === null ? [] : [{ tokenAddress: coinAddress, quantity }],
          trades: trade
            ? [
                {
                  externalId: `combo:${suffix}:${typeof trade === 'string' ? trade : 'buy'}`,
                  providerTradeId: `combo:${suffix}:${typeof trade === 'string' ? trade : 'buy'}`,
                  transactionId: `combo:${suffix}:tx:${typeof trade === 'string' ? trade : 'buy'}`,
                  eventIndex: 0,
                  tokenAddress: coinAddress,
                  side: typeof trade === 'string' ? trade : 'buy',
                  amount: '1',
                  tradedAt: observedAt.toISOString(),
                },
              ]
            : [],
        },
      });

    const robinhoodWalletAddress = `0x${suffix.padEnd(40, 'b').slice(0, 40)}`;
    const robinhoodTokenAddress = `0x${suffix.padEnd(40, 'c').slice(0, 40)}`;
    const ingestRobinhood = (
      observedAt: Date,
      quantity: string | null,
      tradeSide?: 'buy' | 'sell',
    ) =>
      app!.inject({
        method: 'POST',
        url: '/internal/v1/chain-monitoring/observations',
        headers: workerHeaders,
        payload: {
          provider: 'bitquery',
          network: 'robinhood',
          walletAddress: robinhoodWalletAddress,
          observedAt: observedAt.toISOString(),
          cursor: `rh-${suffix}-${observedAt.getTime()}`,
          capabilities: { holdings: 'supported', trades: 'supported' },
          holdings:
            quantity === null
              ? []
              : [{ tokenAddress: robinhoodTokenAddress, quantity }],
          trades: tradeSide
            ? [
                {
                  externalId: `rh:${suffix}:${tradeSide}`,
                  providerTradeId: `rh:${suffix}:${tradeSide}`,
                  transactionId: `rh-tx:${suffix}:${tradeSide}`,
                  eventIndex: 0,
                  tokenAddress: robinhoodTokenAddress,
                  side: tradeSide,
                  amount: '1',
                  tradedAt: observedAt.toISOString(),
                },
              ]
            : [],
        },
      });

    const firstObservationAt = new Date();
    const firstCycleId = randomUUID();
    const firstWalletObservation = await ingest(
      personWalletAddress,
      firstObservationAt,
      '1.25',
      undefined,
      'supported',
      firstCycleId,
    );
    expect(firstWalletObservation.statusCode).toBe(200);
    expect(
      await db.comboWatchlist.findUnique({ where: { id: comboId } }),
    ).toMatchObject({ evaluationStatus: 'indeterminate', isActive: false });

    const secondWalletObservation = await ingest(
      standaloneAddress,
      firstObservationAt,
      null,
      undefined,
      'supported',
      firstCycleId,
    );
    expect(secondWalletObservation.statusCode).toBe(200);
    expect(
      await db.comboWatchlist.findUnique({ where: { id: comboId } }),
    ).toMatchObject({ evaluationStatus: 'determinate', isActive: true });
    expect(
      await db.comboEvent.count({ where: { comboId, type: 'qualified' } }),
    ).toBe(1);
    await ingest(standaloneAddress, firstObservationAt, null, undefined, 'supported', firstCycleId);
    expect(await db.comboEvent.count({ where: { comboId } })).toBe(1);
    const ruleNotice = await db.deliveryOutbox.findFirst({
      where: { sourceType: 'combo_event', sourceId: comboId },
    });
    expect(ruleNotice?.payload).toMatchObject({ details: {
      matchedCoins: expect.arrayContaining([expect.objectContaining({
        coinImageUrl: 'https://example.test/coin.png',
        holders: expect.arrayContaining([expect.objectContaining({ holderAvatarUrl: 'https://example.test/trader.png' })]),
      })]),
    }, rule: {
      holderMode: 'any', holderCount: 2,
      coinMode: 'all', coinCount: 1,
      notificationFrequency: 'limited', notificationLimit: 3,
      holders: [`Person ${suffix}`, 'Standalone wallet'],
    } });
    expect(
      await db.comboWatchlist.findUnique({ where: { id: comboId }, select: { notificationCount: true } }),
    ).toEqual({ notificationCount: 1 });

    const reminderOneAt = new Date(firstObservationAt.getTime() + 1);
    const reminderOneCycle = randomUUID();
    await ingest(standaloneAddress, reminderOneAt, null, undefined, 'supported', reminderOneCycle);
    expect(await db.comboEvent.count({ where: { comboId, type: 'qualification_reminder' } })).toBe(1);
    await ingest(personWalletAddress, reminderOneAt, '1.25', undefined, 'supported', reminderOneCycle);
    expect(await db.comboEvent.count({ where: { comboId, type: 'qualification_reminder' } })).toBe(1);

    const reminderTwoAt = new Date(firstObservationAt.getTime() + 2);
    await ingest(standaloneAddress, reminderTwoAt, null, undefined, 'supported', randomUUID());
    expect(await db.comboEvent.count({ where: { comboId, type: 'qualification_reminder' } })).toBe(2);
    const exhaustedAt = new Date(firstObservationAt.getTime() + 3);
    await ingest(standaloneAddress, exhaustedAt, null, undefined, 'supported', randomUUID());
    expect(await db.comboEvent.count({ where: { comboId, type: 'qualification_reminder' } })).toBe(2);
    expect(
      await db.comboWatchlist.findUnique({ where: { id: comboId }, select: { notificationCount: true } }),
    ).toEqual({ notificationCount: 3 });

    const activeTradeAt = new Date(firstObservationAt.getTime() + 4);
    const activeTrade = await ingest(
      personWalletAddress,
      activeTradeAt,
      '1.25',
      true,
    );
    expect(activeTrade.statusCode).toBe(200);
    expect(
      await db.comboEvent.count({ where: { comboId, type: 'activity' } }),
    ).toBe(1);
    expect(
      await db.alert.count({ where: { userId: userA.userId, platform: 'onchain' } }),
    ).toBe(1);
    const holderDeliveries = await db.deliveryOutbox.findMany({
        where: { userId: userA.userId, sourceType: 'holder_activity' },
      select: { channel: true, eventKey: true, sourceId: true },
    });
    expect(holderDeliveries.map((delivery) => delivery.channel).sort()).toEqual([
      'email',
    ]);
    expect(holderDeliveries.every((delivery) => delivery.sourceId === personId)).toBe(
      true,
    );
    expect(
      await db.deliveryOutbox.count({
        where: { userId: userA.userId, sourceType: 'combo_event' },
      }),
    ).toBeGreaterThanOrEqual(2);
    await ingest(personWalletAddress, activeTradeAt, '1.25', true);
    expect(
      await db.comboEvent.count({ where: { comboId, type: 'activity' } }),
    ).toBe(1);

    const saleAt = new Date(firstObservationAt.getTime() + 6);
    const deactivatingSale = await ingest(personWalletAddress, saleAt, null, 'sell');
    expect(deactivatingSale.statusCode).toBe(200);
    expect(
      await db.comboWatchlist.findUnique({ where: { id: comboId } }),
    ).toMatchObject({ evaluationStatus: 'determinate', isActive: false });
    expect(
      await db.comboEvent.count({ where: { comboId, type: 'deactivated' } }),
    ).toBe(1);
    expect(
      await db.deliveryOutbox.count({
        where: {
          userId: userA.userId,
          sourceType: 'combo_event',
          eventKey: { contains: 'deactivated' },
        },
      }),
    ).toBe(1);
    expect(
      await db.alert.count({ where: { userId: userA.userId, platform: 'onchain' } }),
    ).toBe(2);
    expect(
      await db.deliveryOutbox.count({
        where: { userId: userA.userId, sourceType: 'holder_activity' },
      }),
    ).toBe(2);
    await ingest(personWalletAddress, saleAt, null, 'sell');
    expect(await db.comboEvent.count({ where: { comboId } })).toBe(5);
    expect(
      await db.alert.count({ where: { userId: userA.userId, platform: 'onchain' } }),
    ).toBe(2);
    expect(
      await db.deliveryOutbox.count({
        where: { userId: userA.userId, sourceType: 'holder_activity' },
      }),
    ).toBe(2);

    const reactivationAt = new Date(firstObservationAt.getTime() + 8);
    await ingest(personWalletAddress, reactivationAt, '1.25');
    expect(
      await db.comboEvent.count({ where: { comboId, type: 'reactivated' } }),
    ).toBe(1);

    const robinhoodWalletResponse = await app.inject({
      method: 'POST',
      url: '/api/v1/watchlist/wallets',
      headers: headers(userA),
      payload: {
        network: 'robinhood',
        address: robinhoodWalletAddress,
        label: 'Robinhood E2E wallet',
      },
    });
    expect(robinhoodWalletResponse.statusCode).toBe(201);
    const robinhoodWalletId = robinhoodWalletResponse.json().data.id as string;
    const robinhoodCoinResponse = await app.inject({
      method: 'POST',
      url: '/api/v1/watchlist/coins',
      headers: headers(userA),
      payload: { network: 'robinhood', address: robinhoodTokenAddress },
    });
    expect(robinhoodCoinResponse.statusCode).toBe(201);
    const robinhoodCoinId = robinhoodCoinResponse.json().data.id as string;
    const robinhoodComboResponse = await app.inject({
      method: 'POST',
      url: '/api/v1/watchlist/combos',
      headers: headers(userA),
      payload: {
        name: `Robinhood E2E ${suffix}`,
        personIds: [],
        walletIds: [robinhoodWalletId],
        coinIds: [robinhoodCoinId],
        holderThreshold: { mode: 'any' },
        coinThreshold: { mode: 'any' },
      },
    });
    expect(robinhoodComboResponse.statusCode).toBe(201);
    const robinhoodComboId = robinhoodComboResponse.json().data.id as string;
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/delivery/holders/wallet/${robinhoodWalletId}`,
      headers: headers(userA),
      payload: { emailEnabled: true },
    });
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/watchlist/combos/${robinhoodComboId}/delivery`,
      headers: headers(userA),
      payload: { emailEnabled: true },
    });
    const robinhoodFirstAt = new Date();
    expect(
      (await ingestRobinhood(robinhoodFirstAt, '2.5')).statusCode,
    ).toBe(200);
    expect(
      await db.comboWatchlist.findUnique({ where: { id: robinhoodComboId } }),
    ).toMatchObject({ isActive: true, evaluationStatus: 'determinate' });
    const robinhoodBuyAt = new Date(robinhoodFirstAt.getTime() + 2);
    expect(
      (await ingestRobinhood(robinhoodBuyAt, '2.5', 'buy')).statusCode,
    ).toBe(200);
    const robinhoodSaleAt = new Date(robinhoodFirstAt.getTime() + 4);
    expect(
      (await ingestRobinhood(robinhoodSaleAt, null, 'sell')).statusCode,
    ).toBe(200);
    expect(
      await db.comboWatchlist.findUnique({ where: { id: robinhoodComboId } }),
    ).toMatchObject({ isActive: false, evaluationStatus: 'determinate' });
    expect(
      await db.comboEvent.count({ where: { comboId: robinhoodComboId, type: 'deactivated' } }),
    ).toBe(1);
    expect(
      await db.alert.count({
        where: {
          userId: userA.userId,
          platform: 'onchain',
          tokenAddress: robinhoodTokenAddress.toLowerCase(),
        },
      }),
    ).toBe(2);
    expect(
      await db.deliveryOutbox.count({
        where: {
          userId: userA.userId,
          sourceType: 'holder_activity',
          sourceId: robinhoodWalletId,
        },
      }),
    ).toBe(2);
    expect(
      await db.deliveryOutbox.count({
        where: {
          userId: userA.userId,
          sourceType: 'combo_event',
          sourceId: robinhoodComboId,
        },
      }),
    ).toBe(3);
    const monitoringStatus = await app.inject({
      method: 'GET',
      url: '/api/v1/watchlist/monitoring',
      headers: { cookie: userA.cookie },
    });
    expect(
      monitoringStatus.json().data.find(
        (item: { network: string }) => item.network === 'robinhood',
      ).status,
    ).not.toBe('unconfigured');

    const staleAt = new Date(Date.now() - 16 * 60_000);
    await db.comboWatchlist.update({
      where: { id: comboId },
      data: { lastFreshObservationAt: staleAt },
    });
    const staleList = await app.inject({
      method: 'GET',
      url: '/api/v1/watchlist/combos',
      headers: { cookie: userA.cookie },
    });
    const staleCombo = staleList.json().data.find(
      (combo: { id: string }) => combo.id === comboId,
    );
    expect(staleCombo).toMatchObject({
      evaluationStatus: 'indeterminate',
      evaluationError: 'STALE_HOLDINGS',
      freshness: 'stale',
      isActive: true,
    });
    const eventCountBeforeDegradedObservation = await db.comboEvent.count({
      where: { comboId },
    });
    const degradedAt = new Date(reactivationAt.getTime() + 2);
    await ingest(personWalletAddress, degradedAt, null, false, 'partial');
    expect(
      await db.comboWatchlist.findUnique({ where: { id: comboId } }),
    ).toMatchObject({ evaluationStatus: 'indeterminate', isActive: true });
    expect(await db.comboEvent.count({ where: { comboId } })).toBe(
      eventCountBeforeDegradedObservation,
    );
    const recoveredAt = new Date(degradedAt.getTime() + 2);
    await ingest(personWalletAddress, recoveredAt, null);
    expect(
      await db.comboWatchlist.findUnique({ where: { id: comboId } }),
    ).toMatchObject({ evaluationStatus: 'determinate', isActive: false });

    const duplicateHolder = await app.inject({
      method: 'POST',
      url: '/api/v1/watchlist/combos',
      headers: headers(userA),
      payload: {
        ...definition,
        name: `Overlap ${suffix}`,
        walletIds: [personWalletId],
      },
    });
    expect(duplicateHolder.statusCode).toBe(409);

    const invalidThreshold = await app.inject({
      method: 'POST',
      url: '/api/v1/watchlist/combos',
      headers: headers(userA),
      payload: {
        ...definition,
        name: `Invalid ${suffix}`,
        holderThreshold: { mode: 'k_of_n', k: 3 },
      },
    });
    expect(invalidThreshold.statusCode).toBe(400);

    const foreignReference = await app.inject({
      method: 'POST',
      url: '/api/v1/watchlist/combos',
      headers: headers(userB),
      payload: {
        ...definition,
        name: `Foreign ${suffix}`,
      },
    });
    expect(foreignReference.statusCode).toBe(404);

    const assignmentOverlap = await app.inject({
      method: 'PATCH',
      url: `/api/v1/watchlist/wallets/${standaloneWalletId}`,
      headers: headers(userA),
      payload: { personId },
    });
    expect(assignmentOverlap.statusCode).toBe(409);
    expect(
      await db.watchlistWallet.findUnique({
        where: { id: standaloneWalletId },
      }),
    ).toMatchObject({ personId: null });

    const protectedCoinDelete = await app.inject({
      method: 'DELETE',
      url: `/api/v1/watchlist/coins/${coinId}`,
      headers: headers(userA),
    });
    expect(protectedCoinDelete.statusCode).toBe(409);
    expect(protectedCoinDelete.json().error).toMatchObject({ message: expect.stringContaining('already used in a saved alert'), action: { href: `/alerts?coinId=${coinId}` } });
    const protectedPersonDelete = await app.inject({
      method: 'DELETE',
      url: `/api/v1/watchlist/people/${personId}`,
      headers: headers(userA),
      payload: {},
    });
    expect(protectedPersonDelete.statusCode).toBe(409);
    expect(protectedPersonDelete.json().error).toMatchObject({ message: expect.stringContaining('already used in a saved alert'), action: { href: `/alerts?traderId=${personId}` } });

    const list = await app.inject({
      method: 'GET',
      url: '/api/v1/watchlist/combos',
      headers: { cookie: userA.cookie },
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().data).toHaveLength(2);
    const listedCombo = list.json().data.find(
      (combo: { id: string }) => combo.id === comboId,
    );
    expect(listedCombo).toMatchObject({
      id: comboId,
      people: [{ person: { id: personId } }],
      coins: [{ coin: { id: coinId } }],
      events: expect.arrayContaining([
        expect.objectContaining({ type: 'qualified' }),
        expect.objectContaining({ type: 'activity' }),
        expect.objectContaining({ type: 'deactivated' }),
        expect.objectContaining({ type: 'reactivated' }),
        expect.objectContaining({ type: 'deactivated' }),
      ]),
    });

    const foreignList = await app.inject({
      method: 'GET',
      url: '/api/v1/watchlist/combos',
      headers: { cookie: userB.cookie },
    });
    expect(foreignList.json().data).toEqual([]);

    const updatedCombo = await app.inject({
      method: 'PATCH',
      url: `/api/v1/watchlist/combos/${comboId}`,
      headers: headers(userA),
      payload: {
        ...definition,
        name: `Updated combo ${suffix}`,
        holderThreshold: { mode: 'k_of_n', k: 1 },
      },
    });
    expect(updatedCombo.statusCode).toBe(200);
    expect(updatedCombo.json().data).toMatchObject({
      id: comboId,
      name: `Updated combo ${suffix}`,
      evaluationStatus: 'indeterminate',
      evaluationError: 'RULE_UPDATED',
    });

    const foreignDisable = await app.inject({
      method: 'PATCH', url: `/api/v1/watchlist/combos/${comboId}/enabled`,
      headers: headers(userB), payload: { enabled: false },
    });
    expect(foreignDisable.statusCode).toBe(404);
    const pendingDelivery = await db.deliveryOutbox.create({ data: {
      userId: userA.userId,
      workspaceId: created.json().data.workspaceId,
      channel: 'email', sourceType: 'combo_event', sourceId: comboId,
      eventKey: `disable-test-${suffix}`, payload: {},
    } });
    const disabledCombo = await app.inject({
      method: 'PATCH', url: `/api/v1/watchlist/combos/${comboId}/enabled`,
      headers: headers(userA), payload: { enabled: false },
    });
    expect(disabledCombo.statusCode).toBe(200);
    expect(disabledCombo.json().data).toMatchObject({ enabled: false, isActive: false, notificationCount: 0 });
    expect(await db.deliveryOutbox.findUnique({ where: { id: pendingDelivery.id } }))
      .toMatchObject({ status: 'failed', lastErrorCode: 'ALERT_DISABLED' });
    const previousEvents = await db.comboEvent.count({ where: { comboId } });
    const disabledObservation = await ingest(personWalletAddress, new Date(Date.now() + 360_000), '5');
    expect(disabledObservation.statusCode).toBe(200);
    expect(await db.comboEvent.count({ where: { comboId } })).toBe(previousEvents);
    expect(await db.comboWatchlist.findUnique({ where: { id: comboId } }))
      .toMatchObject({ enabled: false, isActive: false, lastEvaluatedAt: null });
    const reenabledCombo = await app.inject({
      method: 'PATCH', url: `/api/v1/watchlist/combos/${comboId}/enabled`,
      headers: headers(userA), payload: { enabled: true },
    });
    expect(reenabledCombo.statusCode).toBe(200);
    expect(reenabledCombo.json().data).toMatchObject({ enabled: true, isActive: false });
    await ingest(personWalletAddress, new Date(Date.now() + 420_000), '5');
    expect(await db.comboWatchlist.findUnique({ where: { id: comboId } }))
      .toMatchObject({ enabled: true, isActive: true });

    const deletedCombo = await app.inject({
      method: 'DELETE',
      url: `/api/v1/watchlist/combos/${comboId}`,
      headers: headers(userA),
    });
    expect(deletedCombo.statusCode).toBe(204);
    expect(await db.comboEvent.count({ where: { comboId } })).toBe(0);
  });
});
