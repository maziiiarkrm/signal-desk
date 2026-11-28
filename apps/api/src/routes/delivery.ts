import type { FastifyInstance, FastifyReply } from 'fastify';
import { Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { requireUser } from '../auth.js';
import { isEmailSenderConfigured } from '../delivery/email-config.js';
import { hasValidWorkerToken } from '../security.js';
import { enrichOverlapNotice } from '../trader-overlap/metadata.js';

const claimQuerySchema = z.object({
  channels: z.string().transform((value) => value.split(',')).pipe(
    z.array(z.enum(['email', 'telegram'])).min(1).max(2),
  ),
  limit: z.coerce.number().int().min(1).max(50).default(25),
});
const resultSchema = z
  .object({
    attemptNumber: z.number().int().positive(),
    outcome: z.enum(['delivered', 'retryable_failure', 'permanent_failure']),
    errorCode: z.string().regex(/^[A-Z0-9_]{1,64}$/).nullable().optional(),
    providerMessageId: z.string().max(191).nullable().optional(),
  })
  .strict();
const preferencePatchSchema = z
  .object({
    emailEnabled: z.boolean().optional(),
    telegramEnabled: z.boolean().optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.emailEnabled !== undefined || value.telegramEnabled !== undefined,
    { message: 'Choose at least one delivery preference to update.' },
  );

function unauthorizedWorker(reply: FastifyReply) {
  return reply.status(401).send({
    error: { code: 'UNAUTHORIZED', message: 'Worker token required.' },
  });
}

async function channelEnabled(
  prisma: Prisma.TransactionClient,
  outbox: {
    userId: string;
    workspaceId: string;
    channel: 'email' | 'telegram';
    sourceType: 'holder_activity' | 'combo_event' | 'email_verification' | 'trader_overlap_event';
    sourceId: string | null;
    payload: Prisma.JsonValue;
  },
) {
  if (outbox.sourceType === 'email_verification') return true;
  if (outbox.sourceType === 'trader_overlap_event' && outbox.sourceId) {
    const rule = await prisma.traderOverlapAlert.findFirst({ where: { id: outbox.sourceId, workspaceId: outbox.workspaceId } });
    return Boolean(rule?.enabled && (outbox.channel === 'email' ? rule.emailEnabled : rule.telegramEnabled));
  }
  if (outbox.sourceType === 'combo_event' && outbox.sourceId) {
    const combo = await prisma.comboWatchlist.findFirst({
      where: { id: outbox.sourceId, workspaceId: outbox.workspaceId },
      select: { enabled: true, emailEnabled: true, telegramEnabled: true },
    });
    if (!combo?.enabled) return false;
    return outbox.channel === 'email'
      ? combo.emailEnabled
      : combo.telegramEnabled;
  }
  const payload =
    typeof outbox.payload === 'object' && outbox.payload !== null
      ? (outbox.payload as Record<string, Prisma.JsonValue>)
      : {};
  const holderId = typeof payload.holderId === 'string' ? payload.holderId : null;
  const holderKind =
    payload.holderKind === 'person' || payload.holderKind === 'wallet'
      ? payload.holderKind
      : null;
  if (!holderId || !holderKind) return false;
  const preference =
    holderKind === 'person'
      ? await prisma.personDeliveryPreference.findUnique({
          where: {
            userId_personId: { userId: outbox.userId, personId: holderId },
            workspaceId: outbox.workspaceId,
          },
        })
      : await prisma.walletDeliveryPreference.findUnique({
          where: {
            userId_walletId: { userId: outbox.userId, walletId: holderId },
            workspaceId: outbox.workspaceId,
          },
        });
  return outbox.channel === 'email'
    ? Boolean(preference?.emailEnabled)
    : Boolean(preference?.telegramEnabled);
}

function retryDelayMs(attemptNumber: number) {
  return Math.min(60_000 * 2 ** Math.max(0, attemptNumber - 1), 6 * 60 * 60_000);
}

async function reconcileBlockedOutbox(
  prisma: PrismaClient,
  input: {
    userId: string;
    workspaceId: string;
    sourceType: 'holder_activity' | 'combo_event';
    sourceId: string;
    channel: 'email' | 'telegram';
    enabled: boolean;
  },
) {
  if (input.enabled) {
    await prisma.deliveryOutbox.updateMany({
      where: {
        workspaceId: input.workspaceId,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        channel: input.channel,
        status: 'blocked',
        lastErrorCode: 'CHANNEL_DISABLED',
      },
      data: { status: 'pending', lastErrorCode: null, nextAttemptAt: new Date() },
    });
  } else {
    await prisma.deliveryOutbox.updateMany({
      where: {
        workspaceId: input.workspaceId,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        channel: input.channel,
        status: { in: ['pending', 'processing'] },
      },
      data: {
        status: 'blocked',
        lastErrorCode: 'CHANNEL_DISABLED',
        leaseExpiresAt: null,
      },
    });
  }
}

export function registerDeliveryRoutes(app: FastifyInstance, prisma: PrismaClient) {
  app.get('/api/v1/delivery/preferences', async (request, reply) => {
    const user = await requireUser(request, reply, prisma);
    if (!user) return;
    const [people, wallets, combos, personPreferences, walletPreferences, telegram, emailChallenge] =
      await Promise.all([
        prisma.watchlistPerson.findMany({
          where: { workspaceId: user.workspace.id },
          select: { id: true, name: true },
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
        }),
        prisma.watchlistWallet.findMany({
          where: { workspaceId: user.workspace.id, personId: null },
          select: { id: true, label: true, network: true, normalizedAddress: true },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
        prisma.comboWatchlist.findMany({
          where: { workspaceId: user.workspace.id },
          select: { id: true, name: true, emailEnabled: true, telegramEnabled: true },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        }),
        prisma.personDeliveryPreference.findMany({ where: { workspaceId: user.workspace.id } }),
        prisma.walletDeliveryPreference.findMany({ where: { workspaceId: user.workspace.id } }),
        prisma.telegramAccount.findUnique({
          where: { workspaceId: user.workspace.id },
          select: { username: true, linkedAt: true },
        }),
        prisma.emailVerificationChallenge.findFirst({
          where: {
            workspaceId: user.workspace.id,
            email: user.workspace.notificationEmail ?? undefined,
            consumedAt: null,
            attemptCount: { lt: 5 },
            expiresAt: { gt: new Date() },
          },
          select: { id: true },
        }),
      ]);
    const byPerson = new Map(personPreferences.map((item) => [item.personId, item]));
    const byWallet = new Map(walletPreferences.map((item) => [item.walletId, item]));
    const notificationEmail = user.workspace.notificationEmail;
    return {
      data: {
        email: {
          address: notificationEmail,
          verified: notificationEmail !== null && Boolean(user.workspace.notificationEmailVerifiedAt),
          canRemove: Boolean(user.xOAuthAccount),
          configured: isEmailSenderConfigured(),
          verificationPending: Boolean(emailChallenge),
        },
        telegram: {
          configured: Boolean(
            process.env.TELEGRAM_BOT_USERNAME &&
              process.env.TELEGRAM_BOT_TOKEN &&
              process.env.WORKER_INGEST_TOKEN &&
              process.env.ALERT_DELIVERY_ENABLED === 'true',
          ),
          linked: Boolean(telegram),
          ...telegram,
        },
        people: people.map((person) => ({
          ...person,
          emailEnabled: byPerson.get(person.id)?.emailEnabled ?? false,
          telegramEnabled: byPerson.get(person.id)?.telegramEnabled ?? false,
        })),
        wallets: wallets.map((wallet) => ({
          ...wallet,
          emailEnabled: byWallet.get(wallet.id)?.emailEnabled ?? false,
          telegramEnabled: byWallet.get(wallet.id)?.telegramEnabled ?? false,
        })),
        combos,
      },
    };
  });

  app.patch<{ Params: { kind: string; holderId: string } }>(
    '/api/v1/delivery/holders/:kind/:holderId',
    async (request, reply) => {
      const user = await requireUser(request, reply, prisma, true);
      if (!user) return;
      const kind = z.enum(['person', 'wallet']).parse(request.params.kind);
      const holderId = z.string().uuid().parse(request.params.holderId);
      const input = preferencePatchSchema.parse(request.body);
      if (kind === 'person') {
        const person = await prisma.watchlistPerson.findFirst({
          where: { id: holderId, workspaceId: user.workspace.id },
          select: { id: true },
        });
        if (!person) return reply.status(404).send({ error: { code: 'NOT_FOUND' } });
        const preference = await prisma.personDeliveryPreference.upsert({
          where: { userId_personId: { userId: user.id, personId: holderId }, workspaceId: user.workspace.id },
          update: input,
          create: {
            userId: user.id,
            workspaceId: user.workspace.id,
            personId: holderId,
            emailEnabled: input.emailEnabled ?? false,
            telegramEnabled: input.telegramEnabled ?? false,
          },
        });
        for (const channel of ['email', 'telegram'] as const) {
          const enabled = input[`${channel}Enabled`];
          if (enabled !== undefined)
            await reconcileBlockedOutbox(prisma, {
              userId: user.id,
              workspaceId: user.workspace.id,
              sourceType: 'holder_activity',
              sourceId: holderId,
              channel,
              enabled,
            });
        }
        return { data: preference };
      }

      const wallet = await prisma.watchlistWallet.findFirst({
        where: { id: holderId, workspaceId: user.workspace.id },
        select: { id: true, personId: true },
      });
      if (!wallet) return reply.status(404).send({ error: { code: 'NOT_FOUND' } });
      if (wallet.personId)
        return reply.status(409).send({
          error: { code: 'PERSON_WALLET_USES_PERSON_PREFERENCES' },
        });
      const preference = await prisma.walletDeliveryPreference.upsert({
        where: { userId_walletId: { userId: user.id, walletId: holderId }, workspaceId: user.workspace.id },
        update: input,
        create: {
          userId: user.id,
          workspaceId: user.workspace.id,
          walletId: holderId,
          emailEnabled: input.emailEnabled ?? false,
          telegramEnabled: input.telegramEnabled ?? false,
        },
      });
      for (const channel of ['email', 'telegram'] as const) {
        const enabled = input[`${channel}Enabled`];
        if (enabled !== undefined)
          await reconcileBlockedOutbox(prisma, {
            userId: user.id,
            workspaceId: user.workspace.id,
            sourceType: 'holder_activity',
            sourceId: holderId,
            channel,
            enabled,
          });
      }
      return { data: preference };
    },
  );

  app.patch<{ Params: { comboId: string } }>(
    '/api/v1/watchlist/combos/:comboId/delivery',
    async (request, reply) => {
      const user = await requireUser(request, reply, prisma, true);
      if (!user) return;
      const comboId = z.string().uuid().parse(request.params.comboId);
      const input = preferencePatchSchema.parse(request.body);
      const combo = await prisma.comboWatchlist.updateMany({
        where: { id: comboId, workspaceId: user.workspace.id },
        data: input,
      });
      if (!combo.count) return reply.status(404).send({ error: { code: 'NOT_FOUND' } });
      for (const channel of ['email', 'telegram'] as const) {
        const enabled = input[`${channel}Enabled`];
        if (enabled !== undefined)
          await reconcileBlockedOutbox(prisma, {
            userId: user.id,
            workspaceId: user.workspace.id,
            sourceType: 'combo_event',
            sourceId: comboId,
            channel,
            enabled,
          });
      }
      return {
        data: await prisma.comboWatchlist.findFirst({
          where: { id: comboId, workspaceId: user.workspace.id },
          select: { id: true, emailEnabled: true, telegramEnabled: true },
        }),
      };
    },
  );

  app.get('/internal/v1/delivery/outbox', async (request, reply) => {
    if (!hasValidWorkerToken(request.headers['x-worker-token']))
      return unauthorizedWorker(reply);
    const query = claimQuerySchema.parse(request.query);
    const now = new Date();

    const jobs = await prisma.$transaction(async (transaction) => {
      const selected = await transaction.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "DeliveryOutbox"
        WHERE "channel"::text IN (${Prisma.join(query.channels)})
          AND (
            ("status" = 'pending' AND "nextAttemptAt" <= ${now})
            OR ("status" = 'processing' AND "leaseExpiresAt" <= ${now})
          )
        ORDER BY "createdAt" ASC
        LIMIT ${query.limit}
        FOR UPDATE SKIP LOCKED
      `;
      const claimed = [];
      for (const { id } of selected) {
        const item = await transaction.deliveryOutbox.findUnique({
          where: { id },
          include: {
            workspace: {
              select: {
                notificationEmail: true,
                notificationEmailVerifiedAt: true,
                telegramAccount: { select: { chatId: true } },
              },
            },
          },
        });
        if (!item) continue;
        if (item.status === 'processing' && item.channel === 'telegram') {
          await transaction.deliveryAttempt.updateMany({
            where: {
              outboxId: id,
              attemptNumber: item.attemptCount,
              status: 'processing',
            },
            data: {
              status: 'permanent_failure',
              errorCode: 'DELIVERY_RESULT_UNKNOWN',
              finishedAt: now,
            },
          });
          await transaction.deliveryOutbox.update({
            where: { id },
            data: {
              status: 'failed',
              lastErrorCode: 'DELIVERY_RESULT_UNKNOWN',
              leaseExpiresAt: null,
            },
          });
          continue;
        }
        if (item.status === 'processing')
          await transaction.deliveryAttempt.updateMany({
            where: {
              outboxId: id,
              attemptNumber: item.attemptCount,
              status: 'processing',
            },
            data: {
              status: 'retryable_failure',
              errorCode: 'DELIVERY_LEASE_EXPIRED',
              finishedAt: now,
            },
          });
        if (!(await channelEnabled(transaction, item))) {
          await transaction.deliveryOutbox.update({
            where: { id },
            data: {
              status: 'blocked',
              lastErrorCode: 'CHANNEL_DISABLED',
              leaseExpiresAt: null,
            },
          });
          continue;
        }
        if (
          item.channel === 'email' &&
          item.sourceType !== 'email_verification' &&
          (!item.workspace.notificationEmail || !item.workspace.notificationEmailVerifiedAt)
        ) {
          await transaction.deliveryOutbox.update({
            where: { id },
            data: {
              status: 'blocked',
              lastErrorCode: 'UNVERIFIED_EMAIL',
              leaseExpiresAt: null,
            },
          });
          continue;
        }
        if (item.channel === 'telegram' && !item.workspace.telegramAccount) {
          await transaction.deliveryOutbox.update({
            where: { id },
            data: {
              status: 'blocked',
              lastErrorCode: 'TELEGRAM_NOT_LINKED',
              leaseExpiresAt: null,
            },
          });
          continue;
        }

        const attemptNumber = item.attemptCount + 1;
        await transaction.deliveryOutbox.update({
          where: { id },
          data: {
            status: 'processing',
            attemptCount: attemptNumber,
            lastAttemptAt: now,
            leaseExpiresAt: new Date(now.getTime() + 2 * 60_000),
            lastErrorCode: null,
          },
        });
        await transaction.deliveryAttempt.create({
          data: { outboxId: id, attemptNumber, status: 'processing' },
        });
        claimed.push({
          id,
          attemptNumber,
          channel: item.channel,
          payload: item.payload,
            idempotencyKey: `${item.workspaceId}:${item.channel}:${item.eventKey}`,
            recipient:
              item.channel === 'email'
                ? item.workspace.notificationEmail!
                : item.workspace.telegramAccount!.chatId,
        });
      }
      return claimed;
    });
    const enriched = await Promise.all(jobs.map(async job => {
      const payload = job.payload as Record<string, unknown>;
      if (payload?.template !== 'trader_overlap_event') return job;
      const value = await enrichOverlapNotice(payload);
      await prisma.deliveryOutbox.updateMany({ where: { id: job.id }, data: { payload: value } });
      if (typeof payload.eventId === 'string') await prisma.traderOverlapEvent.updateMany({ where: { id: payload.eventId }, data: { payload: value } });
      return { ...job, payload: value };
    }));
    return { data: enriched };
  });

  app.post<{ Params: { id: string } }>(
    '/internal/v1/delivery/outbox/:id/result',
    async (request, reply) => {
      if (!hasValidWorkerToken(request.headers['x-worker-token']))
        return unauthorizedWorker(reply);
      const id = z.string().uuid().parse(request.params.id);
      const input = resultSchema.parse(request.body);
      const now = new Date();
      const outcome = await prisma.$transaction(async (transaction) => {
        const item = await transaction.deliveryOutbox.findUnique({
          where: { id },
          select: { status: true, attemptCount: true },
        });
        if (!item) return 'not-found' as const;
        const attempt = await transaction.deliveryAttempt.findUnique({
          where: { outboxId_attemptNumber: { outboxId: id, attemptNumber: input.attemptNumber } },
          select: { status: true },
        });
        if (!attempt) return 'not-found' as const;
        if (attempt.status !== 'processing') return 'duplicate' as const;
        if (
          item.status !== 'processing' ||
          item.attemptCount !== input.attemptNumber
        )
          return 'duplicate' as const;

        const attemptStatus =
          input.outcome === 'delivered'
            ? 'delivered'
            : input.outcome === 'retryable_failure'
              ? 'retryable_failure'
              : 'permanent_failure';
        await transaction.deliveryAttempt.update({
          where: {
            outboxId_attemptNumber: { outboxId: id, attemptNumber: input.attemptNumber },
          },
          data: {
            status: attemptStatus,
            errorCode: input.errorCode ?? null,
            providerMessageId: input.providerMessageId ?? null,
            finishedAt: now,
          },
        });

        if (input.outcome === 'delivered') {
          await transaction.deliveryOutbox.update({
            where: { id },
            data: {
              status: 'delivered',
              deliveredAt: now,
              leaseExpiresAt: null,
              lastErrorCode: null,
              providerMessageId: input.providerMessageId ?? null,
            },
          });
          return 'updated' as const;
        }

        const exhausted =
          input.outcome === 'permanent_failure' || input.attemptNumber >= 8;
        await transaction.deliveryOutbox.update({
          where: { id },
          data: {
            status: exhausted ? 'failed' : 'pending',
            nextAttemptAt: exhausted
              ? now
              : new Date(now.getTime() + retryDelayMs(input.attemptNumber)),
            leaseExpiresAt: null,
            lastErrorCode: input.errorCode ?? 'DELIVERY_FAILED',
            providerMessageId: input.providerMessageId ?? null,
          },
        });
        return 'updated' as const;
      });
      if (outcome === 'not-found')
        return reply.status(404).send({ error: { code: 'NOT_FOUND' } });
      return { data: { updated: outcome === 'updated', duplicate: outcome === 'duplicate' } };
    },
  );

  app.get('/api/v1/delivery/status', async (request, reply) => {
    const user = await requireUser(request, reply, prisma);
    if (!user) return;
    const data = await prisma.deliveryOutbox.findMany({
      where: { workspaceId: user.workspace.id },
      select: {
        id: true,
        channel: true,
        sourceType: true,
        status: true,
        attemptCount: true,
        lastErrorCode: true,
        createdAt: true,
        updatedAt: true,
        deliveredAt: true,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 100,
    });
    return { data };
  });
}
