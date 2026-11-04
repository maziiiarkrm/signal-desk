// Preserve the IPFS content address while using a gateway that serves browser
// image requests reliably. This also fixes older saved gateway URLs at render time.
export function normalizeImageUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value || value.length > 2048) return null;
  try {
    let url = new URL(value);
    if (url.username || url.password) return null;
    if (url.protocol === 'ipfs:') {
      const path = value.slice('ipfs://'.length).replace(/^ipfs\//, '');
      if (!/^(Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]+)(\/|\?|#|$)/.test(path)) return null;
      url = new URL(`https://gateway.pinata.cloud/ipfs/${path}`);
    }
    if (!['https:', 'http:'].includes(url.protocol)) return null;
    if (['ipfs.io', 'cf-ipfs.com'].includes(url.hostname) && url.pathname.startsWith('/ipfs/')) {
      url.protocol = 'https:';
      url.hostname = 'gateway.pinata.cloud';
      url.port = '';
    }
    return url.href.length <= 2048 ? url.href : null;
  } catch { return null; }
}
