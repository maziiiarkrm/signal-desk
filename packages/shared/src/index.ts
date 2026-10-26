import { z } from 'zod';
export * from './pnl.js';

export * from './providers.js';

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
