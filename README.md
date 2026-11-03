# Crypto Trader Intelligence

Read-only research workspace for connecting public X identities with FOMO and Pump.fun trader profiles and wallets. No trading, wallet custody, signing, or private-key collection is implemented. Provider keys and recurring external work are opt-in; views show empty states until a provider is configured.

**Full documentation is in [`documents/`](./documents/):**

- [`documents/PRODUCT.md`](./documents/PRODUCT.md) — complete product specification, features, phases, definition of done
- [`documents/ARCHITECTURE.md`](./documents/ARCHITECTURE.md) — engineering reference, data model, all subsystems
- [`documents/TASKS.md`](./documents/TASKS.md) — task breakdown with completion status
- [`documents/IMPLEMENTATION_STATUS.md`](./documents/IMPLEMENTATION_STATUS.md) — commands run, tests passed, remaining verification

## Requirements

- Node.js 18.18 or newer
- Corepack with pnpm 9 (included with current Node distributions)
- Docker Compose

## Local setup

```sh
corepack enable
corepack prepare pnpm@9.15.9 --activate
pnpm install
cp .env.example .env
docker compose up -d postgres
pnpm db:migrate
pnpm dev
```

The web app is at http://localhost:3000, API at http://localhost:4000, API health at http://localhost:4000/health, and worker health at http://localhost:4001/health. The dashboard sections are available at `/`, `/discover`, `/traders/:handle`, `/wallets`, `/wallets/:address`, `/trades`, `/positions`, `/feed`, `/watchlist`, and `/settings`. The database uses a persistent `postgres_data` volume. Set `DATABASE_URL` in `.env` to connect Prisma. If host port 5432 is already occupied, choose a free `POSTGRES_HOST_PORT` and update the port in `DATABASE_URL` to match. The checked-in `.env.example` has local development placeholders only.

To add schema migrations, run `pnpm --filter @cti/api exec prisma migrate dev --name describe-change`. To seed the database, run `pnpm db:seed`; it intentionally inserts no fabricated market data.

## Provider connections

The provider clients run in the API and worker only. The UI calls the same-origin `/backend/*` proxy; it never receives provider credentials.

### Private workspaces

Each account owns one private workspace, created automatically at sign-in. Watchlists, saved alerts and their history, alert delivery preferences, notification email, and Telegram linking are scoped to that workspace. Workspace IDs are stored on these records and existing user data is backfilled during migration. Public market profiles, trades, and chain observations remain shared provider data; provider-wide sharing and FOMO/Pump.fun ingestion are separate follow-up work.

- `FOMO_API_KEY` enables trader search/profile, wallet resolution, current holdings, historical swaps, leaderboard, and alert reads through [FomoAPI](https://fomoapi.family/reference). The documented base URL is `https://api.fomoapi.family`; REST uses `Authorization: Bearer …`. The key must be active; the provider currently offers a free plan and higher credit tiers. Documented adapter calls include `/v2/search`, `/v2/users/{handle}`, `/v2/traders/{handle}/dossier`, `/v2/users/{handle}/balances`, `/v2/users/{handle}/positions`, `/v2/wallets/{address}/resolve`, `/v2/wallets/{address}/history`, `/v2/leaderboard/{window}`, and `/v2/alerts`. `positions` and wallet `history` return cursor-paginated historical swaps; `balances.holdings` is current holdings. Swap rows include id, side, token address/network, USD value, input/output amounts, provider and event time. FOMO charges fixed credits per endpoint (currently 25 for balances/positions, 250 for profile/wallet resolution/history, 500 for dossier, and 13 for alerts); retries reuse `x-request-id`, and HTTP 429 `Retry-After` is honored. The alerts WebSocket costs one credit per connection and requires Builder or higher. The worker subscribes to `FOMO_STREAM_HANDLE`, or the first FOMO trader in the watchlist when that variable is empty; one trader filter is used per connection.
- `X_API_BEARER_TOKEN` enables official X user lookup by username. X API access is subject to X account access and plan limits.
- `BITQUERY_API_TOKEN` enables token-wide Pump.fun/Solana trade reads and the existing real-time stream through Bitquery's GraphQL endpoint (`https://streaming.bitquery.io/graphql`). Pump.fun's official API does not expose a global token-trades route, so Bitquery remains the provider for token-wide trade queries; when `PUMP_API_KEY` is absent, it also supplies a latest-N wallet-trade fallback. Bitquery has separate plan limits and query costs ([Bitquery Pump.fun API guide](https://docs.bitquery.io/docs/blockchain/Solana/Pumpfun/Pump-Fun-API/)); the current adapter does not query archive datasets.
- `PUMPDEV_API_KEY` is an optional server-side key for PumpDev's public Pump.fun WebSocket feed; keyless access also works. `PUMPDEV_STREAM_ENABLED=true` connects the worker to `wss://pumpdev.io/ws`, subscribes to launches, saved Solana wallet trades, and saved Solana coin trades, and stores incoming events. A free key raises the subscription/trade-message limits; `PUMPDEV_WS_URL` can override the endpoint. PumpDev documents realtime feeds, not profile search, paginated historical trades, or positions.
- `PUMP_API_KEY` is optional and only available to Pump.fun-approved organizations. It enables the separate official REST profile/search, per-account cursor-paginated trade, and mint-scoped positions routes (`profiles.read` and `positions.read`). Do not expect this invite-gated key to be needed for PumpDev's WebSocket. Without it, profile lookup and official historical/position reads remain unavailable; Bitquery can provide the existing latest-N wallet-history fallback when configured. `PUMP_API_BASE_URL` is for approved official-API devnet access.
- `PUMPPORTAL_API_KEY` enables the PumpPortal real-time WebSocket at `wss://pumpportal.fun/api/data?api-key=…`. The documented subscription methods are `subscribeNewToken`, `subscribeMigration`, `subscribeTokenTrade`, and `subscribeAccountTrade`. New-token/migration subscriptions are documented as free; trade streams are metered and require a linked, funded wallet (the docs specify 0.02 SOL). PumpPortal documents the subscription method names but not a stable event payload schema, so the payload decoder remains explicitly unverified and this provider is stream-only.
- `FOMO_STREAM_ENABLED=true` connects to the documented FOMO alerts WebSocket and sends its documented `{ "action": "subscribe", "trader": "…" }` filter. Access requires Builder or higher; each connection consumes a credit. `PUMPFUN_STREAM_ENABLED=true` enables Bitquery's GraphQL subscription (Realtime DEXTrades is limited to the provider's recent window). `PUMPDEV_STREAM_ENABLED=true` enables PumpDev's keyless-or-keyed WebSocket feed; trade-message quotas and live subscription limits apply. `PUMPPORTAL_STREAM_ENABLED=true` enables new-token, migration, and saved-wallet account-trade subscriptions on one socket. `WORKER_SYNC_ENABLED=true` enables bounded watchlist synchronization, including up to five FOMO historical pages per handle per run. These stay disabled by default; streams and synchronization may consume provider credits.

Copy `.env.example` to `.env`, set only the server-side keys you have access to, and restart the services. When enabling any provider key, set `API_ACCESS_TOKEN` to a new random secret; the API refuses to start with provider keys and no server-to-server token. To enable worker sync or ingestion, also set `WORKER_INGEST_TOKEN` to a different random secret. Do not use `NEXT_PUBLIC_*` for credentials. A configured key means the provider client can attempt a request; it does not guarantee the provider accepts the key or has data for a specific identity.

### Chain-aware watchlist catalog

The watchlist catalog supports private people, named standalone wallets, and coins identified by network plus address. V1 networks are Solana and Robinhood Chain (mainnet chain ID `4663`). A person is a user-created grouping, not verified ownership. Existing wallet entries from the older watchlist must be explicitly converted by selecting their network and entering a new label; the old record does not contain reliable chain information.

Token name/symbol lookup uses server-side chain RPC calls: Metaplex and Token-2022 mint metadata on Solana, and ERC-20 `name()`/`symbol()` on Robinhood Chain. Metadata is optional on both standards, so coins remain saveable by address and may show **unresolved**. Configure server-only `SOLANA_RPC_URL` and `ROBINHOOD_RPC_URL` for metadata lookup. Production does not fall back to public RPC endpoints; Robinhood documents its public endpoint as rate-limited and recommends a provider for production. A missing endpoint or missing on-chain metadata does not prevent saving a coin.

Wallet Explorer values are estimates: ETH uses a Coinbase spot reference; native SOL uses Helius DAS pricing when configured and otherwise Coinbase spot. When `HELIUS_API_KEY` is configured, Solana ticker and USD price metadata also come from Helius DAS (price data may be cached for up to ten minutes). Robinhood-issued stock tokens use Robinhood's address-matched asset and quote APIs, including the token multiplier. To enumerate arbitrary Robinhood ERC-20 balances, configure an indexed `ROBINHOOD_RPC_URL` that supports `alchemy_getTokenBalances`; the public RPC reports native ETH only. Unknown or unpriced assets are not treated as zero, and totals show partial coverage when holdings or quotes are missing. Spot estimates do not account for sell-side slippage.

### Scheduled chain monitoring (opt-in)

Set `CHAIN_MONITORING_ENABLED=true` on the worker to enable polling every minute by default (`CHAIN_MONITORING_INTERVAL_MS` overrides the interval; the minimum is one minute). For MVP monitoring, wallet token balances use the public Solana and Robinhood Chain RPC endpoints by default; you can override them with `SOLANA_RPC_URL` and `ROBINHOOD_RPC_URL`. Public endpoints may rate-limit or become unavailable. Helius (`HELIUS_API_KEY`) adds parsed Solana swap history, while Bitquery (`BITQUERY_API_TOKEN`) adds Robinhood Chain swap history; those histories are not required to evaluate balance-based alerts. Keep configured endpoints and keys server-side and set `API_ACCESS_TOKEN` plus a distinct `WORKER_INGEST_TOKEN` for worker-to-API access.

## Quality commands

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Live-provider checks are opt-in and may consume provider credits: set `RUN_PROVIDER_INTEGRATION=true`, `FOMO_API_KEY`, and `PROVIDER_INTEGRATION_HANDLE` for FOMO; add `BITQUERY_API_TOKEN` and `PROVIDER_INTEGRATION_WALLET` to also check Bitquery. Then run `pnpm test:providers:integration`.

## Workspace

- `apps/web`: Next.js App Router dashboard and responsive research UI.
- `apps/api`: Fastify REST API with request IDs, structured logs, Zod validation, and JSON errors.
- `apps/worker`: long-running worker with opt-in watchlist synchronization and FOMO/Bitquery streams.
- `packages/shared`: shared runtime schemas, types, helpers, and unit tests.
- `packages/config`: shared TypeScript configuration.

Versioned REST routes include `/api/v1/health`, `/api/v1/auth/*`, trader list/search/detail/trades/positions/performance, chain-normalized wallet lookup, paginated trade history, private alerts/read status, private watchlist and alert-preference CRUD, provider status, and authenticated worker ingestion/sync-run endpoints. Provider responses are validated before use, and returned records are persisted to PostgreSQL where the schema supports them. Empty responses remain explicit; no sample performance or trade records are returned.

## Accounts and private data

Sign in through X using OAuth 2.0 Authorization Code with PKCE. Configure an X Developer App as a confidential Web App, enable OAuth 2.0, and register the exact `X_OAUTH_REDIRECT_URI` from `.env`. For local testing use `http://127.0.0.1:3000` (not `localhost`) so the OAuth state cookie stays on the callback host. X requires `tweet.read users.read` for `/2/users/me`; Signal Desk uses that permission only for the identity lookup and does not call post or timeline endpoints. Store `X_OAUTH_CLIENT_ID` and `X_OAUTH_CLIENT_SECRET` server-side only. X currently charges about $0.01 for the `/2/users/me` user read used to identify an account; OAuth itself has no monthly subscription. The API issues a database-backed opaque session cookie (`HttpOnly`, `SameSite=Lax`, and `Secure` in production); only a SHA-256 digest of the session token is stored. Keep the returned CSRF token in application memory and send it as `x-csrf-token` for state-changing requests. `GET /api/v1/auth/csrf` returns a token for an existing session. Watchlists, alert preferences, and alerts are scoped to the authenticated user. CORS allows only the comma-separated `WEB_ORIGINS` values.

Email alerts are separate from X sign-in: users can add a contact address in Settings without changing how they authenticate. For Gmail, enable 2-Step Verification on the sending Google account, create a Google App Password, and configure `EMAIL_DELIVERY_PROVIDER=gmail`, `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `EMAIL_FROM_ADDRESS` (normally the same Gmail address), and `ALERT_DELIVERY_ENABLED=true` in both the API and worker environments. Use the App Password, not your Google account password, and keep it server-side. Gmail SMTP sends through `smtp.gmail.com` over TLS. Alternatively, use the existing HTTP email gateway with `EMAIL_DELIVERY_PROVIDER=http`, `EMAIL_DELIVERY_ENDPOINT`, and `EMAIL_DELIVERY_TOKEN`. The user enters the emailed eight-digit code in Settings (valid for ten minutes; five incorrect attempts lock the challenge). Email alerts are sent only after verification; without a configured sender, the contact address can still be saved but cannot be verified or receive alerts.

The next migration upgrades the original workspace schema in place and carries existing traders, wallets, trades, position snapshots, and watchlist rows forward. Run `pnpm db:deploy` for checked-in migrations (or `pnpm db:migrate` during schema development) after starting PostgreSQL. `pnpm db:seed` creates one profile marked `isDemo: true`, with a `demo` platform and a `DEMO ONLY` label; it creates no synthetic wallets, trades, prices, or PnL. After migration, run database-backed integration tests with `pnpm test:db`.
