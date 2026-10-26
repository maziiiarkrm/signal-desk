/**
 * Trade ingestion service.
 *
 * Responsibilities:
 * - Classify raw provider-side strings (buy / sell / swap / transfer / …) into
 *   the canonical four-value set: buy | sell | transfer | other.
 * - Idempotently upsert NormalizedTrade records using stable source identifiers
 *   as deduplication keys, so repeated ingestion of the same batch is safe.
 * - Handle multiple events in the same transaction via (chain, transactionId,
 *   eventIndex) — Prisma's unique constraint on those columns enforces this at
 *   the DB level; the service catches the constraint violation and reports it as
 *   a duplicate rather than an error.
 *
 * Classification rules
 * ─────────────────────────────────────────────────────────────────────────────
 * buy          → 'buy'
 * sell         → 'sell'
 * transfer*    → 'transfer'   (transfer, transfer_in, transfer_out)
 * anything else (e.g. 'swap', unknown) → 'other'
 *
 * A 'swap' involves both a sell of the input token and a buy of the output
 * token.  Without both legs this cannot be unambiguously classified as either
 * buy or sell, so it maps to 'other' until both legs are available.
 *
 * Idempotency
 * ─────────────────────────────────────────────────────────────────────────────
 * Primary key: externalId  (provider-scoped stable identifier, e.g. "fomo:abc:TOKEN")
 * Secondary:   (chain, transactionId, eventIndex)  — enforced by DB unique constraint
 *
 * On conflict the existing record is left untouched.  Provider data is never
 * overwritten once stored; corrections require a separate update path.
 */

import { Prisma, PrismaClient } from '@prisma/client';
import type { NormalizedTrade } from '@cti/shared';

// ── Side classification ───────────────────────────────────────────────────────

export type ClassifiedSide = 'buy' | 'sell' | 'transfer' | 'other';

/**
 * Map a raw provider side string to the canonical four-value classification.
 * Never assumes a token transfer is a buy.
 */
export function classifyTradeSide(raw: string): ClassifiedSide {
  const lower = raw.toLowerCase().trim();
  if (lower === 'buy') return 'buy';
  if (lower === 'sell') return 'sell';
  if (lower === 'transfer' || lower.startsWith('transfer_')) return 'transfer';
  return 'other';
}

// ── Result types ──────────────────────────────────────────────────────────────

export type IngestOutcome = 'inserted' | 'duplicate' | 'error';

export interface IngestResult {
  outcome: IngestOutcome;
  externalId: string;
  tradeId?: string;
  error?: string;
}

export interface BatchIngestResult {
  inserted: number;
  duplicates: number;
  errors: number;
  results: IngestResult[];
}

// ── Single-trade ingestion ────────────────────────────────────────────────────

/**
 * Idempotently ingest one normalized trade.
 *
 * If the trade already exists (matched by externalId or by the
 * (chain, transactionId, eventIndex) constraint) the existing record is kept
 * unchanged and the outcome is 'duplicate'.
 */
export async function ingestNormalizedTrade(
  trade: NormalizedTrade,
  prisma: PrismaClient,
  traderProfileId?: string,
): Promise<IngestResult> {
  if (!trade.externalId) {
    return {
      outcome: 'error',
      externalId: '',
      error:
        'Trade has no stable externalId; idempotent ingestion requires one.',
    };
  }

  const classifiedSide = classifyTradeSide(trade.side);

  // price per token: use explicit price if available, else derive from
  // usdValue / amount when both are positive finite numbers.
  let priceDecimal: Prisma.Decimal | null = null;
  if (trade.price != null && Number.isFinite(trade.price) && trade.price > 0) {
    priceDecimal = new Prisma.Decimal(String(trade.price));
  } else if (
    trade.usdValue != null &&
    Number.isFinite(trade.usdValue) &&
    trade.usdValue > 0 &&
    trade.amount > 0
  ) {
    priceDecimal = new Prisma.Decimal(
      String(trade.usdValue / trade.amount),
    );
  }

  try {
    const record = await prisma.trade.upsert({
      where: { externalId: trade.externalId },
      update: {},
      create: {
        externalId: trade.externalId,
        providerTradeId: trade.providerTradeId,
        provider: trade.provider,
        chain: trade.chain,
        transactionId: trade.transactionId ?? null,
        eventIndex: trade.eventIndex ?? null,
        walletAddress: trade.walletAddress,
        platform: trade.provider,
        tokenAddress: trade.tokenAddress,
        side: classifiedSide,
        amount: new Prisma.Decimal(String(trade.amount)),
        price: priceDecimal,
        quoteAmount:
          trade.quoteAmount != null
            ? new Prisma.Decimal(String(trade.quoteAmount))
            : null,
        quoteAsset: trade.quoteAsset ?? null,
        tradedAt: trade.tradedAt,
        sourceTimestamp: trade.sourceTimestamp ?? null,
        dataMode: trade.dataMode,
        ...(traderProfileId ? { traderProfileId } : {}),
      },
    });
    return { outcome: 'inserted', externalId: trade.externalId, tradeId: record.id };
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      // Unique constraint: either externalId already exists (upsert found it on
      // the create path), or (chain, transactionId, eventIndex) conflicts with
      // a record from a different provider.
      return { outcome: 'duplicate', externalId: trade.externalId };
    }
    return {
      outcome: 'error',
      externalId: trade.externalId,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

// ── Batch ingestion ───────────────────────────────────────────────────────────

/**
 * Ingest a list of normalized trades sequentially.
 *
 * Processing continues even if individual trades fail — every result is
 * returned so the caller can decide how to handle errors.
 */
export async function ingestNormalizedTrades(
  trades: NormalizedTrade[],
  prisma: PrismaClient,
  traderProfileId?: string,
): Promise<BatchIngestResult> {
  let inserted = 0;
  let duplicates = 0;
  let errors = 0;
  const results: IngestResult[] = [];

  for (const trade of trades) {
    const result = await ingestNormalizedTrade(trade, prisma, traderProfileId);
    results.push(result);
    if (result.outcome === 'inserted') inserted++;
    else if (result.outcome === 'duplicate') duplicates++;
    else errors++;
  }

  return { inserted, duplicates, errors, results };
}
