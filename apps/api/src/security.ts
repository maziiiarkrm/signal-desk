import { timingSafeEqual } from 'node:crypto';

export function hasValidWorkerToken(candidate: string | string[] | undefined) {
  const configured = process.env.WORKER_INGEST_TOKEN;
  if (!configured || typeof candidate !== 'string') return false;
  const expected = Buffer.from(configured);
  const actual = Buffer.from(candidate);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function hasValidBearer(
  candidate: string | string[] | undefined,
  configured: string,
) {
  if (typeof candidate !== 'string' || !candidate.startsWith('Bearer '))
    return false;
  const expected = Buffer.from(configured);
  const actual = Buffer.from(candidate.slice(7));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
