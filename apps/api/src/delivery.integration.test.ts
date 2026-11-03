import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import { createApiApp } from './app.js';

const enabled = process.env.RUN_DB_INTEGRATION === 'true';
const describeDatabase = describe.skipIf(!enabled);
const db = new PrismaClient();

describeDatabase('alert delivery PostgreSQL/API integration', () => {
  let app: FastifyInstance | undefined;
  const emailA = `delivery-a-${randomUUID()}@example.test`;
  const emailB = `delivery-b-${randomUUID()}@example.test`;
  const previousWorkerToken = process.env.WORKER_INGEST_TOKEN;
  const previousBotToken = process.env.TELEGRAM_BOT_TOKEN;
  const previousBotUsername = process.env.TELEGRAM_BOT_USERNAME;
  const previousDeliveryEnabled = process.env.ALERT_DELIVERY_ENABLED;
  const previousEmailEndpoint = process.env.EMAIL_DELIVERY_ENDPOINT;
  const previousEmailToken = process.env.EMAIL_DELIVERY_TOKEN;
  const previousEmailFrom = process.env.EMAIL_FROM_ADDRESS;
  const previousEmailProvider = process.env.EMAIL_DELIVERY_PROVIDER;
  const createdUserIds: string[] = [];

  afterAll(async () => {
    await app?.close();
    await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
    await db.$disconnect();
    if (previousWorkerToken === undefined) delete process.env.WORKER_INGEST_TOKEN;
    else process.env.WORKER_INGEST_TOKEN = previousWorkerToken;
    if (previousBotToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
    else process.env.TELEGRAM_BOT_TOKEN = previousBotToken;
    if (previousBotUsername === undefined) delete process.env.TELEGRAM_BOT_USERNAME;
    else process.env.TELEGRAM_BOT_USERNAME = previousBotUsername;
    if (previousDeliveryEnabled === undefined)
      delete process.env.ALERT_DELIVERY_ENABLED;
    else process.env.ALERT_DELIVERY_ENABLED = previousDeliveryEnabled;
    if (previousEmailEndpoint === undefined) delete process.env.EMAIL_DELIVERY_ENDPOINT;
    else process.env.EMAIL_DELIVERY_ENDPOINT = previousEmailEndpoint;
    if (previousEmailToken === undefined) delete process.env.EMAIL_DELIVERY_TOKEN;
    else process.env.EMAIL_DELIVERY_TOKEN = previousEmailToken;
    if (previousEmailFrom === undefined) delete process.env.EMAIL_FROM_ADDRESS;
    else process.env.EMAIL_FROM_ADDRESS = previousEmailFrom;
    if (previousEmailProvider === undefined) delete process.env.EMAIL_DELIVERY_PROVIDER;
    else process.env.EMAIL_DELIVERY_PROVIDER = previousEmailProvider;
  });

  it('verifies email once, gates delivery, scopes settings, and links Telegram privately', async () => {
    process.env.WORKER_INGEST_TOKEN = `delivery-worker-${randomUUID()}`;
    app = await createApiApp({ prisma: db });
    process.env.TELEGRAM_BOT_TOKEN = 'server-only-test-bot-token';
    process.env.TELEGRAM_BOT_USERNAME = 'SignalDeskIntegrationTestBot';
    process.env.ALERT_DELIVERY_ENABLED = 'true';
    process.env.EMAIL_DELIVERY_PROVIDER = 'http';
    process.env.EMAIL_DELIVERY_ENDPOINT = 'https://mailer.example.test/send';
    process.env.EMAIL_DELIVERY_TOKEN = 'server-only-test-token';
    process.env.EMAIL_FROM_ADDRESS = 'alerts@example.test';

    const register = async (email: string) => {
      const response = await app!.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: { email, password: 'correct horse battery staple' },
      });
      expect(response.statusCode).toBe(201);
      const userId = response.json().data.user.id as string;
      createdUserIds.push(userId);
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

    const person = await db.watchlistPerson.create({
      data: {
        userId: userA.userId,
        workspaceId: userA.workspaceId,
        name: 'Delivery person',
        normalizedName: `delivery-person-${randomUUID()}`,
      },
    });
    const preference = await app.inject({
      method: 'PATCH',
      url: `/api/v1/delivery/holders/person/${person.id}`,
      headers: headers(userA),
      payload: { emailEnabled: true, telegramEnabled: true },
    });
    expect(preference.statusCode).toBe(200);
    const foreignPreference = await app.inject({
      method: 'PATCH',
      url: `/api/v1/delivery/holders/person/${person.id}`,
      headers: headers(userB),
      payload: { emailEnabled: true },
    });
    expect(foreignPreference.statusCode).toBe(404);

    const verificationOutbox = await db.deliveryOutbox.findFirstOrThrow({
      where: { userId: userA.userId, sourceType: 'email_verification' },
      orderBy: { createdAt: 'desc' },
    });
    expect(verificationOutbox.workspaceId).toBe(userA.workspaceId);
    const payload = verificationOutbox.payload as { verificationCode: string };
    const code = payload.verificationCode;
    expect(code).toMatch(/^\d{8}$/);
    const challenge = await db.emailVerificationChallenge.findFirstOrThrow({
      where: { userId: userA.userId },
    });
    expect(challenge.tokenHash).not.toContain(code);
    const saveSameEmail = await app.inject({
      method: 'PATCH',
      url: '/api/v1/auth/email',
      headers: headers(userA),
      payload: { email: emailA },
    });
    expect(saveSameEmail.statusCode).toBe(200);
    expect(saveSameEmail.json().data).toMatchObject({
      email: emailA,
      status: 'verification_code_pending',
      verificationPending: true,
    });
    const wrongCode = code === '00000000' ? '00000001' : '00000000';
    const invalidCode = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/email/verify',
      headers: headers(userA),
      payload: { code: wrongCode },
    });
    expect(invalidCode.statusCode).toBe(400);
    expect(await db.emailVerificationChallenge.findUnique({ where: { id: challenge.id } }))
      .toMatchObject({ attemptCount: 1 });

    const holderOutbox = await db.deliveryOutbox.create({
      data: {
        userId: userA.userId,
        workspaceId: userA.workspaceId,
        channel: 'email',
        sourceType: 'holder_activity',
        sourceId: person.id,
        eventKey: `holder-test-${randomUUID()}`,
        payload: { template: 'holder_activity', holderId: person.id, holderKind: 'person' },
      },
    });
    const workerHeaders = { 'x-worker-token': process.env.WORKER_INGEST_TOKEN! };
    const claim = await app.inject({
      method: 'GET',
      url: '/internal/v1/delivery/outbox?channels=email&limit=50',
      headers: workerHeaders,
    });
    expect(claim.statusCode).toBe(200);
    expect(claim.json().data.map((job: { id: string }) => job.id)).toContain(
      verificationOutbox.id,
    );
    expect(claim.json().data.map((job: { id: string }) => job.id)).not.toContain(
      holderOutbox.id,
    );
    expect(
      await db.deliveryOutbox.findUnique({ where: { id: holderOutbox.id } }),
    ).toMatchObject({ status: 'blocked', lastErrorCode: 'UNVERIFIED_EMAIL' });

    const verify = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/email/verify',
      headers: headers(userA),
      payload: { code },
    });
    expect(verify.statusCode).toBe(200);
    const replay = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/email/verify',
      headers: headers(userA),
      payload: { code },
    });
    expect(replay.statusCode).toBe(400);
    expect(
      await db.deliveryOutbox.findUnique({ where: { id: holderOutbox.id } }),
    ).toMatchObject({ status: 'pending', lastErrorCode: null });

    const optedOut = await app.inject({
      method: 'PATCH',
      url: `/api/v1/delivery/holders/person/${person.id}`,
      headers: headers(userA),
      payload: { emailEnabled: false },
    });
    expect(optedOut.statusCode).toBe(200);
    expect(
      await db.deliveryOutbox.findUnique({ where: { id: holderOutbox.id } }),
    ).toMatchObject({ status: 'blocked', lastErrorCode: 'CHANNEL_DISABLED' });
    const optedBackIn = await app.inject({
      method: 'PATCH',
      url: `/api/v1/delivery/holders/person/${person.id}`,
      headers: headers(userA),
      payload: { emailEnabled: true },
    });
    expect(optedBackIn.statusCode).toBe(200);
    expect(
      await db.deliveryOutbox.findUnique({ where: { id: holderOutbox.id } }),
    ).toMatchObject({ status: 'pending', lastErrorCode: null });

    const retryClaim = await app.inject({
      method: 'GET',
      url: '/internal/v1/delivery/outbox?channels=email&limit=50',
      headers: workerHeaders,
    });
    const holderJob = retryClaim.json().data.find(
      (job: { id: string }) => job.id === holderOutbox.id,
    );
    expect(holderJob).toBeDefined();
    const retryResult = await app.inject({
      method: 'POST',
      url: `/internal/v1/delivery/outbox/${holderOutbox.id}/result`,
      headers: workerHeaders,
      payload: {
        attemptNumber: holderJob.attemptNumber,
        outcome: 'retryable_failure',
        errorCode: 'EMAIL_PROVIDER_UNAVAILABLE',
      },
    });
    expect(retryResult.statusCode).toBe(200);
    expect(
      await db.deliveryOutbox.findUnique({ where: { id: holderOutbox.id } }),
    ).toMatchObject({
      status: 'pending',
      attemptCount: 1,
      lastErrorCode: 'EMAIL_PROVIDER_UNAVAILABLE',
    });
    expect(
      await db.deliveryAttempt.findUnique({
        where: {
          outboxId_attemptNumber: {
            outboxId: holderOutbox.id,
            attemptNumber: 1,
          },
        },
      }),
    ).toMatchObject({ status: 'retryable_failure' });

    const verificationAttempt = claim.json().data.find(
      (job: { id: string }) => job.id === verificationOutbox.id,
    );
    const delivered = await app.inject({
      method: 'POST',
      url: `/internal/v1/delivery/outbox/${verificationOutbox.id}/result`,
      headers: workerHeaders,
      payload: {
        attemptNumber: verificationAttempt.attemptNumber,
        outcome: 'delivered',
        providerMessageId: 'verification-message',
      },
    });
    expect(delivered.statusCode).toBe(200);

    const changedEmail = `delivery-changed-${randomUUID()}@example.test`;
    await db.emailVerificationChallenge.updateMany({
      where: { userId: userA.userId, consumedAt: null },
      data: { createdAt: new Date(Date.now() - 61_000) },
    });
    const emailChange = await app.inject({
      method: 'PATCH',
      url: '/api/v1/auth/email',
      headers: headers(userA),
      payload: { email: changedEmail },
    });
    expect(emailChange.statusCode).toBe(202);
    expect(emailChange.json().data).toMatchObject({
      email: changedEmail,
      emailVerified: false,
      status: 'verification_code_sent',
    });
    expect(
      await db.user.findUnique({ where: { id: userA.userId } }),
    ).toMatchObject({ email: changedEmail, emailVerifiedAt: null });
    expect(
      await db.emailVerificationChallenge.count({
        where: { userId: userA.userId, email: changedEmail, consumedAt: null },
      }),
    ).toBe(1);

    const unsentEmail = `delivery-unsent-${randomUUID()}@example.test`;
    await db.emailVerificationChallenge.updateMany({
      where: { userId: userB.userId, consumedAt: null },
      data: { createdAt: new Date(Date.now() - 61_000) },
    });
    const configuredEmailEndpoint = process.env.EMAIL_DELIVERY_ENDPOINT;
    process.env.EMAIL_DELIVERY_ENDPOINT = '';
    const savedWithoutSender = await app.inject({
      method: 'PATCH',
      url: '/api/v1/auth/email',
      headers: headers(userB),
      payload: { email: unsentEmail },
    });
    process.env.EMAIL_DELIVERY_ENDPOINT = configuredEmailEndpoint;
    expect(savedWithoutSender.statusCode).toBe(200);
    expect(savedWithoutSender.json().data).toMatchObject({
      email: unsentEmail,
      status: 'email_saved',
      verificationPending: false,
    });
    expect(
      await db.emailVerificationChallenge.count({ where: { userId: userB.userId } }),
    ).toBe(0);

    const linkChallenge = await app.inject({
      method: 'POST',
      url: '/api/v1/telegram/link-challenges',
      headers: headers(userA),
      payload: {},
    });
    expect(linkChallenge.statusCode).toBe(201);
    const deepLink = new URL(linkChallenge.json().data.deepLink);
    const startToken = deepLink.searchParams.get('start')!;

    const rejectedGroup = await app.inject({
      method: 'POST',
      url: '/internal/v1/telegram/link',
      headers: workerHeaders,
      payload: {
        startToken,
        chatType: 'group',
        chatId: '-100123',
        telegramUserId: '123',
        username: 'person',
      },
    });
    expect(rejectedGroup.statusCode).toBe(400);

    const linked = await app.inject({
      method: 'POST',
      url: '/internal/v1/telegram/link',
      headers: workerHeaders,
      payload: {
        startToken,
        chatType: 'private',
        chatId: '123456789',
        telegramUserId: '123456789',
        username: 'person',
      },
    });
    expect(linked.statusCode).toBe(202);
    expect(linked.json().data.accepted).toBe(true);
    const replayLink = await app.inject({
      method: 'POST',
      url: '/internal/v1/telegram/link',
      headers: workerHeaders,
      payload: {
        startToken,
        chatType: 'private',
        chatId: '123456789',
        telegramUserId: '123456789',
      },
    });
    expect(replayLink.json().data.duplicate).toBe(true);

    const expiredChallengeResponse = await app.inject({
      method: 'POST',
      url: '/api/v1/telegram/link-challenges',
      headers: headers(userA),
      payload: {},
    });
    const expiredDeepLink = new URL(expiredChallengeResponse.json().data.deepLink);
    const expiredToken = expiredDeepLink.searchParams.get('start')!;
    const latestChallenge = await db.telegramLinkChallenge.findFirstOrThrow({
      where: { userId: userA.userId, consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    await db.telegramLinkChallenge.update({
      where: { id: latestChallenge.id },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    const expiredLink = await app.inject({
      method: 'POST',
      url: '/internal/v1/telegram/link',
      headers: workerHeaders,
      payload: {
        startToken: expiredToken,
        chatType: 'private',
        chatId: '999999999',
        telegramUserId: '999999999',
      },
    });
    expect(expiredLink.json().data.accepted).toBe(false);
    expect(
      await db.telegramAccount.findUnique({ where: { userId: userA.userId } }),
    ).toMatchObject({ telegramUserId: '123456789' });

    const foreignChallengeResponse = await app.inject({
      method: 'POST',
      url: '/api/v1/telegram/link-challenges',
      headers: headers(userB),
      payload: {},
    });
    const foreignDeepLink = new URL(foreignChallengeResponse.json().data.deepLink);
    const foreignToken = foreignDeepLink.searchParams.get('start')!;
    const linkedToOtherUser = await app.inject({
      method: 'POST',
      url: '/internal/v1/telegram/link',
      headers: workerHeaders,
      payload: {
        startToken: foreignToken,
        chatType: 'private',
        chatId: '123456789',
        telegramUserId: '123456789',
        username: 'person',
      },
    });
    expect(linkedToOtherUser.statusCode).toBe(409);
    expect(
      await db.telegramAccount.findUnique({ where: { userId: userB.userId } }),
    ).toBeNull();

    const linkStatus = await app.inject({
      method: 'GET',
      url: '/api/v1/telegram/link',
      headers: { cookie: userA.cookie },
    });
    expect(linkStatus.json().data).toMatchObject({ linked: true, username: 'person' });
    expect(linkStatus.json().data).not.toHaveProperty('chatId');
    const unlinked = await app.inject({
      method: 'DELETE',
      url: '/api/v1/telegram/link',
      headers: headers(userA),
    });
    expect(unlinked.statusCode).toBe(204);

    const status = await app.inject({
      method: 'GET',
      url: '/api/v1/delivery/status',
      headers: { cookie: userA.cookie },
    });
    expect(status.statusCode).toBe(200);
    expect(status.json().data[0]).not.toHaveProperty('recipient');
    expect(status.json().data[0]).not.toHaveProperty('payload');
  });
});
