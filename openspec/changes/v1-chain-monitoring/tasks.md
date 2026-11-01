## 1. Provider verification

- [x] 1.1 Verify Helius Solana holdings and parsed-swap APIs, cursors, latency, published limits/cost, and server-key requirements.
- [x] 1.2 Verify Robinhood Chain production RPC and Bitquery Trading coverage, data window, published plan limits/pricing, and commercial-use restrictions.
- [x] 1.3 Record provider gaps, absent credentials, and explicit unconfigured/partial/stale/degraded states; require live verification before claiming coverage.

## 2. Data and ingestion

- [x] 2.1 Define normalized chain observation contracts for holdings snapshots and buy/sell events.
- [x] 2.2 Add idempotent persistence/provenance and resumable per-network sync progress.
- [x] 2.3 Add authenticated internal ingestion/status APIs; retain the worker's no-direct-database-write boundary.
- [x] 2.4 Add provider adapters only for verified capabilities; normalize network-specific addresses and token references.

## 3. Scheduler and status

- [x] 3.1 Add five-minute scheduled polling for relevant active wallet/coin pairs, with bounded concurrency and no overlapping pair runs.
- [x] 3.2 Add cursor/resume, retry/backoff, rate-limit handling, deduplication, and graceful shutdown behavior.
- [x] 3.3 Schedule same-network wallet/coin observations separately and preserve wallet/person assignments for downstream single-person aggregation.
- [x] 3.4 Expose last observation, freshness, provider/network capability status, and partial coverage to API/UI.
- [x] 3.5 Add worker/provider and API integration tests for duplicates, retries, partial data, provider failure, cursor resume, and cross-chain filtering.
- [ ] 3.6 Verify Solana end-to-end, then Robinhood Chain end-to-end, with valid provider credentials and approved account terms before V1 completion.
- [x] 3.7 Apply the chain-monitoring migration and run PostgreSQL integration tests when a database is available.

## Checkpoint — implementation complete; live provider verification pending

The deterministic provider, scheduler, and status tests in 3.5 pass. Task 3.7 is complete: `pnpm db:deploy` applied the chain-monitoring migration to an isolated PostgreSQL instance. Downstream fixture-based integration now exercises Solana and Robinhood observations through persistence, combo transitions, holder alerts, and outbox creation. This is not live provider verification: task 3.6 remains open until valid Helius and Bitquery/RPC credentials are configured and the operator confirms the applicable account terms are approved. The UI must continue to show unconfigured/degraded provider status until then.
