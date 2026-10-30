## Why

Saved wallets and coins become useful to combo rules only when the system can observe current holdings and new buys/sells with reliable timestamps and coverage status. Existing worker synchronization is FOMO-oriented and cannot be assumed to cover all Solana or Robinhood Chain wallets.

## What Changes

- Add a chain-provider adapter capability for wallet holdings and token buy/sell observations.
- Poll relevant watched wallets/coins on a five-minute schedule, with Solana delivered and verified first and Robinhood Chain completed before V1 is declared complete.
- Normalize and persist observations idempotently; expose per-network/provider health, freshness, and coverage.
- Match a person's holdings through only the person's wallets on the coin's network.

## Capabilities

### New Capabilities

- `scheduled-chain-monitoring`: periodic holdings and buy/sell observation for saved holder/coin pairs.

### Modified Capabilities

None. There are no existing OpenSpec capability specs in this repository yet.

## Impact

- Worker: scheduled work, resumable cursors, rate-limit handling, retry/backoff, and graceful shutdown.
- API/provider layer: network-specific adapters, normalized observations, internal ingestion endpoints, and status surfaces.
- Database: observation provenance, deduplication, last-success/freshness state.
- No combo threshold evaluation or email/Telegram delivery in this phase.
