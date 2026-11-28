# Implementation status

## Trader overlap alerts (2026-11-28)

- Added workspace-owned rules that compare saved Traders by shared token and
  chain with any/all/K-of-N thresholds and buy/transfer/any source filters.
- Added direct Solana and Robinhood Chain JSON-RPC scanners, incremental
  wallet cursors, idempotent activity storage, FIFO acquisition lots, and
  per-token match/loss/re-match events through the existing delivery outbox.
- Existing positions are included in initial evaluation. Unknown acquisition
  provenance counts for every filter and is labeled. Native SOL/ETH are
  excluded; supported assets are SPL, Token-2022, and ERC-20.
- Monitoring does not use Helius or Bitquery. Historical completeness depends
  on the configured RPC endpoint's retention/archive capabilities; Robinhood
  ERC-20 discovery uses transfer logs rather than a provider-specific token
  enumeration API. Metadata is best-effort and falls back to address/icon.
- A Trader-alert view was added to Alerts with scan status, event history,
  channel settings, and enable/disable/delete controls.

### Verification for Trader overlap alerts

- Package manager `pnpm` was not installed in this environment. Its workspace
  scripts were run through the installed local Vitest, ESLint, TypeScript,
  Next.js, and Prisma executables instead.
- Workspace tests — passed: shared 33; API 166 (12 skipped); worker 73; web 94.
- Workspace lint — passed for shared, API, worker, and web.
- API and worker TypeScript builds, Next.js production build, and all four
  workspace typechecks — passed. Next.js emitted existing workspace-root,
  Tailwind-content, and ESLint-plugin warnings.
- `node apps/api/prisma/with-env.mjs migrate deploy` — passed; no pending
  migrations. `node apps/api/prisma/with-env.mjs test-db` — passed: 176 passed,
  2 opt-in provider integration tests skipped.
- Live RPC checks were not run: neither `SOLANA_RPC_URL` nor
  `ROBINHOOD_RPC_URL` is explicitly configured. RPC scanner fixtures use
  injected fetchers and make no live calls. No credentials were printed.
- Final review fix: permanent Solana transaction/block-history JSON-RPC errors
  now mark provenance unverified and continue; transient history errors still
  retry without accepting the scan cursor. Added error-code fixtures for both
  paths. The UI's initial event list can still show token addresses when
  metadata is available only through the separately enriched event endpoint.

## Completed in this change

- Added a forward PostgreSQL migration and Prisma models for UUID users/sessions, multi-platform trader profiles, identity evidence, normalized multi-chain wallets, trades, position/price snapshots, private watchlists/alerts/preferences, provider sync runs, and deduplicated ingestion events. Legacy profile, wallet, trade, snapshot, and watchlist rows are migrated into the new relations where possible.
- Added Argon2id registration/login, random opaque database-backed sessions with hashed session identifiers, HttpOnly/SameSite cookies, CSRF checks for mutations, login rate limits, and owner-scoped watchlist/alert/preference operations.
- Added versioned health/provider status, filtered and cursor-paginated trader/trade/watchlist/alert endpoints, trader history/position/performance endpoints, and chain-normalized wallet lookup. X identity evidence points to both the X profile and each associated trader profile, preserving its source.
- Restricted CORS to `WEB_ORIGINS`, redacted credentials/cookies/CSRF/password fields from API logs, sanitized provider ingestion payloads, and mapped provider failures to generic client errors.
- Added a clearly labeled `isDemo` seed profile, auth UI in Settings, CSRF-aware watchlist mutations through the same-origin BFF, and database integration coverage for migrations, auth, rate limiting, ownership, pagination, normalization, and deduplication.
- Bounded the API's in-memory per-IP limiter so requests from many distinct IPs cannot grow its tracking map without limit.
- Fixed workspace setup issues found during verification: declared worker/web dotenv and worker Zod dependencies, loaded the documented root `.env` in services and Prisma scripts, generated Prisma Client, corrected a profile query and Pino redaction path, and resolved strict UI typing errors.

## Commands run

- `docker compose up -d postgres` — user reports it passed in their terminal and started the Postgres container with a persistent volume.
- `pnpm install` — user reports it passed; `pnpm install --offline --store-dir /Users/I767672/Library/pnpm/store/v3` also passed in this session and updated the workspace links.
- `pnpm install --offline --frozen-lockfile --store-dir /Users/I767672/Library/pnpm/store/v3` — passed; the lockfile matches the workspace manifests.
- `pnpm format` — passed.
- `pnpm lint` — passed.
- `pnpm typecheck` — passed.
- `pnpm build` — passed.
- `pnpm test` — passed: 10 tests passed, 2 database integration tests skipped; the web workspace has no test files.
- `pnpm db:deploy` — root `.env` is now loaded by the API Prisma wrapper, but deploy failed with Prisma `P1001` because this session cannot reach `localhost:5432`.
- `pnpm test:db` — failed with the same database connectivity error; database integration assertions did not complete.
- `prisma generate` — passed using the installed local Prisma engine binaries.
- Docker socket inspection — blocked in this session with `connect: operation not permitted`, even though the user's terminal successfully started the container.

## Remaining verification

- From a terminal that can access the running Docker container, run `pnpm db:deploy`, then `pnpm test:db` and `pnpm db:seed`. The migration and DB-backed assertions remain unverified until these pass.
- Verify live provider account behavior and any provider-specific event mappings with configured credentials. No provider keys or PostgreSQL service were available during this change.

## Provider integrations completed in this pass (2026-10-23)

- Added shared provider contracts under `packages/shared`, with explicit `supported`, `unsupported`, and `plan-gated` capabilities. API adapters now normalize documented FOMO/Bitquery responses before API output; PumpPortal remains explicitly stream-only.
- FOMO REST calls use the documented API base and Bearer auth; profile search/lookup, wallet resolution/history, current balances, paginated profile swap history, leaderboard, alerts, capture timestamps, cursors, credit-safe request IDs, 429 `Retry-After`, bounded retries, timeouts, and safe provider errors are covered by adapters. Wallet-only history uses the documented wallet history endpoint. The worker uses FOMO's documented trader subscription frame; one configured or first-watchlisted trader is selected per connection.
- Pump.fun trades use Bitquery as the documented third-party indexed data provider; wallet/token results are normalized and event-deduplicated with transaction context. This adapter currently queries latest-N results only. It does not implement Bitquery archive datasets or cursor pagination, and does not claim profile or current-position support.
- PumpPortal uses its documented WebSocket and subscription methods on a single socket. Saved wallet subscriptions refresh on that socket. Its event payload decoder remains marked unverified because the official real-time docs list subscription methods but do not specify a stable event schema.
- Added a forward Prisma migration for trade/position provenance, realtime alert/ingestion provenance, idempotent position snapshots, and provider sync cursor/last-success state. The worker invokes an authenticated internal sync operation that imports profiles, wallets, current holdings, and up to five cursor pages of FOMO swaps per profile per run. Missing provider fields do not erase existing profile data; empty holdings do not delete prior snapshots.
- Updated README provider capability/account/cost/stream notes and added an opt-in FOMO/Bitquery integration-test command. No real credentials are checked into the repository.

### Verification in this pass

- `pnpm install --offline --store-dir /Users/I767672/Library/pnpm/store/v3` — passed after adding the shared package to the worker; the lockfile includes the workspace link.
- `pnpm --filter @cti/api exec prisma format --schema prisma/schema.prisma` — passed.
- `DATABASE_URL='postgresql://cti:cti_local_dev@localhost:5432/crypto_trader_intelligence?schema=public' pnpm --filter @cti/api exec prisma validate --schema prisma/schema.prisma` — passed.
- `PRISMA_QUERY_ENGINE_LIBRARY=… PRISMA_SCHEMA_ENGINE_BINARY=… pnpm --filter @cti/api exec prisma generate --schema prisma/schema.prisma` — passed with the installed local Prisma engine binaries.
- `pnpm typecheck` — passed.
- `pnpm lint` — passed.
- `pnpm test` — passed: 49 tests passed; 4 skipped (2 database tests require PostgreSQL and 2 opt-in live provider tests require credentials). The web workspace contains no tests.
- `pnpm build` — passed. Next.js printed its existing ESLint plugin configuration warning.
- `pnpm db:deploy` — attempted and failed with Prisma `P1001`, cannot reach `localhost:5432` in this execution environment.
- `pnpm test:db` — attempted and failed because the database at `localhost:5432` is unreachable; migration assertions and database uniqueness/ownership checks therefore remain unverified here.

### Remaining provider limits

- A live FOMO/Bitquery account call was not made because credentials are not configured. Run `pnpm test:providers:integration` after setting the environment values in root `.env` to opt in; calls may consume provider credits.
- PumpPortal event field mapping is still unverified and is labeled as such in code and README. The adapter should only be promoted to verified after checking live messages against a funded provider connection.
- Run `pnpm db:deploy`, `pnpm test:db`, and `pnpm db:seed` from a terminal that can reach the user's Docker PostgreSQL instance. The current environment reports `P1001` despite the user having started Docker from their terminal.
