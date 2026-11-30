# SignalDesk

**Discover Traders. Organize wallets. Get notified when your watchlist matches.**

SignalDesk is a read-only research workspace for FOMO, Pump.fun, Solana, and
Robinhood Chain. Each account gets a private watchlist, saved alert rules,
notification settings, and alert history.

It does **not** execute trades, hold funds, request private keys, or sign
transactions.

## What you can do

- **Discover Traders** — search FOMO and Pump.fun profiles, then save their
  avatars and linked wallets.
- **Research coins and wallets** — look up token metadata, logos, balances,
  and available transaction data.
- **Organize your watchlist** — keep coins, imported or manually saved Traders,
  and standalone wallets in one place.
- **Build holding-based alerts** — choose which holders and coins must match,
  with configurable notification frequency, or compare saved Traders for
  shared-token overlap without selecting tokens in advance.
- **Receive notifications** — send qualifying alerts to verified email or
  linked Telegram accounts, and review events in the app.

> Features depend on provider access and configuration. Missing or stale data
> is shown explicitly rather than presented as a confirmed result.

## Contents

- [Quick start](#quick-start)
- [Configuration](#configuration)
- [Using SignalDesk](#using-signaldesk)
- [Development](#development)
- [Privacy and limitations](#privacy-and-limitations)
- [Documentation](#documentation)
- [Admin dashboard](./documents/ADMIN_DASHBOARD.md)

## Quick start

### Prerequisites

- **Node.js 22 or newer recommended**; the repository declares a minimum of 18.18.
- **pnpm 9.15.9**, available through Corepack.
- **Docker with Docker Compose** for local PostgreSQL.

Run the following from the repository root.

### 1. Install dependencies

```sh
corepack enable
corepack prepare pnpm@9.15.9 --activate
pnpm install
```

### 2. Configure your environment

For a first-time setup:

```sh
cp .env.example .env
```

Do not overwrite an existing `.env`. Replace the `API_ACCESS_TOKEN` and
`WORKER_INGEST_TOKEN` placeholders with **two different random secrets**.
Generate each one with:

```sh
openssl rand -hex 32
```

Configure X OAuth to sign in to a private workspace. Add a PumpFomo key if you
want Trader search and Solana coin logos. See [Configuration](#configuration).

### 3. Start the application

```sh
docker compose up -d postgres
pnpm db:deploy
pnpm --filter @cti/api exec prisma generate
pnpm dev
```

`pnpm dev` starts the web app, API, and worker together.

| Service | Local address |
| --- | --- |
| Web app | [http://127.0.0.1:3000](http://127.0.0.1:3000) |
| API | [http://127.0.0.1:4000](http://127.0.0.1:4000) |
| API health | [http://127.0.0.1:4000/health](http://127.0.0.1:4000/health) |
| Worker health | [http://127.0.0.1:4001/health](http://127.0.0.1:4001/health) |

**Port 5432 already in use?** Change both `POSTGRES_HOST_PORT` and the port in
`DATABASE_URL` in `.env` before starting PostgreSQL. Database data is kept in
the Docker `postgres_data` volume.

## Configuration

All credentials belong in the root `.env` and stay server-side. Restart the
affected services after changing environment variables.

### Start with these

| Goal | Settings | Notes |
| --- | --- | --- |
| Secure service access | `API_ACCESS_TOKEN`, `WORKER_INGEST_TOKEN` | Use distinct random secrets, not the example placeholders. |
| Sign in with X | `X_OAUTH_CLIENT_ID`, `X_OAUTH_CLIENT_SECRET`, `X_OAUTH_REDIRECT_URI` | Use an OAuth 2.0 Web App, not an app-only bearer token. |
| Search FOMO and Pump.fun Traders | `PUMPFOMO_API_KEY` | One key with `read:fomo` and `read:pump` scopes. |
| Evaluate holding-based alerts | `CHAIN_MONITORING_ENABLED=true` | Worker polling; default interval is one minute. |
| Stream Pump.fun activity | `PUMPDEV_STREAM_ENABLED=true`, optional `PUMPDEV_API_KEY` | Separate from Trader search; subscription quotas apply. |
| Deliver notifications | `ALERT_DELIVERY_ENABLED=true` plus sender/bot settings | Requires channel setup and verification/linking. |
| Private operator dashboard | `ADMIN_X_USERNAMES`, `ADMIN_X_USER_IDS`, or `ADMIN_USER_IDS`, API only | Comma-separated X usernames, stable X IDs, or SignalDesk UUIDs; see [admin dashboard setup](./documents/ADMIN_DASHBOARD.md). |

### X sign-in

In your [X Developer Console](https://developer.x.com/), configure a confidential
OAuth 2.0 Web App and register this local callback exactly:

```env
X_OAUTH_REDIRECT_URI=http://127.0.0.1:3000/backend/api/v1/auth/x/callback
```

Open the local app at **127.0.0.1**, not `localhost`, so the OAuth state cookie
and callback use the same host. X sign-in uses PKCE and the
`tweet.read users.read` scopes for account identification; SignalDesk does not
read timelines or publish posts.

For production on the custom domain, register this exact callback URL in the X
Developer Console and set the same value on the Railway **API service**:

```env
X_OAUTH_REDIRECT_URI=https://signaldesk.world/backend/api/v1/auth/x/callback
APP_BASE_URL=https://signaldesk.world
```

Make sure the API's `WEB_ORIGINS` includes `https://signaldesk.world`, then
redeploy/restart the API. The OAuth callback origin controls the browser host
used for sign-in cookies; if it points at a Railway URL, the app intentionally
moves sign-in to that host rather than losing the session cookie on return.

### Trader search and coin logos

1. Sign in at [pumpfomo.com](https://pumpfomo.com/signin).
2. Create a key with **`read:fomo`** and **`read:pump`** permissions.
3. Set `PUMPFOMO_API_KEY` in `.env` and restart the API.

PumpFomo powers both Trader search tabs and Solana coin metadata. An approved
official Pump.fun key is **not** required for these lookups.

**PumpDev is different:** its key enables live wallet/token activity, not
username search, profile pictures, or linked-wallet discovery.

For email, Telegram, free-tier limits, RPC settings, and optional providers,
see the [provider and notification guide](./documents/PROVIDERS.md).

**Email on Railway Free/Trial/Hobby:** use Resend's HTTPS provider, not Gmail
SMTP. Set `EMAIL_DELIVERY_PROVIDER=resend`, `RESEND_API_KEY`,
`EMAIL_FROM_ADDRESS`, and `ALERT_DELIVERY_ENABLED=true` on API and worker.
See [Resend setup](./documents/PROVIDERS.md#resend-recommended-for-railway) for
test-sender restrictions and production-domain verification.

## Using SignalDesk

### 1. Discover and save

Open **Lookup** to search a Trader, inspect a wallet, or look up a coin by its
contract/mint address. Trader results offer individual wallet actions and
**Add Trader + wallets** to save the profile as a group.

### 2. Organize your watchlist

**Watchlist** has three categories: **Coins**, **Traders**, and **Wallets**.
Imported FOMO/Pump.fun Traders and manually saved Traders live together.

- Saved names are unique **by name + source** within your workspace.
- Your editable Trader name is separate from its original provider handle.
- A wallet cannot belong to two saved Traders. Conflicting imports identify
  the existing owner and make no changes.
- Deleting a Trader also removes **all its linked watchlist wallets**.
- A coin or Trader used in an alert cannot be deleted. Its confirmation banner
  links to the relevant filtered alerts instead.

### 3. Create an alert

In **Alerts**, select the Traders/wallets and coins to monitor. Choose whether
**any**, **all**, or **at least K** selected holders and coins must qualify.

Notification frequency can be:

| Frequency | Behavior |
| --- | --- |
| Once per qualifying streak | Notify when the rule starts matching; notify again after it stops and matches again. |
| Every scheduler check | Notify on each qualifying check. |
| First N checks | Notify on the first N checks in a streak; the initial match counts as check 1. |

Enable **chain monitoring** for holding-based evaluation. Configure email or
Telegram in **Settings**, then select a channel on the alert.

You can disable a rule without deleting its setup or history. Coin and Trader
filters help find saved rules; deleting a rule requires confirmation and
removes its history, but keeps watchlist items.

### Trader overlap alerts

In **Alerts → Trader alerts**, select saved Traders and choose **at least one**,
**all**, or **K of N**. Each token on each chain is evaluated separately, and
each Trader counts once even when several linked wallets hold the token. Choose
**Buy only**, **Transfer only**, or **Any**. If the source cannot be confidently
classified, that holding is labeled **unknown** and still counts for every
filter. Native SOL and ETH are excluded; SPL, Token-2022, and ERC-20 tokens are
included.

The first scan evaluates existing positions and can send a positive match as
soon as it is observed. An alert stays enabled after a match. It reports a
token's first match, later loss, and re-match; it does not repeat while the
token stays matched. Losses wait until initial history coverage completes, and
stale or failed RPC scans do not erase the last confirmed match. The initial
scan can take time, especially with archive-limited RPC endpoints.

Trader overlap monitoring uses standard Solana and Robinhood Chain JSON-RPC;
it does **not** use Helius or Bitquery. See the [RPC monitoring guide](./documents/PROVIDERS.md#trader-overlap-monitoring) for endpoint capabilities,
archive-history limits, source recognition, and metadata fallback.

## Development

### Repository layout

```text
apps/
  web/       Next.js UI and same-origin API proxy
  api/       Fastify API, Prisma schema, and migrations
  worker/    Balance polling, provider streams, and notification delivery
packages/
  shared/    Shared types, validation, helpers, and tests
  config/    Shared TypeScript configuration
documents/   Product, engineering, and setup references
```

### Commands

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Start the web app, API, and worker. |
| `pnpm test` | Run shared, API, worker, and web tests. |
| `pnpm test:db` | Run database-backed integration tests against configured PostgreSQL. |
| `pnpm lint` | Check code style. |
| `pnpm typecheck` | Check TypeScript types. |
| `pnpm build` | Build the applications. |
| `pnpm db:deploy` | Apply checked-in database migrations. |
| `pnpm db:migrate` | Develop database migrations locally. |
| `pnpm db:seed` | Add one clearly labeled demo profile; no fabricated market activity. |

Run `pnpm build` and `pnpm typecheck` **sequentially**: the build regenerates
Next.js type files used by typecheck.

Live-provider tests are opt-in and may consume credits. See
[provider verification](./documents/PROVIDERS.md#verification).

## Privacy and limitations

- **Private account data:** watchlists, rules, history, contact email, and
  Telegram settings are scoped to one workspace per account.
- **Public research data:** chain observations and provider market data may
  be shared; public addresses do not prove a person's identity.
- **Server-only credentials:** the browser uses `/backend/*`. Never commit
  `.env` or put secrets in `NEXT_PUBLIC_*` variables.
- **Provider-dependent coverage:** keys, scopes, quotas, and upstream outages
  can limit results. Missing images use fallback icons.
- **Balance checks are not trade streams:** holding-based rules use scheduled
  observations. PumpDev collects live events from subscription time onward,
  without historical backfill.
- **No lossless-feed guarantee:** public RPCs can rate-limit, streams have
  subscription/message caps, and already-in-flight notices may finish after
  a rule is disabled.
- **Wallet values are estimates:** unpriced holdings remain unpriced, and
  partial data is not treated as a complete portfolio valuation.

## Documentation

| Guide | Purpose |
| --- | --- |
| [Providers and notifications](./documents/PROVIDERS.md) | Credentials, quotas, monitoring, delivery setup, and troubleshooting. |
| [Product](./documents/PRODUCT.md) | Product goals, workflows, and roadmap. |
| [Architecture](./documents/ARCHITECTURE.md) | Data model and engineering reference. |
| [Tasks](./documents/TASKS.md) | Implementation task tracking. |
| [Implementation status](./documents/IMPLEMENTATION_STATUS.md) | Recorded validation and remaining verification. |

The product and task documents include planned work. For configuration, use
this README, the provider guide, and [`.env.example`](./.env.example).

