import { z } from 'zod';
export * from './trader-overlap.js';
export * from './pnl.js';

export * from './providers.js';
export * from './image-urls.js';

export * from './chain-monitoring.js';

export * from './chain-monitoring.js';

export const traderQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  platform: z.enum(['fomo', 'pumpfun']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const walletAddressSchema = z
  .string()
  .trim()
  .refine(
    (address) =>
      /^0x[a-fA-F0-9]{40}$/.test(address) ||
      /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address),
    'Enter a valid Solana or EVM wallet address.',
  );

export const walletChainSchema = z.enum(['solana', 'evm']);

export const watchlistNetworkSchema = z.enum(['solana', 'robinhood']);
export type WatchlistNetwork = z.infer<typeof watchlistNetworkSchema>;

const BASE58_ALPHABET =
  '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function isSolanaPublicKey(value: string): boolean {
  if (value.length < 32 || value.length > 44) return false;
  let decoded = 0n;
  for (const char of value) {
    const digit = BASE58_ALPHABET.indexOf(char);
    if (digit < 0) return false;
    decoded = decoded * 58n + BigInt(digit);
  }
  let decodedBytes = 0;
  while (decoded > 0n) {
    decodedBytes += 1;
    decoded >>= 8n;
  }
  const leadingZeroBytes = value.match(/^1+/)?.[0].length ?? 0;
  return decodedBytes + leadingZeroBytes === 32;
}

export function normalizeWatchlistAddress(
  network: WatchlistNetwork,
  address: string,
): string {
  const value = address.trim();
  if (network === 'solana') {
    if (!isSolanaPublicKey(value))
      throw new z.ZodError([
        {
          code: z.ZodIssueCode.custom,
          path: ['address'],
          message: 'Enter a valid 32-byte Solana address.',
        },
      ]);
    return value;
  }
  if (!/^0x[a-fA-F0-9]{40}$/.test(value))
    throw new z.ZodError([
      {
        code: z.ZodIssueCode.custom,
        path: ['address'],
        message: 'Enter a valid Robinhood Chain address.',
      },
    ]);
  return value.toLowerCase();
}

export function normalizeWalletAddress(chain: string, address: string): string {
  const parsedChain = walletChainSchema.parse(chain.toLowerCase());
  const value = address.trim();
  if (parsedChain === 'solana') {
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value))
      throw new z.ZodError([
        {
          code: z.ZodIssueCode.custom,
          path: ['address'],
          message: 'Invalid Solana address.',
        },
      ]);
    return value;
  }
  if (!/^0x[a-fA-F0-9]{40}$/.test(value))
    throw new z.ZodError([
      {
        code: z.ZodIssueCode.custom,
        path: ['address'],
        message: 'Invalid EVM address.',
      },
    ]);
  return value.toLowerCase();
}

export type TraderQuery = z.infer<typeof traderQuerySchema>;
export type ProviderStatus = 'unconfigured' | 'configured' | 'degraded';

export interface ApiError {
  error: { code: string; message: string; requestId?: string };
}

export function providerStatus(configured: boolean): ProviderStatus {
  return configured ? 'configured' : 'unconfigured';
}
