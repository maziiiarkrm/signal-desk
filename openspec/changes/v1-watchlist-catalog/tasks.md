## 1. Discovery

- [x] 1.1 Verify Solana address validation and Robinhood Chain mainnet identifier/address rules against official network documentation.
- [x] 1.2 Document optional on-chain metadata coverage and configured RPC requirements; do not assume public RPC availability or completeness.
- [x] 1.3 Decide unresolved metadata and legacy conversion behavior: save coins by address when metadata is unresolved; require user-selected network and label for legacy wallet conversion.

## 2. Data and API

- [x] 2.1 Add user-owned person, watched-wallet assignment, and saved-coin persistence with uniqueness constraints.
- [x] 2.2 Add additive migration and explicit user-confirmed conversion for legacy wallet entries.
- [x] 2.3 Add chain-aware normalization and validation for Solana and Robinhood Chain addresses.
- [x] 2.4 Add authenticated CRUD/list operations for people, wallets/assignments, and coins; enforce owner checks on every operation.
- [x] 2.5 Add metadata resolution with source/freshness and alias kept separate from provider fields; unresolved metadata remains saveable.
- [x] 2.6 Add API tests for ownership isolation, duplicates, network-specific normalization, assignment rules, and legacy conversion behavior.

## 3. Web and verification

- [x] 3.1 Add watchlist UI to create/rename/delete private people, add named standalone wallets, and attach/detach wallets.
- [x] 3.2 Remove wallet label on person assignment and require a new label when returned to standalone state.
- [x] 3.3 Add saved-coin form (network + address) and show provider name/symbol, alias, and unresolved/error states distinctly.
- [x] 3.4 Preserve the distinction between private user groupings and evidence-backed trader identities in all copy and UI.
- [x] 3.5 Add frontend tests for chain selection, legacy confirmation, and unresolved metadata display.
- [x] 3.6 Run lint, typecheck, API/frontend/unit tests, and build checks.
- [x] 3.7 Apply the catalog migration and run PostgreSQL integration tests when a database is available.

## Checkpoint — catalog implementation and database verification complete

Application work and database verification are complete. The migration and PostgreSQL integration tests were run against an isolated, temporary PostgreSQL instance because port 5432 was already in use by another project.

### Verification completed

- `prisma format`, `prisma generate`, and `prisma validate` passed.
- `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` passed after resolving the reported pre-existing FOMO response-shape and lint issues.
- Test totals: shared 22 passed; API 64 passed / 5 skipped; worker 15 passed; web 3 passed.
- The 5 skipped API tests include the new PostgreSQL catalog ownership/transaction test and other database/provider integration tests.
- `pnpm db:deploy` applied all six migrations, including `20261030190000_watchlist_catalog` and `20261030193000_scheduled_chain_monitoring`.
- `RUN_DB_INTEGRATION=true pnpm test:db`: 8 test files passed, 1 provider integration file skipped; 73 tests passed and 2 skipped. Fixed a misspelled fixture variable in the catalog integration test uncovered by this run.
