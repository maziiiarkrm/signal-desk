import { z } from 'zod';

const monitoringNetworkSchema = z.enum(['solana', 'robinhood']);

const decimalStringSchema = z.string().regex(/^\d+(?:\.\d+)?$/);

export const chainCapabilityStatusSchema = z.enum([
  'supported',
  'partial',
  'unavailable',
  'unconfigured',
  'provider_error',
]);

export const chainTradeObservationSchema = z.object({
  externalId: z.string().trim().min(1).max(255),
  providerTradeId: z.string().trim().min(1).max(191),
  transactionId: z.string().trim().min(1).max(191),
  eventIndex: z.number().int().nonnegative().nullable().optional(),
  tokenAddress: z.string().trim().min(1).max(128),
  tokenSymbol: z.string().trim().max(64).nullable().optional(),
  side: z.enum(['buy', 'sell']),
  amount: decimalStringSchema,
  usdValue: decimalStringSchema.nullable().optional(),
  quoteAmount: decimalStringSchema.nullable().optional(),
  quoteAsset: z.string().trim().max(128).nullable().optional(),
  tradedAt: z.string().datetime(),
  sourceTimestamp: z.string().datetime().nullable().optional(),
});

export const chainHoldingObservationSchema = z.object({
  tokenAddress: z.string().trim().min(1).max(128),
  tokenSymbol: z.string().trim().max(64).nullable().optional(),
  quantity: decimalStringSchema,
  sourceTimestamp: z.string().datetime().nullable().optional(),
});

export const chainObservationIngestSchema = z.object({
  provider: z.enum(['helius', 'bitquery']),
  network: monitoringNetworkSchema,
  walletAddress: z.string().trim().min(1).max(128),
  observedAt: z.string().datetime(),
  cycleId: z.string().uuid().optional(),
  cursor: z.string().max(2048).nullable().optional(),
  capabilities: z.object({
    holdings: chainCapabilityStatusSchema,
    trades: chainCapabilityStatusSchema,
  }),
  errorCode: z
    .string()
    .regex(/^[A-Z0-9_]{1,64}$/)
    .nullable()
    .optional(),
  holdings: z.array(chainHoldingObservationSchema).max(1000).default([]),
  trades: z.array(chainTradeObservationSchema).max(1000).default([]),
});

export type ChainCapabilityStatus = z.infer<typeof chainCapabilityStatusSchema>;
export type ChainTradeObservation = z.infer<typeof chainTradeObservationSchema>;
export type ChainHoldingObservation = z.infer<
  typeof chainHoldingObservationSchema
>;
export type ChainObservationIngest = z.infer<
  typeof chainObservationIngestSchema
>;
export type ChainMonitoringNetwork = z.infer<typeof monitoringNetworkSchema>;
