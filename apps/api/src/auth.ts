import argon2 from 'argon2';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { PrismaClient, User } from '@prisma/client';
import { z } from 'zod';

const SESSION_COOKIE = 'cti_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const credentialsSchema = z.object({
  email: z
    .string()
    .trim()
    .email()
    .max(320)
    .transform((email) => email.toLowerCase()),
  password: z.string().min(12).max(128),
});
const loginAttempts = new Map<string, { startedAt: number; count: number }>();

export function registerAuthRoutes(app: FastifyInstance, prisma: PrismaClient) {
  app.post('/api/v1/auth/register', async (request, reply) => {
    if (limitAuthAttempt(request, reply)) return;
    const { email, password } = credentialsSchema.parse(request.body);
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    let user: User;
    try {
      user = await prisma.user.create({
        data: {
          email,
          passwordHash,
          alertPreferences: { create: {} },
        },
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
    const user = await prisma.user.findUnique({ where: { email } });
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
  return session.user;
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
    include: { user: true },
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
    `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}${secure}`,
  );
}

function clearSessionCookie(reply: FastifyReply) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  reply.header(
    'set-cookie',
    `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`,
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

function publicUser(user: { id: string; email: string; createdAt: Date }) {
  return { id: user.id, email: user.email, createdAt: user.createdAt };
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
