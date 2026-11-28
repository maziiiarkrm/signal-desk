export function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
export function list(value: unknown): unknown[] { return Array.isArray(value) ? value : []; }

export class JsonRpcError extends Error {
  constructor(readonly code: number) {
    super(`RPC_JSON_ERROR_${code}`);
    this.name = 'JsonRpcError';
  }
}

export async function rpc(url: string, method: string, params: unknown[], fetcher: typeof fetch): Promise<unknown> {
  const response = await fetcher(url, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`RPC_HTTP_${response.status}`);
  const payload = record(await response.json());
  if (payload.error) {
    const error = record(payload.error);
    if (typeof error.code === 'number') throw new JsonRpcError(error.code);
    throw new Error('RPC_RESPONSE_ERROR');
  }
  if (!('result' in payload)) throw new Error('RPC_RESPONSE_ERROR');
  return payload.result;
}
