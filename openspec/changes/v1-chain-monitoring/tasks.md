## 1. Provider verification

- [ ] 1.1 Verify Solana provider coverage for wallet holdings and buy/sell history, including cursoring, latency, limits, cost, and terms.
- [ ] 1.2 Verify Robinhood Chain production RPC/indexer availability and the same data capabilities before enabling it.
- [ ] 1.3 Record capability gaps and define explicit partial/unavailable status behavior.

## 2. Data and ingestion

- [ ] 2.1 Define normalized chain observation contracts for holdings snapshots and buy/sell events.
- [ ] 2.2 Add idempotent persistence/provenance and resumable per-network sync progress.
- [ ] 2.3 Add authenticated internal ingestion/status APIs; retain the worker's no-direct-database-write boundary.
- [ ] 2.4 Add provider adapters only for verified capabilities; normalize network-specific addresses and token references.

## 3. Scheduler and status

- [ ] 3.1 Add five-minute scheduled polling for relevant active wallet/coin pairs, with bounded concurrency and no overlapping pair runs.
- [ ] 3.2 Add cursor/resume, retry/backoff, rate-limit handling, deduplication, and graceful shutdown behavior.
- [ ] 3.3 Match people via same-network wallets only; aggregate a person's multiple matching wallets to one holder match.
- [ ] 3.4 Expose last observation, freshness, provider/network status, and partial coverage to API/UI.
- [ ] 3.5 Add worker and API tests for duplicates, retries, partial data, provider failure, restart/resume, and cross-chain filtering.
- [ ] 3.6 Verify Solana end-to-end, then Robinhood Chain end-to-end, before V1 completion.
