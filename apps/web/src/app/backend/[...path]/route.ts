import type { NextRequest } from 'next/server';

type RouteContext = { params: Promise<{ path: string[] }> };

async function proxy(request: NextRequest, context: RouteContext) {
  const { path } = await context.params;
  const apiBase = new URL(
    process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000',
  );
  if (apiBase.hostname === 'localhost') apiBase.hostname = '127.0.0.1';
  const base = apiBase.toString().replace(/\/$/, '');
  const target = `${base}/${path.map(encodeURIComponent).join('/')}${request.nextUrl.search}`;
  const headers = new Headers();
  const contentType = request.headers.get('content-type');
  if (contentType) headers.set('content-type', contentType);
  headers.set('accept', 'application/json');
  const cookie = request.headers.get('cookie');
  if (cookie) headers.set('cookie', cookie);
  const csrfToken = request.headers.get('x-csrf-token');
  if (csrfToken) headers.set('x-csrf-token', csrfToken);
  const origin = request.headers.get('origin');
  if (origin) headers.set('origin', origin);
  const accessToken = process.env.API_ACCESS_TOKEN;
  if (accessToken) headers.set('authorization', `Bearer ${accessToken}`);
  let body: ArrayBuffer | undefined;
  if (!['GET', 'HEAD'].includes(request.method) && request.body !== null) {
    const requestBody = await request.arrayBuffer();
    if (requestBody.byteLength > 0) body = requestBody;
  }
  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method: request.method,
      headers,
      body,
      cache: 'no-store',
      redirect: 'manual',
    });
  } catch {
    return Response.json(
      {
        error: {
          code: 'API_UNAVAILABLE',
          message:
            'The API service is unavailable. Check API_INTERNAL_URL and that the API is running.',
        },
      },
      { status: 502, headers: { 'cache-control': 'no-store' } },
    );
  }
  const responseHeaders = new Headers();
  const upstreamType = upstream.headers.get('content-type');
  if (upstreamType) responseHeaders.set('content-type', upstreamType);
  const setCookie = upstream.headers.get('set-cookie');
  if (setCookie) responseHeaders.set('set-cookie', setCookie);
  const location = upstream.headers.get('location');
  if (location) responseHeaders.set('location', location);
  responseHeaders.set('cache-control', 'no-store');
  return new Response(
    upstream.status === 204 ? null : await upstream.arrayBuffer(),
    {
      status: upstream.status,
      headers: responseHeaders,
    },
  );
}

export const GET = proxy;
export const POST = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
