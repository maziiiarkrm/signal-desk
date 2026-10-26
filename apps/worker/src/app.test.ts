import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createWorkerApp } from './app.js';

describe('worker health', () => {
  let app: FastifyInstance | undefined;
  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it('reports that the worker is alive and provider jobs are idle', async () => {
    app = createWorkerApp();
    const response = await app.inject({ method: 'GET', url: '/health' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      status: 'ok',
      service: 'worker',
      stream: 'idle',
      sync: 'idle',
    });
  });
});
