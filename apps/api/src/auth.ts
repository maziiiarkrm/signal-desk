import argon2 from 'argon2';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { isEmailSenderConfigured } from './delivery/email-config.js';
import { enqueueDelivery } from './delivery/outbox.js';

const SESSION_COOKIE = 'cti_session';
const X_OAUTH_STATE_COOKIE = 'cti_x_oauth_state';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const X_OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const EMAIL_CODE_TTL_MS = 10 * 60 * 1000;
const EMAIL_CODE_MAX_ATTEMPTS = 5;
const credentialsSchema = z.object({
  email: z
    .string()
    .trim()
    .email()
    .max(320)
    .transform((email) => email.toLowerCase()),
  password: z.string().min(12).max(128),
});
const emailVerificationSchema = z.object({ code: z.string().regex(/^\d{8}$/) });
const loginAttempts = new Map<string, { startedAt: number; count: number }>();
const pendingXOAuthStates = new Map<
  string,
  { verifier: string; redirectUri: string; createdAt: number }
>();

export function registerAuthRoutes(
  app: FastifyInstance,
  prisma: PrismaClient,
  authFetcher: typeof fetch = fetch,
) {
  // Email/password auth remains available only to the automated integration
  // tests. All app runtime sign-in must go through X OAuth.
  if (process.env.NODE_ENV === 'test') {
    app.post('/api/v1/auth/register', async (request, reply) => {
    if (limitAuthAttempt(request, reply)) return;
    const { email, password } = credentialsSchema.parse(request.body);
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    const workspaceId = randomUUID();
    let user: Prisma.UserGetPayload<{ include: { workspace: true } }>;
    try {
      user = await prisma.$transaction(async (transaction) => {
        const created = await transaction.user.create({
          data: {
            email,
            passwordHash,
            workspace: {
              create: { id: workspaceId, name: 'My workspace', notificationEmail: email },
            },
            alertPreferences: { create: { workspaceId } },
          },
          include: { workspace: true },
        });
        await createEmailVerificationDelivery(transaction, created.id, workspaceId, email);
        return created;
      });
    } catch (error) {
      if (isPrismaUniqueError(error))
        return reply.status(409).send({
          error: {
            code: 'EMAIL_IN_USE',
            message: 'An account already exists for that email.',
            requestId: request.id,
          },
        });
      throw error;
    }
    const session = await createSession(prisma, user.id);
    setSessionCookie(reply, session.token);
    return reply.status(201).send({
      data: { user: publicUser(user) },
      csrfToken: session.csrfToken,
    });
    });

    app.post('/api/v1/auth/login', async (request, reply) => {
    if (limitAuthAttempt(request, reply)) return;
    const { email, password } = credentialsSchema.parse(request.body);
    const user = await prisma.user.findUnique({ where: { email }, include: { workspace: true } });
    let passwordMatches = false;
    if (user) {
      try {
        passwordMatches = await argon2.verify(user.passwordHash, password);
      } catch {
        passwordMatches = false;
      }
    }
    if (!user || !passwordMatches)
      return reply.status(401).send({
        error: {
          code: 'INVALID_CREDENTIALS',
          message: 'Email or password is incorrect.',
          requestId: request.id,
        },
      });
    const session = await createSession(prisma, user.id);
    setSessionCookie(reply, session.token);
    return { data: { user: publicUser(user) }, csrfToken: session.csrfToken };
    });
  }

  app.get('/api/v1/auth/x/start', async (request, reply) => {
    if (limitAuthAttempt(request, reply)) return;
    const config = xOAuthConfig();
    if (!config)
      return reply.status(503).send({
        error: {
          code: 'X_OAUTH_UNCONFIGURED',
          message: 'X sign-in is not configured on the server.',
          requestId: request.id,
        },
      });

    pruneXOAuthStates();
    if (pendingXOAuthStates.size >= 10_000)
      return reply.status(503).send({
        error: {
          code: 'X_OAUTH_BUSY',
          message: 'X sign-in is temporarily busy. Try again shortly.',
          requestId: request.id,
        },
      });

    const state = randomBytes(32).toString('base64url');
    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    pendingXOAuthStates.set(state, {
      verifier,
      redirectUri: config.redirectUri,
      createdAt: Date.now(),
    });
    setXOAuthStateCookie(reply, state);
    const authorizeUrl = new URL('https://x.com/i/oauth2/authorize');
    authorizeUrl.search = new URLSearchParams({
      response_type: 'code',
      client_id: config.clientId,
      redirect_uri: config.redirectUri,
      scope: 'tweet.read users.read',
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    }).toString();
    return {
      data: {
        authorizationUrl: authorizeUrl.toString(),
        callbackOrigin: new URL(config.redirectUri).origin,
      },
    };
  });

  app.get<{
    Querystring: { code?: string; state?: string; error?: string };
  }>(
    '/api/v1/auth/x/callback',
    { logLevel: 'silent' },
    async (request, reply) => {
    const config = xOAuthConfig();
    if (!config) return redirectToXAuthResult(reply, 'unconfigured');
    const { code, state, error } = request.query;
    const browserState = request.cookies?.[X_OAUTH_STATE_COOKIE];
    if (!state || !browserState || state !== browserState)
      return redirectToXAuthResult(reply, 'invalid_state');
    const pending = pendingXOAuthStates.get(state);
    pendingXOAuthStates.delete(state);
    if (!pending || Date.now() - pending.createdAt > X_OAUTH_STATE_TTL_MS)
      return redirectToXAuthResult(reply, 'invalid_state');
    if (error || !code) return redirectToXAuthResult(reply, 'cancelled');

    let failureStage:
      | 'token_exchange_failed'
      | 'profile_lookup_failed'
      | 'account_create_failed' = 'token_exchange_failed';
    try {
      const tokenResponse = await authFetcher('https://api.x.com/2/oauth2/token', {
        method: 'POST',
        headers: {
          authorization: `Basic ${Buffer.from(
            `${config.clientId}:${config.clientSecret}`,
          ).toString('base64')}`,
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json',
        },
        body: new URLSearchParams({
          code,
          grant_type: 'authorization_code',
          redirect_uri: pending.redirectUri,
          code_verifier: pending.verifier,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const tokenPayload: unknown = await tokenResponse.json().catch(() => null);
      const accessToken =
        tokenResponse.ok &&
        typeof tokenPayload === 'object' &&
        tokenPayload !== null &&
        'access_token' in tokenPayload &&
        typeof tokenPayload.access_token === 'string'
          ? tokenPayload.access_token
          : null;
      if (!accessToken)
        return redirectToXAuthResult(reply, 'token_exchange_failed');

      failureStage = 'profile_lookup_failed';
      const profileResponse = await authFetcher('https://api.x.com/2/users/me', {
        headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      });
      const profilePayload: unknown = await profileResponse.json().catch(() => null);
      const user =
        profileResponse.ok && typeof profilePayload === 'object' && profilePayload !== null && 'data' in profilePayload
          ? asXProfile(profilePayload.data)
          : null;
      if (!user) return redirectToXAuthResult(reply, 'profile_lookup_failed');

      failureStage = 'account_create_failed';
      const passwordHash = await argon2.hash(randomBytes(32).toString('base64url'), {
        type: argon2.argon2id,
      });
      const workspaceId = randomUUID();
      const identity = await prisma.xOAuthAccount.upsert({
        where: { xUserId: user.id },
        update: { username: user.username, displayName: user.name },
        create: {
          xUserId: user.id,
          username: user.username,
          displayName: user.name,
          user: {
            create: {
              email: `x-${user.id}@accounts.signaldesk.invalid`,
              passwordHash,
              workspace: { create: { id: workspaceId, name: 'My workspace' } },
              alertPreferences: { create: { workspaceId } },
            },
          },
        },
        include: { user: true },
      });
      const session = await createSession(prisma, identity.userId);
      setSessionCookie(reply, session.token);
      return redirectToXAuthResult(reply, 'success');
    } catch (callbackError) {
      request.log.warn(
        {
          errorType:
            callbackError instanceof Error ? callbackError.name : 'Error',
          requestId: request.id,
        },
        'X OAuth callback failed',
      );
      return redirectToXAuthResult(reply, failureStage);
    }
    },
  );

  app.get('/api/v1/auth/me', async (request, reply) => {
    const user = await getSessionUser(request, prisma);
    if (!user) return unauthorized(reply, request);
    return { data: { user: publicUser(user) } };
  });

  app.get('/api/v1/auth/csrf', async (request, reply) => {
    const session = await getSession(request, prisma);
    if (!session) return unauthorized(reply, request);
    return { data: { csrfToken: session.csrfToken } };
  });

  app.post('/api/v1/auth/logout', async (request, reply) => {
    const session = await getSession(request, prisma);
    if (!session) return unauthorized(reply, request);
    if (!isValidCsrf(request, session.csrfToken))
      return csrfFailure(reply, request);
    await prisma.userSession.delete({ where: { id: session.id } });
    clearSessionCookie(reply);
    return reply.status(204).send();
  });

  app.post('/api/v1/auth/email/verify', async (request, reply) => {
    const user = await requireUser(request, reply, prisma, true);
    if (!user) return;
    const { code } = emailVerificationSchema.parse(request.body);
    const now = new Date();
    const workspaceId = user.workspace.id;
    const notificationEmail = user.workspace.notificationEmail;
    if (!notificationEmail)
      return reply.status(400).send({
        error: {
          code: 'EMAIL_NOT_CONFIGURED',
          message: 'Add a notification email address before verifying it.',
          requestId: request.id,
        },
      });
    const outcome = await prisma.$transaction(async (transaction) => {
      const challenge = await transaction.emailVerificationChallenge.findFirst({
        where: {
          workspaceId,
          email: notificationEmail,
          consumedAt: null,
          expiresAt: { gt: now },
        },
        orderBy: { createdAt: 'desc' },
      });
      if (!challenge) return 'invalid' as const;
      if (challenge.attemptCount >= EMAIL_CODE_MAX_ATTEMPTS) return 'locked' as const;

      const expectedHash = Buffer.from(hashEmailVerificationCode(challenge.id, code), 'hex');
      const storedHash = Buffer.from(challenge.tokenHash.trim(), 'hex');
      const matches = expectedHash.length === storedHash.length && timingSafeEqual(expectedHash, storedHash);
      if (!matches) {
        const attempt = await transaction.emailVerificationChallenge.updateMany({
          where: {
            id: challenge.id,
            consumedAt: null,
            attemptCount: { lt: EMAIL_CODE_MAX_ATTEMPTS },
          },
          data: { attemptCount: { increment: 1 } },
        });
        return attempt.count && challenge.attemptCount + 1 < EMAIL_CODE_MAX_ATTEMPTS
          ? 'invalid' as const
          : 'locked' as const;
      }

      const consumed = await transaction.emailVerificationChallenge.updateMany({
        where: {
          id: challenge.id,
          workspaceId,
          email: notificationEmail,
          consumedAt: null,
          expiresAt: { gt: now },
          attemptCount: { lt: EMAIL_CODE_MAX_ATTEMPTS },
        },
        data: { consumedAt: now },
      });
      if (!consumed.count) return 'invalid' as const;
      await transaction.workspace.update({
        where: { id: workspaceId },
        data: { notificationEmailVerifiedAt: now },
      });
      await transaction.user.update({
        where: { id: user.id },
        data: { emailVerifiedAt: now },
      });
      await transaction.deliveryOutbox.updateMany({
        where: {
          workspaceId,
          channel: 'email',
          status: 'blocked',
          lastErrorCode: 'UNVERIFIED_EMAIL',
        },
        data: { status: 'pending', lastErrorCode: null, nextAttemptAt: now },
      });
      return 'verified' as const;
    });
    if (outcome === 'locked')
      return reply.status(429).send({
        error: {
          code: 'EMAIL_VERIFICATION_ATTEMPTS_EXCEEDED',
          message: 'Too many incorrect codes. Request a new verification code.',
          requestId: request.id,
        },
      });
    if (outcome !== 'verified')
      return reply.status(400).send({
        error: {
          code: 'EMAIL_VERIFICATION_INVALID',
          message: 'The verification code is invalid, expired, or already used.',
          requestId: request.id,
        },
      });
    return { data: { emailVerified: true } };
  });

  app.post('/api/v1/auth/email/verification', async (request, reply) => {
    const user = await requireUser(request, reply, prisma, true);
    if (!user) return;
    const workspaceId = user.workspace.id;
    const notificationEmail = user.workspace.notificationEmail;
    if (!notificationEmail)
      return reply.status(400).send({
        error: {
          code: 'EMAIL_NOT_CONFIGURED',
          message: 'Add a notification email address before requesting a code.',
          requestId: request.id,
        },
      });
    if (!isEmailSenderConfigured())
      return reply.status(503).send({
        error: {
          code: 'EMAIL_SENDER_UNCONFIGURED',
          message: 'Email delivery is not configured on the server yet.',
          requestId: request.id,
        },
      });
    if (user.workspace.notificationEmailVerifiedAt)
      return reply.status(409).send({
        error: {
          code: 'EMAIL_ALREADY_VERIFIED',
          message: 'This account email is already verified.',
          requestId: request.id,
        },
      });
    const recentChallenge = await prisma.emailVerificationChallenge.findFirst({
      where: {
        workspaceId,
        consumedAt: null,
        attemptCount: { lt: EMAIL_CODE_MAX_ATTEMPTS },
        createdAt: { gt: new Date(Date.now() - 60_000) },
      },
      select: { id: true },
    });
    if (recentChallenge)
      return reply.status(429).send({
        error: {
          code: 'EMAIL_VERIFICATION_RATE_LIMITED',
          message: 'Wait a minute after your last code before requesting another one.',
          requestId: request.id,
        },
      });
    await prisma.$transaction((transaction) =>
      createEmailVerificationDelivery(transaction, user.id, workspaceId, notificationEmail),
    );
    return reply.status(202).send({ data: { email: notificationEmail, status: 'verification_code_sent' } });
  });

  app.delete('/api/v1/auth/email', async (request, reply) => {
    const user = await requireUser(request, reply, prisma, true);
    if (!user) return;
    if (!user.xOAuthAccount)
      return reply.status(409).send({
        error: {
          code: 'EMAIL_CONTACT_REMOVAL_UNSUPPORTED',
          message: 'Only X accounts can remove their notification email.',
          requestId: request.id,
        },
      });

    const syntheticEmail = `x-${user.xOAuthAccount.xUserId}@accounts.signaldesk.invalid`;
    const workspaceId = user.workspace.id;
    await prisma.$transaction(async (transaction) => {
      await supersedeEmailVerificationChallenges(transaction, user.id, workspaceId);
      await transaction.user.update({
        where: { id: user.id },
        data: { email: syntheticEmail, emailVerifiedAt: null },
      });
      await transaction.workspace.update({
        where: { id: workspaceId },
        data: { notificationEmail: null, notificationEmailVerifiedAt: null },
      });
      await Promise.all([
        transaction.personDeliveryPreference.updateMany({
          where: { workspaceId },
          data: { emailEnabled: false },
        }),
        transaction.walletDeliveryPreference.updateMany({
          where: { workspaceId },
          data: { emailEnabled: false },
        }),
        transaction.comboWatchlist.updateMany({
          where: { workspaceId },
          data: { emailEnabled: false },
        }),
        transaction.deliveryOutbox.updateMany({
          where: {
            workspaceId,
            channel: 'email',
            sourceType: { not: 'email_verification' },
            status: { in: ['pending', 'processing'] },
          },
          data: {
            status: 'blocked',
            lastErrorCode: 'EMAIL_CONTACT_REMOVED',
            leaseExpiresAt: null,
          },
        }),
      ]);
    });
    return { data: { email: null, emailVerified: false, emailRemoved: true } };
  });

  app.patch('/api/v1/auth/email', async (request, reply) => {
    const user = await requireUser(request, reply, prisma, true);
    if (!user) return;
    const input = z.object({ email: credentialsSchema.shape.email }).strict().parse(request.body);
    const workspaceId = user.workspace.id;
    const currentEmail = user.workspace.notificationEmail;
    const emailUnchanged = input.email === currentEmail;
    if (emailUnchanged && user.workspace.notificationEmailVerifiedAt)
      return { data: { email: currentEmail, emailVerified: true, status: 'unchanged' } };
    const codeSending = isEmailSenderConfigured();
    if (emailUnchanged && !codeSending) {
      const pendingChallenge = await prisma.emailVerificationChallenge.findFirst({
        where: {
          workspaceId,
          email: currentEmail,
          consumedAt: null,
          attemptCount: { lt: EMAIL_CODE_MAX_ATTEMPTS },
          expiresAt: { gt: new Date() },
        },
        select: { id: true },
      });
      return reply.status(200).send({
        data: {
          email: currentEmail,
          emailVerified: false,
          status: pendingChallenge ? 'verification_code_pending' : 'email_saved',
          verificationPending: Boolean(pendingChallenge),
        },
      });
    }
    const recentChallenge = await prisma.emailVerificationChallenge.findFirst({
      where: {
        workspaceId,
        consumedAt: null,
        attemptCount: { lt: EMAIL_CODE_MAX_ATTEMPTS },
        createdAt: { gt: new Date(Date.now() - 60_000) },
      },
      select: { id: true },
    });
    if (recentChallenge && emailUnchanged)
      return reply.status(200).send({
        data: {
          email: currentEmail,
          emailVerified: false,
          status: 'verification_code_pending',
          verificationPending: true,
        },
      });
    if (recentChallenge)
      return reply.status(429).send({
        error: {
          code: 'EMAIL_VERIFICATION_RATE_LIMITED',
          message: 'Wait a minute after your last code before changing the notification email.',
          requestId: request.id,
        },
      });
    try {
      await prisma.$transaction(async (transaction) => {
        if (!emailUnchanged) {
          await transaction.workspace.update({
            where: { id: workspaceId },
            data: { notificationEmail: input.email, notificationEmailVerifiedAt: null },
          });
          await transaction.user.update({
            where: { id: user.id },
            data: { email: input.email, emailVerifiedAt: null },
          });
        }
        if (codeSending)
          await createEmailVerificationDelivery(transaction, user.id, workspaceId, input.email);
        else if (!emailUnchanged)
          await supersedeEmailVerificationChallenges(transaction, user.id, workspaceId);
      });
    } catch (error) {
      if (isPrismaUniqueError(error))
        return reply.status(409).send({
          error: {
            code: 'EMAIL_IN_USE',
            message: 'An account already exists for that email.',
            requestId: request.id,
          },
        });
      throw error;
    }
    return reply.status(codeSending ? 202 : 200).send({
      data: {
        email: input.email,
        emailVerified: false,
        status: codeSending ? 'verification_code_sent' : 'email_saved',
        verificationPending: codeSending,
      },
    });
  });
}

export async function requireUser(
  request: FastifyRequest,
  reply: FastifyReply,
  prisma: PrismaClient,
  requireCsrf = false,
) {
  const session = await getSession(request, prisma);
  if (!session) {
    unauthorized(reply, request);
    return null;
  }
  if (requireCsrf && !isValidCsrf(request, session.csrfToken)) {
    csrfFailure(reply, request);
    return null;
  }
  const workspace = session.user.workspace;
  if (!workspace)
    throw new Error('Authenticated user is missing its workspace.');
  return { ...session.user, workspace };
}

async function createSession(prisma: PrismaClient, userId: string) {
  const token = randomBytes(32).toString('base64url');
  const csrfToken = randomBytes(32).toString('hex');
  await prisma.userSession.create({
    data: {
      userId,
      tokenHash: hashToken(token),
      csrfToken,
      expiresAt: new Date(Date.now() + SESSION_TTL_MS),
    },
  });
  return { token, csrfToken };
}

async function getSession(request: FastifyRequest, prisma: PrismaClient) {
  const token = request.cookies?.[SESSION_COOKIE];
  if (!token || token.length > 128) return null;
  const session = await prisma.userSession.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: { include: { xOAuthAccount: true, workspace: true } } },
  });
  if (!session || session.expiresAt <= new Date()) {
    if (session) void prisma.userSession.delete({ where: { id: session.id } });
    return null;
  }
  return session;
}

async function getSessionUser(request: FastifyRequest, prisma: PrismaClient) {
  const session = await getSession(request, prisma);
  return session?.user ?? null;
}

function setSessionCookie(reply: FastifyReply, token: string) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  reply.header(
    'set-cookie',
    `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}${secure}`,
  );
}

function setXOAuthStateCookie(reply: FastifyReply, state: string) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  reply.header(
    'set-cookie',
    `${X_OAUTH_STATE_COOKIE}=${state}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(X_OAUTH_STATE_TTL_MS / 1000)}${secure}`,
  );
}

function clearSessionCookie(reply: FastifyReply) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  reply.header(
    'set-cookie',
    `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`,
  );
}

function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

function isValidCsrf(request: FastifyRequest, expected: string) {
  const candidate = request.headers['x-csrf-token'];
  if (typeof candidate !== 'string') return false;
  const expectedBytes = Buffer.from(expected);
  const actualBytes = Buffer.from(candidate);
  return (
    expectedBytes.length === actualBytes.length &&
    timingSafeEqual(expectedBytes, actualBytes)
  );
}

function limitAuthAttempt(request: FastifyRequest, reply: FastifyReply) {
  const key = `${request.routeOptions.url ?? request.url.split('?')[0]}:${request.ip}`;
  const now = Date.now();
  const previous = loginAttempts.get(key);
  if (!previous || now - previous.startedAt >= 60_000) {
    if (!previous && loginAttempts.size >= 10_000) {
      for (const [attemptKey, value] of loginAttempts)
        if (now - value.startedAt >= 60_000) loginAttempts.delete(attemptKey);
      if (loginAttempts.size >= 10_000) {
        reply.status(429).send({
          error: {
            code: 'RATE_LIMITED',
            message: 'Authentication is temporarily busy. Try again shortly.',
            requestId: request.id,
          },
        });
        return true;
      }
    }
    loginAttempts.set(key, { startedAt: now, count: 1 });
    return false;
  }
  previous.count += 1;
  if (previous.count <= 5) return false;
  reply.status(429).send({
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many authentication attempts. Try again shortly.',
      requestId: request.id,
    },
  });
  return true;
}

function publicUser(user: {
  id: string;
  email: string;
  emailVerifiedAt?: Date | null;
  createdAt: Date;
  xOAuthAccount?: { xUserId: string; username: string; displayName: string | null } | null;
  workspace?: { notificationEmail: string | null; notificationEmailVerifiedAt: Date | null } | null;
}) {
  const xOAuthAccount = user.xOAuthAccount ?? null;
  return {
    id: user.id,
    email: user.workspace?.notificationEmail ?? (xOAuthAccount ? null : user.email),
    emailVerified: Boolean(user.workspace?.notificationEmailVerifiedAt ?? user.emailVerifiedAt),
    authProvider: xOAuthAccount ? 'x' : 'email',
    xUserId: xOAuthAccount?.xUserId ?? null,
    xUsername: xOAuthAccount?.username ?? null,
    displayName: xOAuthAccount?.displayName ?? null,
    createdAt: user.createdAt,
  };
}

function xOAuthConfig() {
  const clientId = process.env.X_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.X_OAUTH_CLIENT_SECRET?.trim();
  const redirectUri = process.env.X_OAUTH_REDIRECT_URI?.trim();
  if (!clientId || !clientSecret || !redirectUri) return null;
  try {
    const parsed = new URL(redirectUri);
    if (
      process.env.NODE_ENV === 'production' &&
      parsed.protocol !== 'https:'
    )
      return null;
  } catch {
    return null;
  }
  return { clientId, clientSecret, redirectUri };
}

function asXProfile(value: unknown) {
  if (typeof value !== 'object' || value === null || !('id' in value)) return null;
  const record = value as Record<string, unknown>;
  if (
    typeof record.id !== 'string' ||
    !/^\d{1,32}$/.test(record.id) ||
    typeof record.username !== 'string' ||
    !/^[A-Za-z0-9_]{1,15}$/.test(record.username)
  )
    return null;
  return {
    id: record.id,
    username: record.username,
    name: typeof record.name === 'string' ? record.name.slice(0, 191) : null,
  };
}

function pruneXOAuthStates() {
  const oldestAllowed = Date.now() - X_OAUTH_STATE_TTL_MS;
  for (const [state, pending] of pendingXOAuthStates)
    if (pending.createdAt < oldestAllowed) pendingXOAuthStates.delete(state);
}

function redirectToXAuthResult(reply: FastifyReply, result: string) {
  let callbackOrigin: string | null = null;
  try {
    if (process.env.X_OAUTH_REDIRECT_URI)
      callbackOrigin = new URL(process.env.X_OAUTH_REDIRECT_URI).origin;
  } catch {
    callbackOrigin = null;
  }
  const baseUrl = (
    callbackOrigin ??
    process.env.APP_BASE_URL ??
    process.env.WEB_ORIGINS?.split(',')[0] ??
    'http://localhost:3000'
  ).replace(/\/$/, '');
  const redirect = new URL('/settings', baseUrl);
  redirect.searchParams.set('x_auth', result);
  return reply.redirect(redirect.toString(), 302);
}

async function createEmailVerificationDelivery(
  transaction: Prisma.TransactionClient,
  userId: string,
  workspaceId: string,
  email: string,
) {
  await supersedeEmailVerificationChallenges(transaction, userId, workspaceId);
  const now = new Date();
  const challengeId = randomUUID();
  const code = randomInt(0, 100_000_000).toString().padStart(8, '0');
  const challenge = await transaction.emailVerificationChallenge.create({
    data: {
      id: challengeId,
      userId,
      workspaceId,
      email,
      tokenHash: hashEmailVerificationCode(challengeId, code),
      expiresAt: new Date(now.getTime() + EMAIL_CODE_TTL_MS),
    },
  });
  await enqueueDelivery(transaction, {
    userId,
    workspaceId,
    channel: 'email',
    sourceType: 'email_verification',
    sourceId: challenge.id,
    eventKey: `email-verification:${challenge.id}`,
    payload: {
      template: 'email_verification',
      verificationCode: code,
      expiresAt: challenge.expiresAt.toISOString(),
    },
  });
  return challenge;
}

async function supersedeEmailVerificationChallenges(
  transaction: Prisma.TransactionClient,
  userId: string,
  workspaceId: string,
) {
  const previousChallenges = await transaction.emailVerificationChallenge.findMany({
    where: { workspaceId, consumedAt: null },
    select: { id: true },
  });
  if (!previousChallenges.length) return;
  await transaction.deliveryOutbox.updateMany({
    where: {
      workspaceId,
      sourceType: 'email_verification',
      sourceId: { in: previousChallenges.map((challenge) => challenge.id) },
      status: { in: ['pending', 'processing', 'blocked'] },
    },
    data: {
      status: 'failed',
      lastErrorCode: 'VERIFICATION_CODE_REPLACED',
      leaseExpiresAt: null,
    },
  });
  await transaction.emailVerificationChallenge.deleteMany({
    where: { id: { in: previousChallenges.map((challenge) => challenge.id) } },
  });
}

function hashEmailVerificationCode(challengeId: string, code: string) {
  const pepper =
    process.env.API_ACCESS_TOKEN?.trim() ||
    process.env.WORKER_INGEST_TOKEN?.trim() ||
    'signal-desk-local-email-code';
  return createHmac('sha256', pepper).update(`${challengeId}:${code}`).digest('hex');
}

function unauthorized(reply: FastifyReply, request: FastifyRequest) {
  return reply.status(401).send({
    error: {
      code: 'UNAUTHENTICATED',
      message: 'Sign in to access this resource.',
      requestId: request.id,
    },
  });
}

function csrfFailure(reply: FastifyReply, request: FastifyRequest) {
  return reply.status(403).send({
    error: {
      code: 'CSRF_INVALID',
      message: 'A valid CSRF token is required.',
      requestId: request.id,
    },
  });
}

function isPrismaUniqueError(error: unknown): error is { code: 'P2002' } {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'P2002'
  );
}
