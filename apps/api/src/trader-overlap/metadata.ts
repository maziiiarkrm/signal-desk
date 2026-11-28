import { normalizeImageUrl, overlapNoticeSchema } from '@cti/shared';
import { TokenMetadataResolver } from '../providers/token-metadata.js';
import { json } from './repository.js';

const resolver = new TokenMetadataResolver(fetch, { directRpcOnly: true });
let catalog: { expires: number; assets: Array<Record<string, unknown>> } | undefined;
let catalogRequest: Promise<Array<Record<string, unknown>>> | undefined;
async function robinhoodAssets() {
  if (catalog && catalog.expires > Date.now()) return catalog.assets;
  if (catalogRequest) return catalogRequest;
  catalogRequest = (async () => {
    let assets: Array<Record<string, unknown>> = [];
    try {
      const response = await fetch('https://api.robinhood.com/rhj/assets', { signal: AbortSignal.timeout(8000) });
      const body = response.ok ? await response.json() : null;
      if (Array.isArray(body?.assets)) assets = body.assets;
    } catch { /* Optional enrichment only. */ }
    catalog = { expires: Date.now() + 300_000, assets };
    return assets;
  })().finally(() => { catalogRequest = undefined; });
  return catalogRequest;
}

/** Called after commit, before delivery; metadata failure never cancels an event. */
export async function enrichOverlapNotice(payload: unknown, metadata = resolver) {
  const parsed = overlapNoticeSchema.safeParse(payload);
  if (!parsed.success) return json(payload);
  const notice = parsed.data;
  try {
    const coin = await metadata.resolve(notice.network, notice.coinAddress);
    notice.coinName = coin.name || coin.symbol || notice.coinName || null;
    notice.coinImageUrl = normalizeImageUrl(coin.imageUrl) || notice.coinImageUrl || null;
    if (notice.network === 'robinhood') {
      const asset = (await robinhoodAssets()).find(a => Array.isArray(a.deployments) && a.deployments.some((d: { chainId?: number; contractAddress?: string }) => Number(d.chainId) === 4663 && d.contractAddress?.toLowerCase() === notice.coinAddress.toLowerCase()));
      if (asset) {
        notice.coinName ||= typeof asset.tokenSymbol === 'string' ? asset.tokenSymbol : null;
        notice.coinImageUrl ||= normalizeImageUrl(typeof asset.imageUrl === 'string' ? asset.imageUrl : typeof asset.logoUrl === 'string' ? asset.logoUrl : null);
      }
    }
  } catch { notice.coinName ??= null; notice.coinImageUrl ??= null; }
  return json(notice);
}
