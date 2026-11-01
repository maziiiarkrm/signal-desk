import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from './route.js';

const previousApiInternalUrl = process.env.API_INTERNAL_URL;

afterEach(() => {
  vi.unstubAllGlobals();
  if (previousApiInternalUrl === undefined) delete process.env.API_INTERNAL_URL;
  else process.env.API_INTERNAL_URL = previousApiInternalUrl;
});

describe('web-to-API proxy', () => {
  it('uses IPv4 loopback by default for local API requests', async () => {
    delete process.env.API_INTERNAL_URL;
    const fetchMock = vi.fn<typeof fetch>(async () =>
      Response.json({ providers: {} }, { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const request = new NextRequest(
      'http://localhost:3000/backend/api/v1/status',
    );

    const response = await GET(request, {
      params: Promise.resolve({ path: ['api', 'v1', 'status'] }),
    });

    expect(response.status).toBe(200);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      'http://127.0.0.1:4000/api/v1/status',
    );
  });

  it('normalizes an explicit localhost override to IPv4 on the dev machine', async () => {
    process.env.API_INTERNAL_URL = 'http://localhost:4000';
    const fetchMock = vi.fn<typeof fetch>(async () =>
      Response.json({ providers: {} }, { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const request = new NextRequest(
      'http://localhost:3000/backend/api/v1/status',
    );

    const response = await GET(request, {
      params: Promise.resolve({ path: ['api', 'v1', 'status'] }),
    });

    expect(response.status).toBe(200);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      'http://127.0.0.1:4000/api/v1/status',
    );
  });

  it('returns a structured JSON error when the API cannot be reached', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('connect ECONNREFUSED');
      }),
    );
    const request = new NextRequest(
      'http://localhost:3000/backend/api/v1/wallets/example',
    );

    const response = await GET(request, {
      params: Promise.resolve({ path: ['api', 'v1', 'wallets', 'example'] }),
    });

    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({
      error: { code: 'API_UNAVAILABLE' },
    });
  });
});
