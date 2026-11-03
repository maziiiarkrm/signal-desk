import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { requireUser } from '../auth.js';
import { isUniqueConstraintError } from '../errors.js';
import { hasValidWorkerToken } from '../security.js';

const telegramUpdateSchema = z
  .object({
    startToken: z.string().min(32).max(128),
    chatType: z.string().max(32),
    chatId: z.string().min(1).max(64),
    telegramUserId: z.string().min(1).max(64),
    username: z.string().max(64).nullable().optional(),
  })
  .strict();

function hashLinkToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

function unauthorizedWorker(reply: FastifyReply) {
  return reply.status(401).send({
    error: { code: 'UNAUTHORIZED', message: 'Worker token required.' },
  });
}

export function registerTelegramRoutes(
  app: FastifyInstance,
  prisma: PrismaClient,
) {
  app.get('/api/v1/telegram/link', async (request, reply) => {
    const user = await requireUser(request, reply, prisma);
    if (!user) return;
    const link = await prisma.telegramAccount.findUnique({
      where: { workspaceId: user.workspace.id },
      select: { username: true, linkedAt: true },
    });
    return { data: { linked: Boolean(link), ...link } };
  });

  app.post('/api/v1/telegram/link-challenges', async (request, reply) => {
    const user = await requireUser(request, reply, prisma, true);
    if (!user) return;
    const username = process.env.TELEGRAM_BOT_USERNAME?.replace(/^@/, '');
    if (
      !username ||
      !process.env.TELEGRAM_BOT_TOKEN ||
      process.env.ALERT_DELIVERY_ENABLED !== 'true' ||
      !/^[A-Za-z0-9_]{5,32}$/.test(username)
    )
      return reply.status(503).send({
        error: {
          code: 'TELEGRAM_UNCONFIGURED',
          message: 'Telegram linking is not configured.',
          requestId: request.id,
        },
      });
    const recentChallenges = await prisma.telegramLinkChallenge.count({
      where: {
        workspaceId: user.workspace.id,
        createdAt: { gt: new Date(Date.now() - 60 * 60_000) },
      },
    });
    if (recentChallenges >= 5)
      return reply.status(429).send({
        error: {
          code: 'TELEGRAM_LINK_RATE_LIMITED',
          message: 'Too many Telegram link attempts. Try again later.',
          requestId: request.id,
        },
      });

    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + 10 * 60_000);
    await prisma.telegramLinkChallenge.create({
      data: {
        userId: user.id,
        workspaceId: user.workspace.id,
        tokenHash: hashLinkToken(token),
        expiresAt,
      },
    });
    return reply.status(201).send({
      data: {
        deepLink: `https://t.me/${username}?start=${token}`,
        expiresAt,
      },
    });
  });

  app.delete('/api/v1/telegram/link', async (request, reply) => {
    const user = await requireUser(request, reply, prisma, true);
    if (!user) return;
    await prisma.telegramAccount.deleteMany({ where: { workspaceId: user.workspace.id } });
    await prisma.deliveryOutbox.updateMany({
      where: {
        workspaceId: user.workspace.id,
        channel: 'telegram',
        status: { in: ['pending', 'processing'] },
      },
      data: {
        status: 'blocked',
        lastErrorCode: 'TELEGRAM_UNLINKED',
        leaseExpiresAt: null,
      },
    });
    return reply.status(204).send();
  });

  app.post('/internal/v1/telegram/link', async (request, reply) => {
    if (!hasValidWorkerToken(request.headers['x-worker-token']))
      return unauthorizedWorker(reply);
    const input = telegramUpdateSchema.parse(request.body);
    if (input.chatType !== 'private' || input.chatId !== input.telegramUserId)
      return reply.status(400).send({
        error: { code: 'TELEGRAM_PRIVATE_CHAT_REQUIRED' },
      });

    try {
      const linked = await prisma.$transaction(async (transaction) => {
        const challenge = await transaction.telegramLinkChallenge.findUnique({
          where: { tokenHash: hashLinkToken(input.startToken) },
          select: { id: true, userId: true, workspaceId: true, expiresAt: true, consumedAt: true },
        });
        if (
          !challenge ||
          challenge.consumedAt ||
          challenge.expiresAt <= new Date()
        )
          return 'invalid' as const;

        const linkedElsewhere = await transaction.telegramAccount.findFirst({
          where: {
            telegramUserId: input.telegramUserId,
            workspaceId: { not: challenge.workspaceId },
          },
          select: { id: true },
        });
        if (linkedElsewhere) return 'linked-elsewhere' as const;

        const consumed = await transaction.telegramLinkChallenge.updateMany({
          where: {
            id: challenge.id,
            consumedAt: null,
            expiresAt: { gt: new Date() },
          },
          data: { consumedAt: new Date() },
        });
        if (!consumed.count) return 'invalid' as const;
        await transaction.telegramAccount.upsert({
          where: { workspaceId: challenge.workspaceId },
          update: {
            telegramUserId: input.telegramUserId,
            chatId: input.chatId,
            username: input.username ?? null,
            linkedAt: new Date(),
          },
          create: {
            userId: challenge.userId,
            workspaceId: challenge.workspaceId,
            telegramUserId: input.telegramUserId,
            chatId: input.chatId,
            username: input.username ?? null,
          },
        });
        return 'linked' as const;
      });
      if (linked === 'linked-elsewhere')
        return reply.status(409).send({
          error: { code: 'TELEGRAM_ACCOUNT_IN_USE' },
        });
      return reply.status(202).send({
        data: { accepted: linked === 'linked', duplicate: linked === 'invalid' },
      });
    } catch (error) {
      if (isUniqueConstraintError(error))
        return reply.status(409).send({
          error: { code: 'TELEGRAM_ACCOUNT_IN_USE' },
        });
      throw error;
    }
  });
}
