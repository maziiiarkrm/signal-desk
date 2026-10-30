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
- [ ] 3.6 Run migration, API, frontend, lint, typecheck, test, and build checks.

## Checkpoint — implementation paused at 3.6

Implementation is complete through task 3.5. Remaining work is verification and blocker triage; do not start the next OpenSpec phase until this checkpoint is reviewed.

### Verification completed

- `prisma format`, `prisma generate`, and `prisma validate` passed.
- `pnpm typecheck` passed for all workspaces.
- Targeted ESLint passed for the changed implementation and test files.
- Shared tests passed (22); watchlist UI tests passed (3); worker tests passed (15).
- Relevant API tests passed (13), including metadata RPC fixtures and API auth tests. The PostgreSQL catalog integration test was skipped because `RUN_DB_INTEGRATION=true` and an accessible database were not available.

### Verification blockers

- Full `pnpm test` is currently blocked by 13 failures in the existing `apps/api/src/providers/fomo.test.ts`; the catalog and metadata tests passed, and database/provider integration tests were skipped.
- `pnpm build` reaches Next.js but fails on existing ESLint configuration/code issues: missing `@next/next/no-img-element` rule references in `research-workspace.tsx` and `any` violations in `watchlist-graph.tsx`.
- The new migration has not been applied to PostgreSQL, and the new database ownership/transaction tests still need to run against PostgreSQL.
