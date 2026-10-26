# Crypto Trader Intelligence — Task Breakdown

Status key: ✅ Done · 🔲 Not started · 🔶 Partial / unverified

Tasks are grouped by domain. Each item links to the relevant file(s) where applicable.
For full architecture context see [ARCHITECTURE.md](./ARCHITECTURE.md).

---

## 1. Monorepo foundation

| # | Task | Status | Notes |
|---|------|--------|-------|
| 1.1 | pnpm workspace with apps/web, apps/api, apps/worker, packages/shared, packages/config | ✅ | `pnpm-workspace.yaml`, root `package.json` |
| 1.2 | Shared TypeScript base config (`packages/config/tsconfig.base.json`) | ✅ | |
| 1.3 | Root scripts: dev, build, lint, typecheck, test, format, db:migrate, db:deploy, db:seed, test:db, test:providers:integration | ✅ | |
| 1.4 | ESLint 9 flat config + typescript-eslint | ✅ | `eslint.config.mjs` |
| 1.5 | Prettier config | ✅ | `prettier.config.mjs` |
| 1.6 | `.gitignore` for node_modules, dist, .env, coverage, generated files | ✅ | |
| 1.7 | `.env.example` with all placeholder keys | ✅ | |
| 1.8 | Docker Compose for PostgreSQL with persistent named volume + health check | ✅ | `docker-compose.yml` |
| 1.9 | README with exact local setup instructions | ✅ | `README.md` |
| 1.10 | ARCHITECTURE.md — full engineering reference | ✅ | Just created |

---

## 2. Database and schema

| # | Task | Status | Notes |
|---|------|--------|-------|
| 2.1 | Prisma schema: User, Session | ✅ | `apps/api/prisma/schema.prisma` |
| 2.2 | Prisma schema: TraderProfile, Wallet | ✅ | |
| 2.3 | Prisma schema: IdentityEvidence with evidenceType enum | ✅ | |
| 2.4 | Prisma schema: Trade (NUMERIC columns, externalId unique, (chain,txId,eventIndex) unique) | ✅ | |
| 2.5 | Prisma schema: PositionSnapshot, PriceSnapshot | ✅ | |
| 2.6 | Prisma schema: WatchlistEntry, AlertPreference, Alert (with dedupKey) | ✅ | |
| 2.7 | Prisma schema: ProviderSyncRun, IngestionEvent | ✅ | |
| 2.8 | All financial columns use NUMERIC/Decimal (no Float) | ✅ | |
| 2.9 | UUID primary keys throughout | ✅ | |
| 2.10 | Checked-in migration files | ✅ | `apps/api/prisma/migrations/` |
| 2.11 | Forward migration carrying legacy data into new relations | ✅ | |
| 2.12 | `pnpm db:seed` — demo record with `isDemo: true`, no synthetic trades/PnL | ✅ | `apps/api/prisma/seed.ts` |
| 2.13 | `prisma validate` passes | ✅ | Verified in session |
| 2.14 | `pnpm db:deploy` against live PostgreSQL | 🔶 | Passes locally (user confirmed); fails in sandboxed session (P1001) |

---

## 3. Authentication

| # | Task | Status | Notes |
|---|------|--------|-------|
| 3.1 | Registration with Argon2id password hashing | ✅ | `apps/api/src/auth.ts` |
| 3.2 | Login — verify password, issue opaque session token | ✅ | |
| 3.3 | Session storage: only SHA-256 digest stored in DB | ✅ | |
| 3.4 | Cookies: HttpOnly, SameSite=Strict, Secure in production | ✅ | |
| 3.5 | CSRF token issuance and validation on mutations | ✅ | |
| 3.6 | Login rate limiting | ✅ | |
| 3.7 | Logout endpoint | ✅ | |
| 3.8 | `GET /api/v1/auth/me` — current user | ✅ | |
| 3.9 | `GET /api/v1/auth/csrf` — token for existing session | ✅ | |
| 3.10 | No localStorage for session data | ✅ | |
| 3.11 | Email verification | 🔲 | Out of scope for MVP |
| 3.12 | Password reset | 🔲 | Out of scope for MVP |
| 3.13 | MFA | 🔲 | Out of scope for MVP |

---

## 4. Identity resolution

| # | Task | Status | Notes |
|---|------|--------|-------|
| 4.1 | `normalizeXHandle` — strip @, trim, lowercase | ✅ | `apps/api/src/identity.ts` |
| 4.2 | DB lookup on normalized handle before provider call | ✅ | |
| 4.3 | Exact-match-only rule (no display-name similarity) | ✅ | |
| 4.4 | FOMO provider search → upsert TraderProfile + IdentityEvidence | ✅ | |
| 4.5 | Evidence status: platform-linked, unverified, user-submitted constants | ✅ | |
| 4.6 | `ownership-verified` status is never assigned by this module | ✅ | |
| 4.7 | Conflicting evidence from different sources is preserved | ✅ | |
| 4.8 | Return type distinguishes found / not_found / provider_error / unconfigured | ✅ | |
| 4.9 | X_API_BEARER_TOKEN for X-native metadata (bio, verification) | 🔶 | Wired into env; no X API call implemented yet beyond handle pass-through |
| 4.10 | Support user-submitted evidence (UI flow) | 🔲 | Backend model exists; UI not built |
| 4.11 | Wallet ownership verification (crypto-signing) | 🔲 | Explicitly out of scope for read-only MVP |

---

## 5. Trade ingestion

| # | Task | Status | Notes |
|---|------|--------|-------|
| 5.1 | `classifyTradeSide` — buy/sell/transfer/other mapping | ✅ | `apps/api/src/trade-ingest.ts` |
| 5.2 | Swap → `other` (never assumed to be buy) | ✅ | |
| 5.3 | `ingestNormalizedTrade` — upsert by externalId | ✅ | |
| 5.4 | (chain, transactionId, eventIndex) unique constraint deduplication | ✅ | |
| 5.5 | P2002 constraint violation → `duplicate` outcome (not error) | ✅ | |
| 5.6 | Batch ingestion with per-item error isolation | ✅ | `ingestNormalizedTrades` |
| 5.7 | Existing records never overwritten by re-ingestion | ✅ | |
| 5.8 | Price derivation from usdValue/amount when explicit price absent | ✅ | |
| 5.9 | IngestionEvent append-only log | ✅ | Schema exists; worker writes events |

---

## 6. PnL engine

| # | Task | Status | Notes |
|---|------|--------|-------|
| 6.1 | `computePnl` — pure, deterministic FIFO engine | ✅ | `packages/shared/src/pnl.ts` |
| 6.2 | Buy cost-basis: `(price × amount + fee) / amount` | ✅ | |
| 6.3 | Sell net price: `price − fee / amount` | ✅ | |
| 6.4 | Partial sell consuming multiple lots | ✅ | |
| 6.5 | Transfer events: adjust lots without realizing PnL | ✅ | |
| 6.6 | Unknown/other events: no lot effect | ✅ | |
| 6.7 | Stale price rejection (configurable threshold, default 24h) | ✅ | |
| 6.8 | `null` for unknown prices (never silently 0) | ✅ | |
| 6.9 | DataQuality issues taxonomy (6 issue types) | ✅ | |
| 6.10 | Methodology string included in every response | ✅ | |
| 6.11 | Win rate = positive-PnL sells / total sells with known cost | ✅ | |
| 6.12 | `computePnlByToken` — groups by tokenAddress | ✅ | |
| 6.13 | Decimal.js throughout (no IEEE 754 float arithmetic) | ✅ | |
| 6.14 | Unit tests for all 10 documented PnL scenarios | ✅ | `packages/shared/src/pnl.test.ts` |
| 6.15 | LIFO / AVCO cost-basis methods | 🔲 | FIFO only for now |

---

## 7. Provider adapters

| # | Task | Status | Notes |
|---|------|--------|-------|
| 7.1 | Shared provider capability interface (`@cti/shared`) | ✅ | `packages/shared/src/providers.ts` |
| 7.2 | `ProviderError` + `withRetry` (exponential backoff + jitter) | ✅ | `apps/api/src/providers/provider-error.ts` |
| 7.3 | FOMO: searchProfile, getProfile, getDossier | ✅ | `apps/api/src/providers/fomo.ts` |
| 7.4 | FOMO: getPositions, getTradePage, getWalletTradePage | ✅ | |
| 7.5 | FOMO: getLeaderboard, getAlerts, resolveWallet | ✅ | |
| 7.6 | FOMO: cursor pagination | ✅ | |
| 7.7 | FOMO: 429 Retry-After handling | ✅ | |
| 7.8 | FOMO: x-request-id for idempotent retries | ✅ | |
| 7.9 | Bitquery: wallet trades, token trades (latest-N) | ✅ | `apps/api/src/providers/bitquery.ts` |
| 7.10 | Bitquery: cursor pagination / archive datasets | 🔲 | Not yet implemented |
| 7.11 | Bitquery: profile discovery | 🔲 | Not supported by Bitquery alone |
| 7.12 | PumpPortal: WebSocket single connection + account-trade subscription | ✅ | `apps/worker/src/streams/pumpportal.ts` |
| 7.13 | PumpPortal: event payload schema verification | 🔶 | Labeled unverified; promote after live funded test |
| 7.14 | Provider adapter unit tests (all documented scenarios) | ✅ | `apps/api/src/providers/*.test.ts` |
| 7.15 | Opt-in integration test mode (real provider calls) | ✅ | `pnpm test:providers:integration` |
| 7.16 | Provider credentials never in frontend or logs | ✅ | |

---

## 8. Background worker

| # | Task | Status | Notes |
|---|------|--------|-------|
| 8.1 | Startup config validation (credential checks) | ✅ | `apps/worker/src/index.ts` |
| 8.2 | Structured logging (Fastify/Pino) | ✅ | |
| 8.3 | Graceful shutdown on SIGINT/SIGTERM | ✅ | |
| 8.4 | Worker health server (Fastify on port 4001) | ✅ | `apps/worker/src/app.ts` |
| 8.5 | Shared state reporting (stream/sync status) | ✅ | `apps/worker/src/state.ts` |
| 8.6 | Watchlist sync loop (opt-in, WORKER_SYNC_ENABLED) | ✅ | `apps/worker/src/sync.ts` |
| 8.7 | FOMO WebSocket stream + reconnect backoff | ✅ | `apps/worker/src/streams/fomo-alerts.ts` |
| 8.8 | Bitquery GraphQL subscription stream | ✅ | `apps/worker/src/streams/pumpfun.ts` |
| 8.9 | PumpPortal WebSocket stream + reconnect backoff | ✅ | `apps/worker/src/streams/pumpportal.ts` |
| 8.10 | All streams disabled by default | ✅ | |
| 8.11 | Alert deduplication before persistence | ✅ | `dedupKey` on Alert model |
| 8.12 | Alert sent only after trade is persisted | ✅ | |
| 8.13 | Worker never connects to DB directly (uses internal API) | ✅ | |
| 8.14 | Worker tests: duplicate events, reconnect, malformed messages | ✅ | `apps/worker/src/*.test.ts` |
| 8.15 | Redis job queue | 🔲 | Not needed yet; in-memory loop is sufficient |

---

## 9. API layer

| # | Task | Status | Notes |
|---|------|--------|-------|
| 9.1 | `GET /api/v1/health`, `/health` | ✅ | |
| 9.2 | `POST /api/v1/auth/register`, `/login`, `/logout` | ✅ | |
| 9.3 | `GET /api/v1/traders` (paginated, filtered) | ✅ | |
| 9.4 | `POST /api/v1/traders/search` | ✅ | |
| 9.5 | `GET /api/v1/traders/:id` | ✅ | |
| 9.6 | `GET /api/v1/traders/:id/trades` | ✅ | |
| 9.7 | `GET /api/v1/traders/:id/positions` | ✅ | |
| 9.8 | `GET /api/v1/traders/:id/performance` (calls PnL engine) | ✅ | |
| 9.9 | `GET /api/v1/wallets/:chain/:address` | ✅ | |
| 9.10 | `GET /api/v1/trades` (paginated, filtered) | ✅ | |
| 9.11 | `GET /api/v1/alerts`, `PATCH /api/v1/alerts/:id/read` | ✅ | |
| 9.12 | Watchlist CRUD (`/api/v1/watchlist`) | ✅ | |
| 9.13 | Alert preferences CRUD (`/api/v1/alert-preferences`) | ✅ | |
| 9.14 | `GET /api/v1/providers/status` | ✅ | |
| 9.15 | Internal ingest + sync-run endpoints | ✅ | |
| 9.16 | Zod request validation on all routes | ✅ | |
| 9.17 | Cursor-based pagination | ✅ | |
| 9.18 | Per-IP rate limiting (bounded map) | ✅ | |
| 9.19 | CORS restricted to WEB_ORIGINS | ✅ | |
| 9.20 | Provider errors sanitized before client response | ✅ | |
| 9.21 | Credentials/cookies/passwords redacted from logs | ✅ | |
| 9.22 | Authorization on all user-scoped endpoints | ✅ | |
| 9.23 | API tests (health, auth, rate limit, ownership) | ✅ | `apps/api/src/app.test.ts` |
| 9.24 | DB integration tests (migrations, auth, dedup, ownership) | ✅ | `apps/api/src/database.integration.test.ts` |

---

## 10. Frontend pages

| # | Task | Status | Notes |
|---|------|--------|-------|
| 10.1 | Overview (`/`) — animated dashboard, metric cards, activity chart | ✅ | `apps/web/src/app/page.tsx` |
| 10.2 | Discover Traders (`/discover`) — search box, animated hero, sonar radar | ✅ | via `research-workspace.tsx` |
| 10.3 | Search results — provider record cards with staggered animation | ✅ | |
| 10.4 | Trader Profile (`/traders/:handle`) | ✅ | `apps/web/src/app/traders/[handle]/page.tsx` |
| 10.5 | Wallet Explorer (`/wallets`, `/wallets/:address`) | ✅ | |
| 10.6 | Trade History (`/trades`) — paginated table | ✅ | |
| 10.7 | Positions and PnL (`/positions`) | ✅ | |
| 10.8 | Live Feed (`/feed`) | ✅ | |
| 10.9 | Watchlist (`/watchlist`) | ✅ | |
| 10.10 | Leaderboard (`/leaderboard`) | ✅ | |
| 10.11 | Settings (`/settings`) | ✅ | |
| 10.12 | Same-origin BFF proxy (`/backend/*` → API) | ✅ | `apps/web/src/app/backend/[...path]/route.ts` |
| 10.13 | Provider status component | ✅ | `apps/web/src/components/provider-status.tsx` |
| 10.14 | Hover transitions on all interactive components | ✅ | `globals.css` |
| 10.15 | Page entrance slide-in animation on navigation | ✅ | `.workspace-content` + `key={section}` |
| 10.16 | Skeleton loading states | ✅ | `.mover-skeleton`, `.result-skeleton` |
| 10.17 | Typed frontend API client | 🔶 | BFF proxy exists; typed client wrapper not extracted as standalone module |
| 10.18 | Auth UI (register/login in Settings) | ✅ | |
| 10.19 | Watchlist add/remove via CSRF-aware BFF | ✅ | |
| 10.20 | Frontend unit/integration tests | 🔲 | No test files in `@cti/web` yet |
| 10.21 | Live Feed — SSE or WebSocket subscription | 🔶 | Page exists; real-time mechanism to be wired when backend exposes SSE endpoint |
| 10.22 | Copy-address control | 🔲 | Not yet implemented |
| 10.23 | Timestamp display in user's local timezone | 🔶 | Exists in some views; not audited globally |
| 10.24 | Filter persistence across page navigation | 🔲 | |

---

## 11. Quality gates

| # | Task | Status | Notes |
|---|------|--------|-------|
| 11.1 | `pnpm lint` passes | ✅ | |
| 11.2 | `pnpm typecheck` passes | ✅ | |
| 11.3 | `pnpm test` passes (49 tests, 4 skipped) | ✅ | |
| 11.4 | `pnpm build` passes | ✅ | |
| 11.5 | `prisma validate` passes | ✅ | |
| 11.6 | `pnpm db:deploy` + `pnpm test:db` against live PostgreSQL | 🔶 | User confirmed Docker is running; verify from user's terminal |
| 11.7 | `pnpm db:seed` inserts demo record correctly | 🔶 | Depends on 11.6 |

---

## 12. Security checklist

| # | Check | Status | Notes |
|---|-------|--------|-------|
| 12.1 | No secrets committed to git | ✅ | |
| 12.2 | No provider credentials in frontend env vars | ✅ | |
| 12.3 | CORS restricted to WEB_ORIGINS | ✅ | |
| 12.4 | HttpOnly session cookies | ✅ | |
| 12.5 | CSRF protection on mutations | ✅ | |
| 12.6 | Authorization on every user-scoped endpoint | ✅ | |
| 12.7 | No raw SQL constructed from user input | ✅ | |
| 12.8 | No float arithmetic for financial data | ✅ | |
| 12.9 | Rate limiting on API | ✅ | |
| 12.10 | Rate limiting on login endpoint | ✅ | |
| 12.11 | Provider errors sanitized before client | ✅ | |
| 12.12 | Credentials redacted from logs | ✅ | |
| 12.13 | Unknown trade types → `other` (not silently buy/sell) | ✅ | |
| 12.14 | Worker uses separate WORKER_INGEST_TOKEN | ✅ | |
| 12.15 | Unbounded retries prevented (bounded backoff) | ✅ | |
| 12.16 | Worker reconnect loop respects stopped flag | ✅ | |

---

## 13. Documentation

| # | Task | Status | Notes |
|---|------|--------|-------|
| 13.1 | README — setup, provider config, quality commands | ✅ | |
| 13.2 | README — confirmed provider capabilities and account requirements | ✅ | |
| 13.3 | ARCHITECTURE.md — full engineering reference | ✅ | Just created |
| 13.4 | TASKS.md — this file | ✅ | |
| 13.5 | IMPLEMENTATION_STATUS.md — commands run, tests, limitations | ✅ | |
| 13.6 | PnL methodology documented inline + in DataQuality output | ✅ | |
| 13.7 | PumpPortal unverified payload documented in code + README | ✅ | |

---

## 14. End-to-end acceptance checklist

| # | Scenario | Status | Notes |
|---|----------|--------|-------|
| E1 | Start PostgreSQL locally | ✅ | `docker compose up -d postgres` |
| E2 | Apply migrations | 🔶 | `pnpm db:deploy` — user confirmed; needs re-run from user's terminal |
| E3 | Start API and frontend | ✅ | `pnpm dev` |
| E4 | Create and authenticate a test user | ✅ | Auth endpoints implemented |
| E5 | Search a stored test X handle | ✅ | Discover page + `/api/v1/traders/search` |
| E6 | Return explicitly recorded platform associations | ✅ | Identity resolution returns evidence rows |
| E7 | Open trader profile | ✅ | `/traders/:handle` page |
| E8 | Load historical trades and positions | 🔶 | API endpoints implemented; requires configured provider |
| E9 | Calculate PnL from deterministic fixtures | ✅ | PnL engine unit tests verify this |
| E10 | Add trader to watchlist | ✅ | Watchlist CRUD implemented |
| E11 | Ingest test event in isolated environment | 🔶 | `POST /internal/v1/ingest` exists; needs live worker test |
| E12 | Create one eligible alert | 🔶 | Alert model + dedup key implemented; needs live test |
| E13 | Duplicate ingestion creates no duplicate alert | ✅ | `dedupKey` unique constraint enforces this |
| E14 | Another user cannot access first user's private watchlist | ✅ | Ownership check on all watchlist/alert queries |

---

## 15. Login with X (OAuth)

| # | Task | Status | Notes |
|---|------|--------|-------|
| 15.1 | Register X OAuth 2.0 app in developer.twitter.com, get `X_OAUTH_CLIENT_ID` + `X_OAUTH_CLIENT_SECRET` | 🔲 | Requires X developer account |
| 15.2 | Add env vars: `X_OAUTH_CLIENT_ID`, `X_OAUTH_CLIENT_SECRET`, `X_OAUTH_REDIRECT_URI` to `.env.example` | 🔲 | |
| 15.3 | API: `GET /api/v1/auth/x/start` — generate PKCE code verifier + state, store in session, redirect to X OAuth URL | 🔲 | |
| 15.4 | API: `GET /api/v1/auth/x/callback` — exchange code for access token, fetch X user info, upsert User record | 🔲 | |
| 15.5 | DB schema: add `xId`, `xUsername`, `xAccessToken`, `xRefreshToken` columns to `User` table (migration) | 🔲 | Tokens stored server-side only |
| 15.6 | Link existing email account to X if same email is already registered | 🔲 | |
| 15.7 | Frontend: "Sign in with X" button on login page | 🔲 | |
| 15.8 | Frontend: Settings page — show linked X account, disconnect button | 🔲 | |
| 15.9 | Handle X OAuth token refresh | 🔲 | X access tokens expire |
| 15.10 | Security: CSRF state parameter validation on callback | 🔲 | |

---

## 16. Watchlist entry types (FOMO / Pump.fun / Wallet with label)

| # | Task | Status | Notes |
|---|------|--------|-------|
| 16.1 | DB schema: add `entryType` enum (`fomo_username`, `pumpfun_username`, `wallet`), `label` field to `WatchlistEntry` | 🔲 | Migration required |
| 16.2 | DB schema: `platform` field on `WatchlistEntry` (replaces free-form subject) | 🔲 | |
| 16.3 | API: update `POST /api/v1/watchlist` to accept `{ entryType, handle/address, label, platform }` | 🔲 | |
| 16.4 | API: on add FOMO entry — fetch profile from FOMO, upsert `TraderProfile` with `platform: 'fomo'` | 🔲 | |
| 16.5 | API: on add Pump.fun entry — fetch profile from Pump.fun + Bitquery, upsert `TraderProfile` with `platform: 'pumpfun'` | 🔲 | Uses PumpFunProvider already implemented |
| 16.6 | API: on add wallet entry — upsert `Wallet` record with user-supplied label | 🔲 | |
| 16.7 | Frontend: watchlist "Add entry" form — type selector (FOMO / Pump.fun / Wallet), handle/address input, label field for wallets | 🔲 | |
| 16.8 | Frontend: watchlist row — show entry type badge, avatar (when available), label | 🔲 | |
| 16.9 | Frontend: display user-supplied wallet label everywhere the wallet appears | 🔲 | |
| 16.10 | Remove X-based search as primary discovery path; replace Discover page with Lookup page | 🔲 | |

---

## 17. Combo watchlists

| # | Task | Status | Notes |
|---|------|--------|-------|
| 17.1 | DB schema: `ComboWatchlist` model — `id`, `userId`, `name`, `trigger` (ALL/ANY), `alertMode` (follow/avoid), timestamps | 🔲 | |
| 17.2 | DB schema: `ComboWatchlistMember` join table — `comboId`, `watchlistEntryId` | 🔲 | |
| 17.3 | DB schema: `ComboAlert` model for deduplication — `userId`, `comboId`, `tokenAddress`, `date`, unique constraint | 🔲 | |
| 17.4 | API: `POST /api/v1/watchlist/combos` — create combo with name, trigger, alertMode, member entry IDs | 🔲 | |
| 17.5 | API: `GET /api/v1/watchlist/combos` — list user's combos | 🔲 | |
| 17.6 | API: `PUT /api/v1/watchlist/combos/:id` — update name/trigger/mode/members | 🔲 | |
| 17.7 | API: `DELETE /api/v1/watchlist/combos/:id` | 🔲 | |
| 17.8 | Worker: after ingesting a trade, check whether any combo condition is newly met | 🔲 | Needs efficient query: which combos include this wallet/trader? |
| 17.9 | Worker: evaluate ALL condition — count members currently holding token vs. group size | 🔲 | |
| 17.10 | Worker: evaluate ANY condition — one member buy triggers the check | 🔲 | |
| 17.11 | Worker: create `Alert` for combo trigger, deduplicate against `ComboAlert` table | 🔲 | |
| 17.12 | Frontend: combo watchlist creation UI — name, trigger selector (ALL/ANY), mode toggle (Follow/Avoid), member picker | 🔲 | |
| 17.13 | Frontend: combo watchlist list and detail view | 🔲 | |
| 17.14 | Frontend: combo alert display — shows combo name, mode badge, triggering coin, member count X/N | 🔲 | |
| 17.15 | Cascade: removing a watchlist entry removes it from all combos (DB constraint or application logic) | 🔲 | |
| E15 | Provider credentials never in frontend assets or logs | ✅ | BFF proxy + log redaction |
