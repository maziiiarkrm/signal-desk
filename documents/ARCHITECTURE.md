# Crypto Trader Intelligence — Product, Architecture & Engineering Reference

This is the single authoritative document for this project. It covers what the
application is, why it exists, every feature built so far, the full technical
architecture, data flows, security model, extension points, and open constraints.

Update this document whenever the architecture or product scope changes.

---

## Table of contents

1. [What this application is](#1-what-this-application-is)
2. [What this application does — feature by feature](#2-what-this-application-does--feature-by-feature)
3. [What this application explicitly does not do](#3-what-this-application-explicitly-does-not-do)
4. [Repository layout](#4-repository-layout)
5. [Technology choices](#5-technology-choices)
6. [Data model](#6-data-model)
7. [Identity resolution](#7-identity-resolution)
8. [Trade ingestion](#8-trade-ingestion)
9. [PnL engine](#9-pnl-engine)
10. [Provider adapters](#10-provider-adapters)
11. [Background worker](#11-background-worker)
12. [API layer](#12-api-layer)
13. [Frontend](#13-frontend)
14. [Security model](#14-security-model)
15. [Testing strategy](#15-testing-strategy)
16. [Environment variables](#16-environment-variables)
17. [Local development](#17-local-development)
18. [Known limitations and open constraints](#18-known-limitations-and-open-constraints)

---

## 1. What this application is

**Crypto Trader Intelligence** (CTI) is a read-only research workspace that connects
public X/Twitter identities to crypto trader profiles and wallets on two platforms:
**FOMO** and **Pump.fun**.

The core problem it solves: on-chain trading activity is pseudonymous. A wallet
address alone tells you nothing about who is behind it. Traders who are active on
platforms like FOMO or Pump.fun often also maintain a public X presence. CTI links
these two identities so a researcher can answer the question:

> *"Who is this on-chain trader, and what has their track record been?"*

CTI gives you:

- A **discovery interface** — search for a trader by X handle, platform handle,
  or wallet address and find all linked profiles and wallets.
- A **research workspace** — for each trader, inspect their historical trades,
  current positions, and calculated PnL.
- A **live event feed** — see new trades as they are ingested from provider streams.
- A **private watchlist** — track the traders and wallets that matter to you personally.
- An **alert system** — get notified when a watched trader makes a trade that matches
  your configured preferences.
- A **leaderboard** — see top performers based on available provider data.

This is a **research tool**, not a trading platform. It never touches private keys,
never executes trades, and never stores financial credentials.

---

## 2. What this application does — feature by feature

### 2.1 Overview dashboard (`/`)

The entry point of the application. Shows the user a high-level summary of their
research workspace.

**What is displayed:**
- Total tracked traders (sourced from the database, not hardcoded).
- Total tracked wallets.
- Recent market activity chart — animated live bar chart showing trade cadence.
- Top performers panel — shows shimmer skeleton rows until provider data is connected.
- Provider connection status — which data providers are configured, which are not.
- Alerts summary — recent in-app alerts for the authenticated user.
- Last successful sync timestamp.
- A hero banner with animated gradient text, glow blobs, and a CTA to Discover.

**Design detail:** The overview uses staggered CSS animations (`--anim-delay` CSS
custom property) so metric cards fade in one by one on load. The activity chart uses
CSS `@keyframes liveBarBounce` with per-bar `--dur` and `--del` variables for a
pulsing live appearance. No fabricated numbers are shown — every value comes from the
real database or is shown as an empty/skeleton state.

---

### 2.2 Discover Traders (`/discover`)

The primary research entry point. Accepts any of the following as search input:

- An X handle (e.g. `@alice`, `alice`)
- A FOMO platform handle
- A Pump.fun handle
- A Solana wallet address (base58)
- An EVM wallet address (0x hex)

**Search flow:**
1. The frontend sends the query to the API via the same-origin BFF proxy.
2. The API normalizes the handle (strips `@`, trims, lowercases).
3. It checks the local database for an exact normalized-handle match in
   `IdentityEvidence`.
4. If not found locally, it queries the FOMO provider for a live search
   (if `FOMO_API_KEY` is configured).
5. Results are returned with: platform, handle, associated wallets, evidence source,
   evidence type, confidence, and observation timestamp.

**Result cards** show:
- Platform badge (FOMO / pumpfun).
- Display name and avatar (when available from provider).
- Associated wallet addresses.
- Evidence source (e.g. "fomo-profile", "user-submitted").
- Evidence type (platform-linked, cross-linked, unverified, etc.).
- Link to open the full trader profile.

**Empty states:** If no results are found, a clear "no results" state is shown — not
an error. If the FOMO provider is not configured, a setup instruction state is shown.
If the provider returned an error, that is surfaced distinctly from "no results".

**Page design:** The Discover page has a custom animated hero with:
- A sonar/radar visual (three concentric rings with `@keyframes sonarPing` at staggered
  delays of 0s, 0.9s, 1.8s).
- A Compass icon in the center of the radar.
- Gradient text hero title.
- Search-type hint chips showing accepted input formats.
- Glow blobs in the background (reused from home hero).

Result cards use `@keyframes fadeInUp` with a `--idx` CSS variable for staggered
entrance animations. Each card lifts 2px and glows on hover.

Loading state uses four shimmer skeleton cards instead of a spinner.

---

### 2.3 Trader Profile (`/traders/:handle`)

Deep-dive view for a single trader.

**What is displayed:**
- X identity: handle, avatar, platform links.
- All associated wallets with chain badges and normalized addresses.
- Recent trades: timestamp, token, side (buy/sell/transfer/other), amount, USD value,
  transaction link to the appropriate block explorer.
- Current positions: token, quantity, price, market value, cost basis.
- PnL summary: realized PnL, unrealized PnL, return %, win rate, trade count.
- Data quality warnings: if PnL is partial (missing cost basis, incomplete history,
  stale price), this is clearly surfaced with the specific issue.
- Identity evidence: all evidence rows for this profile, with source, type, confidence,
  and observation timestamp.
- Last updated timestamps from the provider.
- Follow/unfollow control (adds/removes from watchlist).
- Alert configuration (links to alert preferences).

**PnL display rules:**
- A precise number is only shown when `dataQuality.completeness === 'complete'`.
- Partial results show the value with a `*` or warning badge and the issue list.
- `null` values show "—" (not "0" or "Unknown").
- Calculation methodology (FIFO) is always displayed.

---

### 2.4 Wallet Explorer (`/wallets`, `/wallets/:address`)

Research view for a specific wallet.

**`/wallets`:** Lists all wallets in the database, with chain, address, and linked
trader profile (if resolved).

**`/wallets/:address`:**
- Wallet chain and normalized address.
- Copy-address button.
- Link to the appropriate block explorer (Solscan for Solana, Etherscan for EVM) —
  only shown when the chain is known.
- Known profile associations (which traders this wallet is linked to).
- Historical trades for this wallet.
- Token positions (current holdings snapshot).
- Recent activity timeline.

---

### 2.5 Trade History (`/trades`)

Server-paginated table of all trades in the database.

**Columns:** timestamp, trader, wallet, platform, token, side, quantity, USD value,
transaction link.

**Filters:**
- Date range.
- Token address.
- Trader handle.
- Wallet address.
- Platform (FOMO, pumpfun).
- Side (buy / sell).

**Behavior:**
- Filters are preserved while paging.
- Timestamps are displayed in the user's local timezone.
- Cursor-based pagination (UUID cursor).
- Max 100 results per page.
- No fabricated trades.

---

### 2.6 Positions and PnL (`/positions`)

Shows current holdings and calculated performance for all tracked traders.

**Columns per position:**
- Token address and symbol.
- Quantity held.
- Current price (with source and freshness indicator).
- Market value (if current price is available and not stale).
- Cost basis (if known).
- Unrealized PnL (if cost basis and current price are both available and fresh).
- Realized PnL (accumulated from closed positions).
- Data quality badge.

**Rules:**
- A precise number is never shown if the backend reports the value as unknown.
- "Unknown" and "—" are used as distinct values: "—" means not applicable;
  "Unknown" means the data exists but is unreliable.
- Stale prices (older than 24h by default) trigger a warning.

---

### 2.7 Live Feed (`/feed`)

Displays newly ingested events in real time.

**What is shown per event:**
- Ingestion timestamp (local timezone).
- Trader and wallet.
- Token.
- Event type (new_token, trade, alert).
- Data source (FOMO stream, PumpPortal, Bitquery).
- Provider connection status: live, delayed, or waiting.

**Provider status labels:**
- `live` — stream is connected and receiving events.
- `waiting-for-credentials` — provider key not configured.
- `waiting-for-watchlist` — stream connected but no trader to subscribe to.
- `reconnecting` — backoff in progress after a disconnect.

The feed uses polling against the API (SSE/WebSocket from the backend to the
browser is a planned upgrade once a backend event endpoint is exposed).

---

### 2.8 Watchlist (`/watchlist`)

Private to the authenticated user. Displays all trader handles and wallet addresses
the user has chosen to track.

**Features:**
- Add a trader by X handle or platform handle.
- Add a wallet by chain + address.
- Remove an entry (with confirmation dialog).
- Edit notes on any entry.
- Configure alert preferences per entry:
  - Toggle buy alerts.
  - Toggle sell alerts.
  - Set minimum USD trade size.

**Authorization:** Watchlist data is scoped to the authenticated user at every query.
No user can view or modify another user's watchlist.

---

### 2.9 Leaderboard (`/leaderboard`)

Ranked list of traders by realized PnL over a selected time window.

**Filters:**
- Time range (7d, 30d, all-time).
- Platform (FOMO, pumpfun, all).

**What is shown per entry:**
- Rank.
- Trader handle and avatar.
- Trade count.
- Win rate.
- Realized PnL (with methodology note).
- Data coverage indicator (how complete the underlying trade history is).

**Methodology note:** Every leaderboard response includes a statement explaining
that rankings are based on FIFO realized PnL from available provider data only,
and may not reflect complete trading history.

---

### 2.10 Settings (`/settings`)

Account management and system configuration.

**Sections:**
- Account info: email, registration date.
- Change password.
- Auth UI: sign in / register if not authenticated.
- Provider health: per-provider status (configured, unconfigured, degraded).
- Sync status: last sync time, sync run history, current sync state.
- Alert preferences: global alert settings.
- Setup instructions: what credentials are needed and where to get them,
  with links to provider documentation.

**Security rule:** API secret values are never shown, only their configured/not-configured
status.

---

### 2.11 Alert system

**Alert creation flow:**
1. The background worker ingests an event from a provider stream.
2. The worker calls `POST /internal/v1/ingest` with the normalized trade.
3. The API persists the trade.
4. The API checks all `WatchlistEntry` records whose `subject` matches the trade's
   wallet or trader handle.
5. For each matching entry, the API reads the user's `AlertPreference`.
6. If the trade matches the preference (side filter, min USD), an `Alert` is created.
7. The `Alert` has a `dedupKey = hash(userId + sourceEventId)`. The DB unique constraint
   prevents duplicate alerts even if the same event is ingested twice.
8. The `Alert` is only inserted after the `Trade` is successfully persisted.

**Alert reading:**
- `GET /api/v1/alerts` returns alerts for the authenticated user, paginated.
- `PATCH /api/v1/alerts/:id/read` marks an alert as read.
- Unread count is available in the response envelope.

**Trader overlap alerts:** These are separate from selected-coin combo rules.
An owner selects saved `WatchlistPerson` Traders, a distinct-Trader threshold
(`any`, `all`, or K-of-N), an acquisition filter, and delivery channels. For
each chain/token, linked wallets are collapsed to one holding per Trader.
Native SOL/ETH are omitted; SPL, Token-2022, and ERC-20 holdings are indexed.
An internal incremental index stores wallet cursors, idempotent activity events,
and FIFO source lots. Source is `buy`, `transfer`, or `unknown`; unknown source
counts for every filter and is included in notices.

Current balances and history are scanned by the worker through direct Solana
and Robinhood Chain JSON-RPC. Helius and Bitquery are not used by this feature.
Existing positions are evaluated during initial backfill; positive matches may
notify before all historical pages finish. Loss transitions require complete,
fresh initial coverage. RPC gaps preserve prior confirmed state. Per-token
state changes create durable event snapshots and use the existing delivery
outbox; each token independently notifies on match, loss, and re-match.
Metadata is fetched outside the state transaction and is optional, with address
and generic-icon fallback.

---

### 2.12 Identity evidence system

Every link between an X handle and a trader profile is backed by an `IdentityEvidence`
record with a typed status:

| Status               | When it is assigned                                                 |
|----------------------|---------------------------------------------------------------------|
| `platform-linked`    | Provider explicitly maps the FOMO handle to this X handle          |
| `cross-linked`       | Two independent provider records point to the same handle          |
| `user-submitted`     | User asserted the link (UI not yet built)                          |
| `ownership-verified` | Reserved — requires cryptographic wallet-signing (not implemented) |
| `unverified`         | Handle found in provider data but with low confidence              |

The UI surfaces the evidence status on trader profiles and search results so the
researcher can assess the strength of the identity link themselves.

---

### 2.13 PnL engine

The PnL engine is a pure, deterministic TypeScript module with no HTTP or database
dependencies. It can be called anywhere in the stack.

**Method:** FIFO (First-In, First-Out) cost basis.

**Inputs:**
- A list of normalized trades (buy, sell, transfer_in, transfer_out, other).
- An optional current price snapshot.
- Optional configuration (stale price threshold).

**Outputs per token:**
- Remaining quantity.
- Cost basis (null if unknown).
- Average cost per token (null if unknown).
- Realized PnL (null if no qualifying sells).
- Unrealized PnL (null if no remaining position, missing/stale price, or unknown cost).
- Return percentage.
- Trade count, win count, loss count.
- Data quality: completeness (complete / partial / estimated), issue list, methodology string.

**Key rules:**
- A price that cannot be established is `null`, never 0.
- Sell fees are deducted from gross proceeds: `netPrice = price − fee/amount`.
- Buy fees are folded into cost basis: `costPerToken = (price × amount + fee) / amount`.
- Transfers adjust lots without realizing PnL.
- Stale prices (default >24h) are rejected for unrealized PnL calculation.
- The methodology statement is included in every response object.

---

## 3. What this application explicitly does not do

| What it does not do                                          | Why                                      |
|--------------------------------------------------------------|------------------------------------------|
| Execute trades or interact with wallets                      | Read-only research tool                  |
| Store private keys or wallet credentials                     | Out of scope by design                   |
| Call FOMO or PumpPortal directly from the browser           | All credentials are server-side only     |
| Show fabricated portfolio totals, PnL, or rankings          | Every number comes from real provider data or is an empty state |
| Claim `ownership-verified` evidence without crypto signing  | That flow is explicitly not implemented  |
| Match traders by display-name similarity                     | Only exact normalized handle matches are accepted |
| Send emails or Telegram messages                             | In-app alerts only (for now)             |
| Use floating-point arithmetic for financial calculations     | Decimal.js with 38-digit precision throughout |
| Silently treat unknown events as buys                        | `swap` and unknown events map to `other` |
| Show a precise PnL number when the data is incomplete        | Missing-data scenarios show `null` / "—" |

---

## 4. Repository layout

```
pump-fomo-x/
├── apps/
│   ├── api/          — Fastify REST API (Node.js + TypeScript)
│   │   ├── prisma/   — Schema, migrations, seed
│   │   └── src/
│   │       ├── app.ts           — App factory (CORS, auth hook, rate limit)
│   │       ├── index.ts         — Entry point (validates env, starts server)
│   │       ├── auth.ts          — Registration, login, session, CSRF
│   │       ├── identity.ts      — X handle → trader profile resolution
│   │       ├── trade-ingest.ts  — Normalized trade deduplication + persistence
│   │       ├── security.ts      — Bearer token validation helper
│   │       ├── errors.ts        — ApiError class
│   │       ├── providers/       — FOMO, Bitquery, PumpPortal adapters
│   │       ├── repositories/    — Trader DB read/write helpers
│   │       └── routes/          — Versioned route handlers
│   ├── web/          — Next.js 15 App Router (React 19 + TypeScript)
│   │   └── src/
│   │       ├── app/             — Next.js pages (all sections)
│   │       ├── components/      — Shared UI components
│   │       └── app/backend/     — Same-origin BFF proxy to API
│   └── worker/       — Long-running background process (Node.js + TypeScript)
│       └── src/
│           ├── index.ts         — Entry point + graceful shutdown
│           ├── app.ts           — Worker health server (Fastify)
│           ├── sync.ts          — Watchlist synchronization loop
│           ├── state.ts         — Shared mutable status object
│           ├── api-client.ts    — Internal API calls from the worker
│           └── streams/         — Provider WebSocket stream handlers
├── packages/
│   ├── shared/       — Shared types, schemas, PnL engine, provider contracts
│   └── config/       — Shared TypeScript base configuration
├── documents/        — Project documentation (you are here)
├── docker-compose.yml
├── .env.example
├── package.json      — Root pnpm workspace with shared scripts
└── pnpm-workspace.yaml
```

### Package names

| Directory          | Package name    |
|--------------------|-----------------|
| `apps/api`         | `@cti/api`      |
| `apps/web`         | `@cti/web`      |
| `apps/worker`      | `@cti/worker`   |
| `packages/shared`  | `@cti/shared`   |
| `packages/config`  | `@cti/config`   |

---

## 5. Technology choices

| Concern                  | Choice                                       | Reason                                                         |
|--------------------------|----------------------------------------------|----------------------------------------------------------------|
| Runtime                  | Node.js ≥ 18.18                              | ESM, stable, LTS                                               |
| Package manager          | pnpm 9 with workspaces                       | Efficient, strict hoisting                                     |
| Language                 | TypeScript 5 (strict mode)                  | Type safety across all packages                               |
| API framework            | Fastify 4                                   | Low overhead, structured logging, plugin model                 |
| ORM                      | Prisma 5 with PostgreSQL                    | Type-safe queries, migration tooling                          |
| Database                 | PostgreSQL 15                               | ACID, NUMERIC columns for financials                          |
| Frontend framework       | Next.js 15 App Router + React 19            | Server components, same-origin BFF proxy                      |
| Styling                  | Tailwind CSS v3 + custom CSS properties     | Utility-first; custom animations via `@keyframes`             |
| Validation               | Zod                                         | Runtime + compile-time schema validation                      |
| Decimal arithmetic       | decimal.js                                  | Avoids float errors in PnL calculations                       |
| Password hashing         | Argon2id (`@node-rs/argon2`)               | Modern, memory-hard                                            |
| Testing                  | Vitest                                      | ESM-native, fast                                              |
| Linting                  | ESLint 9 (flat config) + `typescript-eslint`| Consistent code quality                                       |
| Formatting               | Prettier 3                                  | Non-negotiable style                                           |
| Container orchestration  | Docker Compose (local dev only)             | Single command PostgreSQL with persistent volume               |

---

## 6. Data model

All models live in `apps/api/prisma/schema.prisma`. Financial columns use
`Decimal`/`NUMERIC` — never `Float`. UUIDs are used as primary keys throughout.

### User
Registered account. Passwords hashed with Argon2id. Sessions are opaque random
tokens; only the SHA-256 digest is stored.

| Field              | Notes                                               |
|--------------------|-----------------------------------------------------|
| id (UUID)          | Primary key                                         |
| email              | Unique, normalized to lowercase                     |
| passwordHash       | Argon2id hash — never returned to clients           |
| createdAt/updatedAt|                                                     |

### Session
Database-backed session for a User.

| Field       | Notes                                                      |
|-------------|------------------------------------------------------------|
| id (UUID)   |                                                            |
| userId      | FK → User                                                  |
| tokenHash   | SHA-256 of the random opaque token stored in the cookie    |
| createdAt   |                                                            |
| expiresAt   |                                                            |

### TraderProfile
A trader's presence on a single platform (FOMO, pumpfun, etc.).
One X handle may map to multiple TraderProfiles across platforms.

| Field              | Notes                                           |
|--------------------|-------------------------------------------------|
| id (UUID)          |                                                 |
| platform           | e.g. `fomo`, `pumpfun`                          |
| handle             | Platform-native handle                          |
| externalProfileId  | Provider's own ID, if available                 |
| displayName        | Nullable                                        |
| avatarUrl          | Nullable                                        |
| isDemo             | `true` only for seed records — never live data  |
| Unique constraint  | `(platform, handle)`                            |

### Wallet
Normalized, chain-specific wallet address associated with a TraderProfile.
Addresses are normalized per chain (Solana: base58 as-is; EVM: lowercase hex).

| Field             | Notes                                            |
|-------------------|--------------------------------------------------|
| id (UUID)         |                                                  |
| profileId         | FK → TraderProfile                               |
| chain             | `solana` or `evm`                                |
| address           | Raw address string                               |
| normalizedAddress | Chain-normalized (unique per chain)              |
| Unique constraint | `(chain, normalizedAddress)`                     |

### IdentityEvidence
Links a TraderProfile to an X handle with a typed evidence status.
Conflicting evidence from multiple sources is preserved — never merged.

| Field             | Notes                                              |
|-------------------|----------------------------------------------------|
| id (UUID)         |                                                    |
| profileId         | FK → TraderProfile                                 |
| xHandle           | Raw handle as observed from the source             |
| normalizedXHandle | Lowercased, `@`-stripped                           |
| source            | e.g. `fomo-profile`, `user-submitted`              |
| evidenceType      | One of the five status values                      |
| sourceRecordId    | Stable provider-scoped ID for deduplication        |
| evidenceUrl       | Link to X profile or evidence page, if known       |
| confidence        | Decimal 0–1                                        |
| observedAt        | When this evidence was first seen                  |
| Unique constraint | `(source, sourceRecordId)`                         |

### Trade
Normalized trade record. Deduplicated by `externalId` and by the
`(chain, transactionId, eventIndex)` unique constraint.

| Field          | Notes                                                    |
|----------------|----------------------------------------------------------|
| id (UUID)      |                                                          |
| externalId     | Stable provider-scoped ID (`provider:eventId:tokenAddr`) |
| providerTradeId| Raw provider event ID                                    |
| provider       | e.g. `fomo`, `bitquery`                                  |
| chain          | `solana` or `evm`                                        |
| transactionId  | On-chain tx hash                                         |
| eventIndex     | Index within the tx (for multi-event transactions)       |
| walletAddress  | Normalized wallet                                        |
| tokenAddress   | Token contract/mint address                              |
| side           | `buy`, `sell`, `transfer`, or `other`                    |
| amount         | NUMERIC — token quantity                                 |
| price          | NUMERIC — USD per token at execution (nullable)          |
| quoteAmount    | NUMERIC — quote token quantity (nullable)                |
| tradedAt       | Provider-reported execution timestamp                    |
| sourceTimestamp| Raw timestamp from provider (before normalization)       |
| dataMode       | `historical`, `polled`, or `realtime`                    |
| traderProfileId| FK → TraderProfile (nullable)                            |

### PositionSnapshot
Current token holdings at a point in time. Idempotently upserted per
`(traderProfileId, tokenAddress, snapshotAt)`.

| Field          | Notes                                       |
|----------------|---------------------------------------------|
| id (UUID)      |                                             |
| traderProfileId| FK → TraderProfile                          |
| tokenAddress   |                                             |
| quantity       | NUMERIC                                     |
| costBasis      | NUMERIC (nullable)                          |
| snapshotAt     | Timestamp of the snapshot                   |
| provider       |                                             |

### PriceSnapshot
USD price for a token at a point in time, with source.
The PnL engine rejects snapshots older than its configured threshold (default 24h).

| Field       | Notes                           |
|-------------|---------------------------------|
| id (UUID)   |                                 |
| tokenAddress|                                 |
| price       | NUMERIC                         |
| source      | e.g. `fomo-holding`, `bitquery` |
| capturedAt  |                                 |

### Workspace and private watchlists

Each User owns exactly one Workspace. Workspace membership is intentionally not shown in the UI yet. A Workspace owns notification email/verification, Telegram linking, alert preferences/history/outbox, legacy watchlist entries, the chain-aware catalog, and saved combo alerts. Existing records are backfilled to the owner’s Workspace by migration. Public `TraderProfile`, `Wallet`, `Trade`, price, and chain-observation data remain shared provider data rather than being duplicated per Workspace.
Trader overlap definitions and membership rows are workspace-owned. Shared public-chain index rows are keyed by `(network, normalized wallet)` because the wallet activity itself is public; rules, per-token transitions, and recipient events remain workspace-scoped. Activity event keys and scanner revisions make ingestion replay-safe. Acquisition lots are exact integer strings in FIFO order, persisted per wallet/token.

### Trader overlap persistence

| Model | Purpose |
|---|---|
| `TraderOverlapAlert` / `TraderOverlapAlertTrader` | Owner-scoped rule, threshold, channels, scan status, and selected saved Traders. |
| `WalletActivityCursor` | Public wallet's resumable chain cursor, current coverage flags, and accepted observation revision. |
| `WalletActivityEvent` / `WalletTokenAcquisitionLot` | Idempotent normalized movements and current source-attributed lots, using integer quantities as decimal strings. |
| `TraderOverlapTokenState` | One active/inactive transition state per alert, network, and token. |
| `TraderOverlapEvent` | Immutable match/loss snapshots and delivery source records. |

Standard RPC history retention is provider-dependent. Solana history uses
`getSignaturesForAddress`, `getTransaction`, and `getBlock`; Robinhood uses
`eth_getLogs` plus transaction/receipt and `eth_call`. Robinhood backfill
requires archive log support and discovers tokens from transfer logs because
standard JSON-RPC does not enumerate all wallet ERC-20 balances. See
[`PROVIDERS.md`](./PROVIDERS.md#trader-overlap-monitoring) for scan and
provenance constraints.

### WatchlistEntry
Private to the owning Workspace. Supports both trader handles and wallet addresses.

| Field   | Notes                                               |
|---------|-----------------------------------------------------|
| id      |                                                     |
| userId  | Account owner/audit owner                            |
| workspaceId | FK → Workspace (private owner)                  |
| kind    | `fomo`, `wallet`, etc.                              |
| subject | Handle or address being watched                     |
| notes   | User-supplied free text                             |
| Unique  | `(userId, kind, subject)`                           |

### WatchlistPerson, WatchlistWallet, and WatchedCoin

The chain-aware catalog is private to its Workspace and separate from provider-resolved `TraderProfile`/`Wallet` identity records.

| Entity | Important fields / invariants |
|--------|-------------------------------|
| `WatchlistPerson` | `workspaceId`, account owner, display name, normalized name; a private grouping, not verified identity |
| `WatchlistWallet` | `workspaceId`, network (`solana` or `robinhood`), address, normalized address, optional `personId`, standalone label; unique per owner/network/address |
| `WatchedCoin` | `workspaceId`, network, contract/mint address, optional private alias, provider name/symbol/source/status/fetched timestamp; unique per owner/network/address |

A standalone wallet must have a label. An assigned wallet has no wallet-specific label and inherits the person's display name. Deleting a person requires a new label for every attached wallet, in one transaction. Legacy flat wallet rows are converted only after the user selects a network and supplies a label.

### AlertPreference
Per-workspace alert configuration for shared provider events.

| Field       | Notes                                               |
|-------------|-----------------------------------------------------|
| workspaceId | FK → Workspace                                      |
| watchlistId | FK → WatchlistEntry                                 |
| minUsdValue | Minimum USD trade size to trigger (nullable)        |
| buys        | Boolean toggle for buy events                       |
| sells       | Boolean toggle for sell events                      |

### Alert
Deduplicated in-app notification. Never sent before the Trade is persisted.

| Field     | Notes                                                     |
|-----------|-----------------------------------------------------------|
| id (UUID) |                                                           |
| userId    | FK → User (recipient)                                     |
| tradeId   | FK → Trade (source event)                                 |
| read      | Boolean                                                   |
| dedupKey  | Unique per `(userId, sourceEventId)` — prevents re-alerting|
| createdAt |                                                           |

### ProviderSyncRun
Records each background synchronization attempt.

| Field         | Notes                                      |
|---------------|--------------------------------------------|
| id (UUID)     |                                            |
| provider      |                                            |
| status        | `running`, `completed`, `failed`           |
| recordsRead   |                                            |
| recordsWritten|                                            |
| cursor        | Pagination cursor for resumable syncs      |
| lastSuccessAt |                                            |
| errorMessage  | Sanitized — no secrets or stack traces     |

### IngestionEvent
Append-only log of raw events received from providers.
Raw payloads are sanitized before storage.

---

## 7. Identity resolution

**File:** `apps/api/src/identity.ts`

### Handle normalization

```
normalizeXHandle("@Alice") → "alice"
normalizeXHandle("  Bob ") → "bob"
normalizeXHandle("@WHALE") → "whale"
```

### Resolution flow

```
resolveXHandle(rawHandle, prisma)
  │
  ├─ 1. normalizeXHandle(rawHandle)
  │
  ├─ 2. SELECT from IdentityEvidence WHERE normalizedXHandle = ?
  │     └─ If found → return { status: 'found', fromProvider: false, ... }
  │
  └─ 3. If no DB record:
        ├─ FOMO not configured → return { status: 'unconfigured', message: '...' }
        │
        └─ FomoProvider.searchProfile(normalizedHandle)
              For each candidate:
                - Skip if candidate.xHandle.toLowerCase() !== normalizedHandle
                  (display-name similarity is NEVER sufficient)
                - upsert TraderProfile
                - upsert IdentityEvidence (source='fomo-profile', type='platform-linked')
              If any matched → return { status: 'found', fromProvider: true, ... }
              Else           → return { status: 'not_found', ... }
              On ProviderError → return { status: 'provider_error', code, message }
```

### Key invariants

- **Exact normalized match only.** Display-name similarity is never used.
- **Conflicting evidence is preserved.** Multiple rows from different sources are
  all returned; the UI surfaces them.
- **`ownership-verified` is never assigned here.** Reserved for a future
  cryptographic signing flow.
- **Provider failure is explicit.** The caller gets `status: 'provider_error'`
  so the UI can show a retry state rather than an empty state.

---

## 8. Trade ingestion

**File:** `apps/api/src/trade-ingest.ts`

### Side classification

```
classifyTradeSide("buy")         → "buy"
classifyTradeSide("sell")        → "sell"
classifyTradeSide("transfer")    → "transfer"
classifyTradeSide("transfer_in") → "transfer"
classifyTradeSide("transfer_out")→ "transfer"
classifyTradeSide("swap")        → "other"   ← never assumed to be a buy
classifyTradeSide("unknown")     → "other"
```

A raw `swap` maps to `other` because it involves both a sell of the input token
and a buy of the output token. Without both legs it cannot be classified.

### Ingestion flow

```
ingestNormalizedTrade(trade, prisma, traderProfileId?)
  │
  ├─ Reject if trade.externalId is empty
  ├─ classifyTradeSide(trade.side)
  ├─ Compute priceDecimal:
  │   - Use explicit trade.price if valid
  │   - Else derive from usdValue / amount if both positive
  │   - Else null
  └─ prisma.trade.upsert({ where: { externalId }, update: {}, create: { ... } })
        On success  → { outcome: 'inserted', tradeId }
        On P2002    → { outcome: 'duplicate', externalId }
        On other    → { outcome: 'error', error: message }
```

**Idempotency:** Running the same trade batch multiple times inserts it exactly
once. Provider data is never overwritten once stored.

---

## 9. PnL engine

**File:** `packages/shared/src/pnl.ts`

### Design constraints

- **Pure module.** No database, no HTTP, no side effects.
- **Deterministic.** Fixed input → fixed output. Safe to call repeatedly.
- **Decimal arithmetic.** `decimal.js` with precision 38, ROUND_HALF_EVEN.
- **FIFO cost basis.**
- **Null for unknown.** Never coerces a missing price to 0.

### FIFO algorithm (abbreviated)

```
computePnl(trades, currentPrice?, opts)
  1. Deduplicate by trade.id
  2. Sort ascending by tradedAt then id
  3. For each trade:
     buy:          push lot { qty, costPerToken=(price×qty+fee)/qty, acquiredAt }
     sell:         consume oldest lots; accumulate realizedPnl = Σ(netPrice-lotCost)×consumed
     transfer_in:  push lot with null costPerToken; flag has_transfers
     transfer_out: consume lots without realizing PnL; flag has_transfers
     other:        no lot effect
  4. remainingQuantity = sum of remaining lot quantities
  5. costBasis = sum(lotCost × qty) if all lots have known cost, else null
  6. unrealizedPnl = markValue − costBasis (if price fresh and cost known)
  7. returnPct = realizedPnl / consumedCost × 100
  8. DataQuality = { completeness, issues[], methodology }
```

### Data quality issues

| Issue                  | Trigger                                                    |
|------------------------|------------------------------------------------------------|
| `missing_cost_basis`   | ≥1 lot had no price on acquisition                         |
| `missing_current_price`| No current price for unrealized PnL                        |
| `stale_price`          | Current price older than threshold (default 24h)           |
| `has_transfers`        | ≥1 transfer_in or transfer_out present                     |
| `incomplete_history`   | Sell consumed more than available lots                     |
| `duplicates_removed`   | ≥1 trade had a duplicate id                                |

---

## 10. Provider adapters

All provider code: `apps/api/src/providers/`

### FOMO (`providers/fomo.ts` + `providers/fomo-client.ts`)

**Base URL:** `https://api.fomoapi.family`
**Auth:** `Authorization: Bearer <FOMO_API_KEY>`

| Capability             | Endpoint                                  | Notes                                   |
|------------------------|-------------------------------------------|-----------------------------------------|
| `searchProfile`        | `GET /v2/search`                          |                                         |
| `getProfile`           | `GET /v2/users/{handle}`                  |                                         |
| `getDossier`           | `GET /v2/traders/{handle}/dossier`        | 500 credits                             |
| `getPositions`         | `GET /v2/users/{handle}/positions`        | Cursor-paginated                        |
| `getTradePage`         | `GET /v2/users/{handle}/positions`        | Historical swaps, cursor-paginated      |
| `getWalletTradePage`   | `GET /v2/wallets/{address}/history`       |                                         |
| `getLeaderboard`       | `GET /v2/leaderboard/{window}`            |                                         |
| `getAlerts`            | `GET /v2/alerts`                          |                                         |
| `resolveWallet`        | `GET /v2/wallets/{address}/resolve`       | Maps wallet → trader handle             |
| WebSocket stream       | `wss://api.fomoapi.family/ws/alerts`      | 1 credit/connection; Builder+ plan      |

Credit costs: ~25 for balances/positions, ~250 for profile/wallet/history, ~500 for
dossier, ~13 for alerts. HTTP 429 `Retry-After` is honored. `x-request-id` used for
idempotent retries.

### Pump.fun via Bitquery (`providers/bitquery.ts`)

**Endpoint:** `https://streaming.bitquery.io/graphql`
**Auth:** `Authorization: Bearer <BITQUERY_API_TOKEN>`

Bitquery is a third-party indexed provider — Pump.fun does not publish a hosted API.

| Capability           | Notes                                                      |
|----------------------|------------------------------------------------------------|
| `getHistoricalTrades`| Latest-N wallet/token trades via DEXTradeByTokens/DEXTrades|

Not yet implemented: cursor pagination, archive datasets, profile discovery,
current position snapshots.

### PumpPortal (`apps/worker/src/streams/pumpportal.ts`)

**URL:** `wss://pumpportal.fun/api/data?api-key=<PUMPPORTAL_API_KEY>`

| Subscription          | Cost                                             |
|-----------------------|--------------------------------------------------|
| `subscribeNewToken`   | Free                                             |
| `subscribeMigration`  | Free                                             |
| `subscribeTokenTrade` | Metered (~0.02 SOL funded wallet required)       |
| `subscribeAccountTrade`| Metered                                         |

One WebSocket per provider; subscriptions multiplexed on it.

**Important:** PumpPortal documents subscription method names but not a stable event
payload schema. The decoder is labeled **unverified** until checked against a live
funded connection.

---

## 11. Background worker

**Entry:** `apps/worker/src/index.ts`
**Health:** Fastify on `WORKER_PORT` (default 4001)

### Architecture

The worker is a long-running Node.js process separate from the API. It never
connects to the database directly — all database writes go through the internal API.

```
index.ts
  ├─ createWorkerApp()     — /health endpoint
  ├─ startSyncLoop()       — watchlist sync (WORKER_SYNC_ENABLED=true)
  ├─ streamAlerts()        — FOMO WebSocket (FOMO_STREAM_ENABLED=true)
  ├─ streamPumpfunTrades() — Bitquery GraphQL (PUMPFUN_STREAM_ENABLED=true)
  └─ streamPumpPortal()    — PumpPortal WebSocket (PUMPPORTAL_STREAM_ENABLED=true)
```

All streams are **disabled by default**.

### Sync loop

1. Fetches the watchlist via internal authenticated API call.
2. For each entry (up to 20), triggers a profile/wallet/trade sync.
3. Records a `ProviderSyncRun` via the API.
4. Processes up to 5 FOMO historical trade pages per handle per run.
5. Missing provider fields do not erase existing data.
6. Empty holdings do not delete prior snapshots.

### Reconnection

Each stream uses bounded exponential backoff with jitter. Initial delay: 2s.
The loop checks `workerState.stopped` for graceful shutdown.

### Graceful shutdown

`SIGINT` / `SIGTERM` → set `stopped = true`, close socket, close health server,
`process.exit(0)`.

---

## 12. API layer

**Entry:** `apps/api/src/index.ts`

### Route table

| Route                              | Auth            |
|------------------------------------|-----------------|
| `GET /health`                      | None            |
| `GET /api/v1/health`               | None            |
| `GET /api/v1/status`               | API token       |
| `GET /api/v1/providers/status`     | API token       |
| `POST /api/v1/auth/register`       | None            |
| `POST /api/v1/auth/login`          | None            |
| `POST /api/v1/auth/logout`         | Session         |
| `GET /api/v1/auth/csrf`            | Session         |
| `GET /api/v1/auth/me`              | Session         |
| `GET /api/v1/traders`              | API token       |
| `POST /api/v1/traders/search`      | API token       |
| `GET /api/v1/traders/:id`          | API token       |
| `GET /api/v1/traders/:id/trades`   | API token       |
| `GET /api/v1/traders/:id/positions`| API token       |
| `GET /api/v1/traders/:id/performance`| API token     |
| `GET /api/v1/wallets/:chain/:address`| API token     |
| `GET /api/v1/trades`               | API token       |
| `GET /api/v1/alerts`               | Session         |
| `PATCH /api/v1/alerts/:id/read`    | Session         |
| `GET/POST/DELETE /api/v1/watchlist`| Session         |
| `PATCH /api/v1/watchlist/:id`      | Session         |
| `GET/POST /api/v1/alert-preferences`| Session        |
| `POST /internal/v1/ingest`         | Worker token    |
| `POST /internal/v1/sync-runs`      | Worker token    |

### Middleware

- **Rate limiting:** 60 requests/60s per IP, bounded at 50,000 tracked IPs.
- **CSRF:** All mutations check `x-csrf-token`.
- **Log redaction:** Auth headers, cookies, CSRF tokens, passwords, API keys are
  all redacted before Pino writes them.
- **Error handling:** `ProviderError` → 502 (sanitized). `ZodError` → 400.
  `ApiError` → typed code. Unhandled → 500.

### BFF Proxy

`apps/web/src/app/backend/[...path]/route.ts` forwards `/backend/*` browser requests
to the API. Provider credentials never reach the browser.

---

## 13. Frontend

**Framework:** Next.js 15 App Router, React 19, TypeScript, Tailwind CSS v3.

### Animation system

Animations are driven entirely by CSS custom properties — no JavaScript animation
libraries or `requestAnimationFrame` loops.

```css
/* Staggered entrance via --idx inline style */
.provider-record {
  animation: fadeInUp 0.35s cubic-bezier(0.22, 1, 0.36, 1) both;
  animation-delay: calc(var(--idx, 0) * 0.055s);
}
```

`key={section}` on the content wrapper forces React to remount the div on navigation,
replaying entrance animations. CSS variables used:

| Variable      | Used for                                          |
|---------------|---------------------------------------------------|
| `--idx`       | Staggered card entrance delay                     |
| `--anim-delay`| Metric card fade-in                               |
| `--bar-delay` | Hero bar chart entrance                           |
| `--bar-dur`   | Hero bar chart pulse duration                     |
| `--dur`       | Activity bar bounce duration                      |
| `--del`       | Activity bar bounce delay                         |
| `--sk-delay`  | Skeleton shimmer row delay                        |

### Design tokens

```
--bg:     #0b0d12   (app background)
--panel:  #10131a   (card/panel background)
--green:  #59d6a2   (positive PnL, active states)
--purple: #9d8cff   (highlights, accent)
--line:   #202530   (borders, dividers)
```

### Keyframes defined

| Keyframe         | Used by                                    |
|------------------|--------------------------------------------|
| `fadeInUp`       | Cards, content sections, discover results  |
| `fadeIn`         | Discover radar, overlays                   |
| `pageSlideIn`    | `.workspace-content` on navigation         |
| `pulseDot`       | Live status indicator dot                  |
| `heroGlowDrift`  | Home hero background blobs                 |
| `heroBarPulse`   | Home hero mini chart bars                  |
| `liveBarBounce`  | Activity chart bars in overview panel      |
| `shimmerSlide`   | Skeleton loading rows                      |
| `sonarPing`      | Discover page radar rings                  |

---

## 14. Security model

### Credential handling

| Secret               | Location          | Never in                           |
|----------------------|-------------------|------------------------------------|
| `FOMO_API_KEY`       | Server env only   | Frontend, logs, source code, git   |
| `BITQUERY_API_TOKEN` | Server env only   | Same                               |
| `PUMPPORTAL_API_KEY` | Server env only   | Same                               |
| `API_ACCESS_TOKEN`   | Server env only   | `NEXT_PUBLIC_*` env vars           |
| `WORKER_INGEST_TOKEN`| Server env only   | Same                               |

The API refuses to start in production without `API_ACCESS_TOKEN` when any
provider key is configured.

### Session security

- Passwords: Argon2id (time=3, memory=65536, parallelism=4).
- Session tokens: cryptographically random, opaque. Only SHA-256 digest stored in DB.
- Cookies: `HttpOnly`, `SameSite=Strict`, `Secure` in production.
- CSRF: all mutations check `x-csrf-token` against the session record.
- No localStorage for session data.

### Authorization

- Watchlist, alerts, preferences scoped to `userId` on every query.
- Internal routes require a separate `WORKER_INGEST_TOKEN`.
- CORS restricted to `WEB_ORIGINS`.

### Financial arithmetic

All monetary fields use `NUMERIC` in PostgreSQL and `Decimal` (decimal.js) in
JavaScript. IEEE 754 float arithmetic is never used for financial calculations.

---

## 15. Testing strategy

### Unit tests (`packages/shared/src/pnl.test.ts`)

10 PnL scenarios verified against hand-calculated expected values:
buy+profitable sell, buy+losing sell, partial sell, multiple buys at different
prices, transfer between wallets, duplicate transaction, missing cost basis,
missing/stale price, fee-inclusive, incomplete history.

### Provider adapter tests (`apps/api/src/providers/*.test.ts`)

Per adapter: successful lookup, missing fields, malformed response, empty results,
pagination, rate limit, unauthorized, timeout, duplicate ingestion.
No credentials required for unit tests.

### API tests (`apps/api/src/app.test.ts`)

Health, auth endpoints, session ownership, rate limiting.

### DB integration tests (`apps/api/src/database.integration.test.ts`)

Require `TEST_DATABASE_URL`. Skipped without a database connection. Cover:
migrations, auth flows, watchlist ownership boundaries, deduplication constraints,
wallet address normalization.

### Running tests

```sh
pnpm test                           # all unit tests (49 passing, 4 skipped)
pnpm test:db                        # DB integration (requires PostgreSQL)
pnpm test:providers:integration     # live provider calls (consumes credits)
```

---

## 16. Environment variables

See `.env.example` for the full list.

### API

| Variable            | Required                                | Notes                      |
|---------------------|-----------------------------------------|----------------------------|
| `DATABASE_URL`      | Always                                  | PostgreSQL connection string|
| `API_ACCESS_TOKEN`  | Required when any provider key is set   | Random secret              |
| `FOMO_API_KEY`      | Optional                                | Enables FOMO provider      |
| `BITQUERY_API_TOKEN`| Optional                                | Enables Bitquery/Pump.fun  |
| `HELIUS_API_KEY`    | Optional                                | Enables Solana parsed monitoring history |
| `X_API_BEARER_TOKEN`| Optional                                | Enables X identity lookup  |
| `SOLANA_RPC_URL`    | Optional                                | Server-side Solana token metadata lookup; unresolved coins remain saveable |
| `ROBINHOOD_RPC_URL` | Optional                                | Server-side Robinhood Chain RPC for ERC-20 metadata; mainnet chain ID 4663 |
| `WEB_ORIGINS`       | Recommended                             | Comma-separated CORS origins|
| `LOG_LEVEL`         | Optional (default `info`)               |                            |

### Worker

| Variable                   | Required                      | Notes                              |
|----------------------------|-------------------------------|------------------------------------|
| `DATABASE_URL`             | Always                        |                                    |
| `API_ACCESS_TOKEN`         | If any stream/sync enabled    |                                    |
| `WORKER_INGEST_TOKEN`      | If any stream/sync enabled    | Different from API_ACCESS_TOKEN    |
| `WORKER_SYNC_ENABLED`      | Optional (`true`/`false`)     | Default: false                     |
| `FOMO_STREAM_ENABLED`      | Optional                      |                                    |
| `PUMPFUN_STREAM_ENABLED`   | Optional                      |                                    |
| `PUMPPORTAL_STREAM_ENABLED`| Optional                      |                                    |
| `FOMO_STREAM_HANDLE`       | Optional                      | Override auto-detected handle      |
| `PUMPPORTAL_API_KEY`       | Required for PumpPortal stream|                                    |
| `HELIUS_API_KEY`           | Optional                      | Used by other Solana metadata/research features; not Trader overlap scanning |
| `SOLANA_RPC_URL`           | Optional                      | Overrides public Solana JSON-RPC for chain monitoring and metadata |
| `ROBINHOOD_RPC_URL`        | Optional                      | Overrides Robinhood Chain JSON-RPC; chain ID 4663 |
| `BITQUERY_API_TOKEN`       | Optional                      | Used by separate indexed provider features; not Trader overlap scanning |
| `CHAIN_MONITORING_ENABLED` | Optional (`true`/`false`)     | Default false; enables balance monitoring and Trader overlap scanning |
| `CHAIN_MONITORING_INTERVAL_MS` | Optional                  | Default 60000; 60000 ms minimum |
| `API_BASE_URL`             | Optional (default localhost)  |                                    |
| `WORKER_PORT`              | Optional (default 4001)       |                                    |

### Frontend

No secret variables. The BFF proxy forwards credentials from the API's environment.

---

## 17. Local development

```sh
# Prerequisites: Node.js 18.18+, corepack, Docker
corepack enable
corepack prepare pnpm@9.15.9 --activate
pnpm install

cp .env.example .env
# Edit .env: set DATABASE_URL and optionally provider keys

docker compose up -d postgres
pnpm db:migrate          # or pnpm db:deploy for checked-in migrations only
pnpm db:seed             # inserts one demo record (isDemo: true)

pnpm dev                 # starts web :3000, api :4000, worker :4001
```

### Quality checks

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm --filter @cti/api exec prisma validate --schema prisma/schema.prisma
pnpm --filter @cti/api exec prisma format --schema prisma/schema.prisma
```

### Add a migration

```sh
pnpm --filter @cti/api exec prisma migrate dev --name describe-your-change
```

---

## 18. Known limitations and open constraints

### Provider

| Gap                                                | Impact                                           |
|----------------------------------------------------|--------------------------------------------------|
| PumpPortal event payload schema unverified         | Decoder is tentative; promote after live test    |
| Bitquery: no cursor pagination or archive queries  | Historical depth limited to provider window      |
| Pump.fun profile discovery not implemented         | No Pump.fun-native trader search without FOMO key|
| X API optional                                     | Bio, follower count, verification status absent  |

### PnL engine

| Limitation                            | Behavior                                           |
|---------------------------------------|----------------------------------------------------|
| FIFO only                             | LIFO/AVCO not implemented                          |
| Swap events map to `other`            | Both legs must be split before ingestion           |
| No on-chain fee data                  | Fee field optional; absent = assumed 0             |

### Auth

| Limitation                            | Notes                                |
|---------------------------------------|--------------------------------------|
| `ownership-verified` not assigned     | Requires crypto-signing flow         |
| No email verification                 | Out of scope for read-only MVP       |
| No password reset                     | Out of scope for MVP                 |

### Frontend

| Limitation                            | Notes                                              |
|---------------------------------------|----------------------------------------------------|
| No test files for `@cti/web`          | Tested manually                                    |
| Live feed uses polling                | SSE endpoint not yet exposed by backend            |
| Copy-address control not implemented  | Planned                                            |
| Filter persistence across navigation  | Planned                                            |

### Infrastructure

| Limitation                    | Notes                                                   |
|-------------------------------|---------------------------------------------------------|
| No Redis                      | Rate limiting is in-memory; resets on API restart       |
| No job queue                  | Worker runs sync in a single loop; no retry queue       |
| DB integration tests skip in CI| Need live PostgreSQL                                   |
