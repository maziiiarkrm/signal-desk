## 1. Rule and persistence

- [x] 1.1 Define user-owned combo, membership, threshold, evaluation-state, and transition/event persistence.
- [x] 1.2 Enforce non-empty holder and coin sets and validate ANY/ALL/K-of-N values against current set size.
- [x] 1.3 Prevent invalid or ambiguous selections, including duplicate holder coverage through a person and its attached wallet.
- [x] 1.4 Define stale/unavailable observation policy before implementing state transitions.

## 2. Evaluation

- [x] 2.1 Implement deterministic holder/coin matching using monitoring observations and network-aware person aggregation.
- [x] 2.2 Evaluate holder threshold per selected coin, then coin threshold across qualifying coins.
- [x] 2.3 Implement active/inactive transitions, including initial qualification, member buy/sell updates, deactivation notice, quiet inactive state, and reactivation.
- [x] 2.4 Make evaluation and transition writes idempotent under repeated events and worker retries.
- [x] 2.5 Add unit tests for ANY, ALL, K-of-N on both axes; cross-chain filtering; multi-wallet person count; buys, sells, stale data, and transitions.

## 3. API and web

- [x] 3.1 Add authenticated CRUD/list routes for combos and memberships with strict owner validation.
- [x] 3.2 Expose current match counts, thresholds, state, freshness, and transition history.
- [x] 3.3 Add UI for creating/editing combos with distinct HOLDERS and COINS selectors and independent thresholds.
- [x] 3.4 Add readable active/deactivated/indeterminate status and notification history.
- [x] 3.5 Add API/database/frontend tests for ownership, threshold validation, and transition behavior.

## Verification

- Applied `20261031120000_combo_watchlists` to an isolated PostgreSQL instance; Prisma schema diff is empty after migration.
- `RUN_DB_INTEGRATION=true pnpm test:db`: 80 passed, 2 provider tests skipped.
- `pnpm test`, `pnpm lint`, `pnpm typecheck`, and `pnpm build` passed.
