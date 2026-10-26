# Crypto Trader Intelligence — Complete Product Specification

This document is the authoritative product definition. It describes what the
application is, the problems it solves, who uses it, every major feature, how data
flows through the system, and the definition of done for each phase of work.

Read this before building anything new. If a feature is not described here, it is
not in scope. If you disagree with something here, update this document first.

See [`ARCHITECTURE.md`](./ARCHITECTURE.md) for the technical implementation of
everything described here. See [`TASKS.md`](./TASKS.md) for current completion status.

---

## Table of contents

1. [Product overview](#1-product-overview)
2. [The problems we solve](#2-the-problems-we-solve)
3. [Target users](#3-target-users)
4. [Core data sources](#4-core-data-sources)
5. [Core user journey](#5-core-user-journey)
6. [Main application features](#6-main-application-features)
7. [Identity resolution and trust](#7-identity-resolution-and-trust)
8. [System architecture](#8-system-architecture)
9. [Complete data lifecycle](#9-complete-data-lifecycle)
10. [Security, privacy, and compliance](#10-security-privacy-and-compliance)
11. [Reliability and performance](#11-reliability-and-performance)
12. [User experience and design](#12-user-experience-and-design)
13. [MVP scope and implementation order](#13-mvp-scope-and-implementation-order)
14. [Definition of done](#14-definition-of-done)
15. [Product vision](#15-product-vision)

---

## 1. Product overview

**Crypto Trader Intelligence** is a read-only crypto analytics platform that helps
users discover, identify, analyze, and monitor successful crypto traders by connecting
their social identities on X (Twitter) with their public trading activity and wallet
data on Pump.fun and FOMO.

The core idea is simple:

> **Discover who is trading, understand how they perform, connect their social identity
> to their on-chain activity, and monitor their future trades in one place.**

The product combines five disciplines into one unified application:

| Discipline                  | What it provides                                           |
|-----------------------------|------------------------------------------------------------|
| Social identity discovery   | Find traders by X handle, platform handle, wallet address  |
| Wallet intelligence         | Inspect any public wallet's history, positions, and PnL    |
| Trading analytics           | Calculate performance from actual transaction history       |
| Historical performance      | Realized PnL, ROI, win rate, holding time, drawdown        |
| Real-time monitoring        | Live feed, alerts, watchlists for ongoing activity         |

**What this product is not:**
- Not a trading bot or copy-trading platform.
- Not a wallet-custody product.
- Not a social network.
- Not a price feed or market data terminal.

It is an intelligence and research tool that helps people make more informed decisions
about which crypto traders are worth following and monitoring.

---

## 2. The problems we solve

Crypto traders often operate across disconnected platforms. Information about traders,
wallets, social accounts, transactions, token prices, and performance is fragmented.

---

### Problem 1: Finding good traders is difficult

Users discover interesting traders through X posts, replies, communities, token
launches, and trading discussions. However, finding traders who consistently perform
well — rather than simply posting confidently — is difficult.

**Solution:** Provide trader discovery, searchable profiles, performance rankings,
filters, and leaderboards based on available trading data.

---

### Problem 2: Social identities and wallets are disconnected

A trader might share a wallet publicly, use a platform profile, or discuss tokens on X.
Connecting these identities reliably is difficult. Incorrectly linking a wallet to a
person can produce misleading and damaging conclusions.

**Solution:** Build an identity-resolution system that links X profiles, platform
accounts, and public wallet addresses when supported by evidence. Show the source and
confidence of each association, distinguish verified links from unverified claims,
and never treat a username match as definitive proof of wallet ownership.

---

### Problem 3: Historical trading performance is hard to evaluate

A trader can have a few spectacular wins while losing money across many other positions.
Transaction volume, winning trades, and social popularity alone do not establish
profitability.

**Solution:** Calculate transparent performance metrics from available transaction
history — realized PnL, unrealized PnL, return on investment, win rate, average gain
and loss, trading frequency, holding time, and drawdown where the data supports them.

Separate realized from unrealized results. Account for fees, partial sells, transfers,
missing transactions, and incomplete price history. Explicitly label estimates and
incomplete calculations.

---

### Problem 4: Tracking traders manually is time-consuming

Users may follow many traders and wallets across several platforms. Manually checking
profiles, transactions, and token positions is inefficient.

**Solution:** Provide a unified trader profile, wallet explorer, trade history,
position overview, watchlists, and a live feed of relevant trading activity.

---

### Problem 5: Important trades happen in real time

A trader may enter or exit a position while the user is away. Periodically opening
several websites makes it difficult to keep up.

**Solution:** Use supported real-time data streams and polling to detect new trades,
position changes, and relevant wallet activity. Allow users to monitor selected traders
and wallets and receive configurable alerts.

Do not promise instant detection or complete coverage unless the connected providers
actually support it.

---

### Problem 6: Data from different providers is inconsistent

Different platforms may use different identifiers, timestamps, price representations,
and definitions of a trade or position. Some providers may offer live events but
limited historical data.

**Solution:** Normalize provider data into a consistent internal model, deduplicate
events, preserve original source references, track synchronization status, and make
missing or conflicting information visible.

---

## 3. Target users

The primary users are:

- **Memecoin and Pump.fun traders** researching other traders.
- **Crypto-native users** who want to identify traders with strong historical performance.
- **Researchers** analyzing trading behavior and wallet activity.
- **X users** who discover trading opportunities through social communities.
- **Portfolio observers** who want to monitor selected public wallets.
- **Analysts** who want to compare traders across historical and real-time activity.

The product should serve both:
- **Beginners** who need clear summaries and guided workflows.
- **Advanced users** who want detailed transaction-level evidence and raw data.

---

## 4. Core data sources

### X (Twitter)

Use X to discover and display social profiles, usernames, public posts, and other
permitted public identity information.

Potential use cases:
- Find traders discussed in the crypto community.
- Display social links on trader profiles.
- Connect publicly disclosed wallet addresses to profiles.
- Provide relevant social context for trading activity.

Do not assume unrestricted access to X data. Implement against currently available
APIs or authorized providers, respecting access limits and platform terms. X API
requires `X_API_BEARER_TOKEN`; without it, metadata already supplied by the trading
platform (handle, avatar) is returned and X-only fields remain absent.

### Pump.fun

Use available Pump.fun data providers to retrieve supported profile information,
wallet addresses, token activity, trades, and historical data.

**Current implementation:** Pump.fun does not publish a supported hosted data API.
Bitquery is used as a third-party indexed provider
(`https://streaming.bitquery.io/graphql`). Bitquery provides historical wallet/token
trades but does not provide profile discovery or current position snapshots.

### FOMO

Integrate the FOMO API (`https://api.fomoapi.family`) to retrieve available user,
wallet, trading, and performance information.

**Current implementation:** The FOMO adapter supports search, profile lookup, dossier,
positions, historical swaps, wallet history/resolution, leaderboard, alerts, and the
alerts WebSocket stream. See [`ARCHITECTURE.md § 10`](./ARCHITECTURE.md) for the full
endpoint list and credit costs.

### PumpPortal (real-time streaming)

Use the PumpPortal WebSocket (`wss://pumpportal.fun/api/data?api-key=…`) for live
trading events.

**Important:** PumpPortal documents subscription method names but not a stable event
payload schema. The payload decoder is **labeled unverified** until checked against
a live funded connection (~0.02 SOL required for trade streams).

---

### Provider principle

Treat each data provider as an **adapter**. The product must not depend on
undocumented endpoints or assume that one provider supplies every feature.

Before implementing any provider:
1. Verify current documentation and endpoint structure.
2. Confirm authentication requirements.
3. Confirm pricing and rate limits.
4. Confirm historical coverage.
5. Confirm commercial-use restrictions.

---

## 5. Core user journey

The product is **watchlist-centric**. Users build a personal watchlist of traders and
wallets they want to follow. The application then fetches data for those entries,
monitors their activity, and notifies users of relevant events.

```
1. Sign in
   → Login with X (OAuth) or email + password

2. Build your watchlist
   → Add a FOMO username → select "FOMO" as the app
   → Add a Pump.fun username → select "Pump.fun" as the app
   → Add a wallet address → give it a custom label

3. Application fetches data for each entry
   → FOMO entries: profile + trades from FOMO API
   → Pump.fun entries: profile + trades from Pump.fun + Bitquery
   → Wallet entries: trade history from connected providers

4. View trader and wallet profiles
   → Examine performance, trading history, current positions
   → Identity links are shown with evidence and confidence

5. Create combo watchlists
   → Group multiple watchlist entries into a combo list
   → Choose trigger: ALL entries must hold a coin, or ANY entry holds it
   → Choose mode: Follow (notify me) or Avoid (warn me not to buy)

6. Background worker monitors live activity
   → Streams or polls supported providers for watched entries

7. Receive alerts
   → Individual watchlist alerts (buy/sell on a watched entry)
   → Combo watchlist alerts (threshold met across grouped entries)

8. Return to dashboard
   → Review new activity, updated performance, and unread alerts
```

At every stage, the application should clearly distinguish:
- **Observed facts** — raw data from a provider.
- **Calculated metrics** — derived from observed facts using a documented method.
- **Estimates** — calculated with incomplete data, labeled as such.
- **Unknown** — data that cannot be established at all.

---

## 6. Main application features

### A. Overview Dashboard

Display a concise summary of the user's research activity.

**Must show:**
- Number of tracked traders and wallets.
- Recent trades from watched accounts.
- Recently discovered traders.
- Top performers over configurable periods (only when sufficient data exists).
- Recent alerts.
- Data synchronization and provider status.

**Must not show:**
- Unsupported statistics.
- Misleading performance rankings.
- Fabricated portfolio totals.

---

### B. Discover / Lookup

A lookup interface for viewing individual traders or wallets directly.

**Note:** Bulk search and X-handle-based trader discovery are removed from the primary
flow. Users build their watchlist by directly entering known usernames or wallet
addresses. The lookup page serves as a research tool for inspecting a specific entry
before adding it to a watchlist.

**Accepted lookup inputs:**
- FOMO username (with platform selector set to "FOMO").
- Pump.fun username (with platform selector set to "Pump.fun").
- Wallet address (Solana base58 or EVM 0x hex).

**Display per result:**
- Display name, username, avatar (from the selected platform).
- Associated wallets (with chain and normalized address).
- X handle if reported by the platform.
- Identity evidence: source, type, confidence, observation timestamp.
- Link to full trader profile.
- "Add to watchlist" button.

**Empty and error states:**
- No results: clear "not found" message, not an error screen.
- Provider unconfigured: setup instruction state.
- Provider error: surfaced as a distinct state from "not found".

---

### C. Trader Profiles

Every trader has a detailed profile page.

**Must display:**
- Display name, username, and social links.
- Associated platform profiles.
- Associated wallet addresses.
- Identity-link evidence and verification status.
- Historical performance charts.
- Realized and unrealized PnL.
- ROI and win rate.
- Trade history (paginated).
- Current positions (when available from provider).
- Recent activity timeline.
- Watchlist and alert controls.
- Data coverage percentage and last-updated timestamps.

**PnL display rules:**
- Precise number only when `dataQuality.completeness === 'complete'`.
- Partial results show the value with a data-quality warning and the issue list.
- `null` values show "—" (not "0").
- FIFO methodology statement always visible.

**Transaction inspection:** Users must be able to inspect the individual transactions
behind every metric. Summary numbers alone are not sufficient.

---

### D. Wallet Explorer

View any supported public wallet address.

**`/wallets` — list view:**
- All wallets in the database.
- Chain, normalized address.
- Linked trader profile (if resolved).

**`/wallets/:address` — detail view:**
- Chain and normalized address.
- Copy-address button.
- Block explorer link (Solscan for Solana, Etherscan for EVM — only when chain is known).
- Known profile associations with evidence.
- Historical trades (paginated).
- Token positions (current holdings snapshot).
- Recent activity timeline.
- Realized and unrealized PnL.
- Data completeness and sync status.

A wallet must remain independently viewable even when its social owner is unknown.

---

### E. Trade History

A normalized, searchable, server-paginated trade table.

**Columns:**
- Timestamp (user's local timezone).
- Trader.
- Wallet.
- Platform.
- Token.
- Side (buy / sell / transfer / other).
- Token quantity.
- Execution price.
- Transaction value in USD.
- Fees (where available).
- Transaction signature / provider reference.
- Data source.

**Filters:**
- Trader handle.
- Wallet address.
- Token address.
- Side (buy, sell).
- Platform.
- Date range.

**Behavior:**
- Cursor-based pagination.
- Filters preserved across pages.
- Each row links to the wallet, trader, token, or transaction explorer.
- Max 100 results per page.

---

### F. Positions and PnL Analytics

Transparent position and performance calculations.

**Per position:**
- Token address and symbol.
- Quantity held.
- Current price (with source and freshness indicator).
- Market value (if current price available and fresh).
- Cost basis (if known).
- Unrealized PnL (if cost basis and current price both available and fresh).
- Realized PnL (accumulated from closed positions).
- Data quality badge.

**Supported metrics:**
- Realized PnL.
- Unrealized PnL.
- ROI (return on investment).
- Win rate.
- Average winning trade.
- Average losing trade.
- Holding duration.
- Position history.
- Performance over configurable periods.

**Rules:**
- Precise decimal arithmetic (no IEEE 754 floats).
- Methodology for cost basis, partial exits, fees, transfers, and prices is documented.
- Transfers are not counted as purchases or sales without evidence.
- Gross trading volume is not treated as profit.
- If historical data, cost basis, or current prices are missing, the calculation is
  labeled `partial`, `estimated`, or `unavailable`. Never silently zero out unknowns.
- Stale prices (older than 24h by default) trigger a warning.

---

### G. Live Activity Feed

Newly observed trading activity from supported providers.

**Per event:**
- Trader or wallet.
- Token.
- Side (buy / sell).
- Transaction value in USD.
- Event timestamp.
- Detection timestamp.
- Source (FOMO stream, PumpPortal, Bitquery, polled).
- Transaction link.

**Provider status labels visible in the feed:**
- `live` — stream connected and receiving events.
- `delayed` — polling fallback active.
- `waiting-for-credentials` — provider key not configured.
- `waiting-for-watchlist` — no trader to subscribe to.
- `reconnecting` — backoff in progress.

Background connections must:
- Reconnect automatically after interruptions.
- Handle duplicate events (deduplicate by `externalId`).
- Persist events before marking them as processed.
- Never present a lost connection as ongoing activity.

---

### H. Watchlists

Private to the authenticated user. Multiple named watchlists are supported.

#### Watchlist entry types

Users add entries manually. Each entry has one of three types:

| Type | How to add | What the system does |
|------|-----------|----------------------|
| **FOMO username** | Enter handle, select "FOMO" | Fetches profile + trades from FOMO API |
| **Pump.fun username** | Enter handle, select "Pump.fun" | Fetches profile + trades from Pump.fun + Bitquery |
| **Wallet address** | Enter Solana/EVM address + custom label | Fetches trade history from connected providers |

For wallet entries the user supplies their own label (e.g. "Whale #1", "Team wallet").
The label is stored per entry and used throughout the UI.

**Per entry (all types):**
- Entry type badge (FOMO / Pump.fun / Wallet).
- Display name or user-supplied label.
- Avatar (from platform, when available).
- Notes: user-supplied free text.
- Alert preferences: buy toggle, sell toggle, minimum USD value.
- Recent activity preview.
- Last fetched / sync status.

**Actions:**
- Add entry (opens a form: type selector → handle/address input → label for wallets).
- Edit entry label, notes, and alert preferences.
- Remove entry (with confirmation).
- Open full profile or wallet detail in one click.
- Mark entry as stale or unresolvable.

**Authorization:** A user can never view or modify another user's watchlist.
The `userId` ownership check is applied at every query level, not just at the URL level.

---

#### Combo watchlists

A combo watchlist groups multiple regular watchlist entries and applies a collective
alert rule across the group.

**Creating a combo watchlist:**
1. Name the combo (e.g. "Top 5 — follow signal", "Insiders — avoid signal").
2. Select member entries from the user's existing watchlist entries.
3. Choose the **trigger condition**:
   - `ALL` — alert only when every member of the group holds or buys the same coin.
   - `ANY` — alert as soon as any single member holds or buys the coin.
4. Choose the **alert mode**:
   - `Follow` — this group signals opportunity: notify me.
   - `Avoid` — this group signals a trap: warn me NOT to buy this coin.

**Alert display for combo lists:**
- Combo name + mode badge (Follow / Avoid).
- Which members triggered the alert.
- The coin in question.
- Timestamp of the first and most recent member signals.
- Count of members currently holding the coin vs. total group size.

**Rules:**
- A combo watchlist references entries; it does not duplicate them.
- Removing an entry from the main watchlist also removes it from all combo lists.
- Combo alerts are deduplicated: one alert per (userId, comboId, tokenAddress, day).

---

### I. Alerts and Notifications

Configurable in-app alerts for individual watchlist entries and combo watchlists.

#### Individual entry alerts

**Supported trigger types:**
- Watched wallet buys a token.
- Watched wallet sells a token.
- Watched trader (FOMO or Pump.fun) makes a new trade.
- A position changes materially.
- A data source becomes unavailable.

**Alert rules:**
- Per-entry alert preferences (buy / sell toggles, minimum USD value).
- Alerts are deduplicated by `(userId, sourceEventId)` — reconnects never produce
  duplicate alerts.
- An alert is only created **after** the underlying trade is persisted.

#### Combo watchlist alerts

**Trigger types:**
- `ALL` condition met: every member of the combo holds/buys the same coin.
- `ANY` condition met: at least one member of the combo holds/buys a coin.

**Alert mode:**
- `Follow` mode: alert notifies user of a potential opportunity.
- `Avoid` mode: alert warns user not to buy the coin.

**Per combo alert:**
- Combo list name + Follow / Avoid badge.
- Coin that triggered the alert.
- Which members are currently holding / have bought it.
- Member count: X of N members triggered.
- Timestamp of first and most recent member signal.

**Deduplication:** One combo alert per `(userId, comboId, tokenAddress, day)`.

#### Delivery

- In-app only (current implementation).
- Email, Telegram, and push delivery are designed for but not yet implemented.
  The schema and alert model support adding these without rearchitecting the system.

**Alert display:**
- Unread count in the navigation.
- Per-alert read/unread state.
- Each alert links to the underlying event, trader, or wallet.

---

### J. Leaderboards and Comparisons

Compare traders over defined periods.

**Filters:**
- Time range (7d, 30d, all-time).
- Platform (FOMO, pumpfun, all).

**Per row:**
- Rank.
- Trader handle and avatar.
- Trade count.
- Win rate.
- Realized PnL (with methodology note).
- Data coverage indicator.
- Evaluation period and sample size.

**Rules:**
- Rankings must use a consistent calculation method.
- Evaluation period, trade count, and data coverage are always displayed next to metrics.
- Rankings based only on raw profit are avoided when starting capital or transaction
  coverage are unknown.
- A trader is never claimed "consistently profitable" based on a small sample.

---

### K. Settings and Data Management

**Sections:**
- Account info: email, X account (if linked), registration date.
- Change password (email accounts).
- **Sign in with X:** Connect or disconnect X OAuth. Required to log in with X.
- Auth UI: sign in / register if not authenticated. Options: email+password or "Sign in with X".
- Provider health: configured / unconfigured / degraded per provider.
- Sync status: last sync time, sync run history, current sync state.
- Alert preferences: global alert settings.
- Data refresh settings.
- Setup instructions: what credentials are needed and where to get them.

**Rules:**
- API secret values are never shown — only their configured/not-configured status.
- Credentials remain server-side.
- X OAuth tokens are stored server-side only; the UI never receives the access token.

---

## 7. Identity resolution and trust

Identity resolution is a **central feature**, not a simple username lookup.

The same person may use different usernames across X, Pump.fun, and FOMO.
Different people may have similar names. Wallets may be shared or managed by
automated systems.

### Evidence model

For every identity association, store:

| Field               | Description                                                  |
|---------------------|--------------------------------------------------------------|
| Entities linked     | Which profile and which X handle / wallet                    |
| Source              | Where this association was observed (e.g. `fomo-profile`)    |
| Evidence URL        | Source URL where permitted                                   |
| Verification method | How it was established                                       |
| Confidence          | Decimal 0–1                                                  |
| First observed      | Timestamp when evidence was first seen                       |
| Last checked        | Timestamp when evidence was last verified                    |

### Evidence status taxonomy

| Status                  | When it is assigned                                              |
|-------------------------|------------------------------------------------------------------|
| `platform-linked`       | Provider explicitly maps the platform handle to this X handle    |
| `cross-linked`          | Two independent provider records point to the same handle        |
| `user-submitted`        | User asserted the link without proof                             |
| `publicly-disclosed`    | Trader publicly posted their wallet address on X                 |
| `ownership-verified`    | **Reserved.** Valid cryptographic ownership proof obtained.      |
| `unverified`            | Handle appears in provider data; confidence is low               |
| `conflicting`           | Multiple sources disagree about the association                  |

### Hard rules

- **Exact normalized match only.** Display-name or pattern similarity is never used
  to merge identities.
- **Conflicting evidence is preserved.** Multiple rows from different sources are all
  returned, never silently merged.
- **`ownership-verified` is never assigned without a real cryptographic proof flow.**
  This flow is not implemented in the current MVP.
- **Wallets may be shared.** A wallet appearing in a provider's response for a trader
  does not prove exclusive ownership.
- **A signed message demonstrates control at signing time.** It does not establish
  legal identity.

---

## 8. System architecture

TypeScript monorepo with pnpm workspaces.

```
apps/
  web/     — Next.js, React, TypeScript, Tailwind CSS
  api/     — Node.js, Fastify REST API
  worker/  — Long-running background process
packages/
  shared/  — Shared types, schemas, validation, PnL engine
  config/  — Shared TypeScript configuration
```

**Infrastructure:**
- PostgreSQL for persistent storage (Docker Compose for local development).
- Prisma for type-safe database access and migrations.
- Vitest for unit and integration testing.
- ESLint and Prettier for code quality.

**Adapter pattern:** X, FOMO, Bitquery/Pump.fun, and PumpPortal are each separate
adapter modules. The internal data model is provider-neutral. Adding or replacing a
provider does not require rewriting the rest of the application.

**Worker separation:** The background worker communicates with the database and
providers without requiring a browser session. It calls the internal API for all
database writes and never holds an open browser connection.

### Suggested data entities

The schema is organized around:

| Entity             | Purpose                                                         |
|--------------------|-----------------------------------------------------------------|
| User               | Registered account                                              |
| SocialAccount      | X profile linked to a user or trader                            |
| TraderProfile      | Platform-specific trader presence (FOMO, pumpfun)               |
| Wallet             | Normalized chain + address                                      |
| IdentityEvidence   | Typed, sourced link between a TraderProfile and an X handle      |
| Token              | Token contract/mint address and metadata                        |
| Trade              | Normalized, deduplicated trade record                           |
| PositionSnapshot   | Holdings at a point in time                                     |
| PriceSnapshot      | USD price with source and timestamp                             |
| WatchlistEntry     | User-owned trader or wallet entry                               |
| AlertPreference    | Per-entry alert configuration                                   |
| Alert              | Deduplicated in-app notification                                |
| ProviderSyncRun    | Background sync attempt record                                  |
| IngestionEvent     | Append-only log of raw provider events                          |

Choose indexes based on real query patterns: wallet address, token address,
timestamp, trader handle, and normalized X handle are all indexed.

---

## 9. Complete data lifecycle

Every piece of information flows through this lifecycle:

```
Discover → Ingest → Normalize → Resolve Identity → Enrich →
Calculate → Store → Serve → Monitor → Alert → Update
```

| Stage            | What happens                                                          |
|------------------|-----------------------------------------------------------------------|
| **Discover**     | User searches for a trader, wallet, or token                          |
| **Ingest**       | Backend requests information from relevant providers                  |
| **Normalize**    | Provider-specific responses mapped into shared schemas                |
| **Resolve**      | Identity relationships evaluated and recorded with evidence           |
| **Enrich**       | Trades associated with tokens, wallets, and available price data      |
| **Calculate**    | Analytics service computes metrics using documented FIFO method       |
| **Store**        | Raw refs, normalized records, snapshots, and sync state persisted     |
| **Serve**        | API exposes validated data to frontend                                |
| **Monitor**      | Background workers consume streaming events or poll providers         |
| **Alert**        | Configured rules evaluate new events and create deduplicated alerts   |
| **Update**       | Profiles, positions, charts, and summaries refreshed on new data      |

The system must support: retries, reconnects, rate limits, backfills, and full
recovery after restart.

---

## 10. Security, privacy, and compliance

This is a read-only analytics product.

**Must never:**
- Request users' wallet seed phrases or private keys.
- Sign transactions or execute trades.
- Expose API keys, database credentials, or service-role secrets to the frontend.
- Present inferred identities as established facts.
- Expose private information about people behind public wallets.

**Must:**
- Validate and authorize every API request.
- Apply rate limits to expensive endpoints.
- Respect provider terms, licensing, and rate limits.
- Collect only necessary user data.
- Protect watchlists and account-specific settings with ownership checks.
- Use clear disclaimers for incomplete data and uncertain performance.

If authentication is enabled:
- Enforce ownership checks for user-specific resources.
- Protect alert settings and watchlist entries by `userId`.
- Use HttpOnly, SameSite cookies.
- Apply CSRF protection on all mutations.

---

## 11. Reliability and performance

**Database:**
- Indexes on wallet address, token address, timestamp, trader handle, normalized
  X handle.
- Cursor-based pagination on all large lists.
- `NUMERIC` columns for all financial data.

**Deduplication:**
- Trades deduplicated by `externalId` and `(chain, transactionId, eventIndex)`.
- Alerts deduplicated by `(userId, sourceEventId)`.
- Re-ingesting the same event produces no duplicates.

**Fault tolerance:**
- Provider failures are caught, logged, and returned as explicit status values
  (not silently dropped).
- Bounded exponential backoff with jitter on all provider retries and reconnects.
- Provider health and last-successful-sync timestamps tracked and visible in the UI.
- Worker restarts resume from the last persisted cursor.
- Missing provider fields never erase existing profile data.
- Empty provider responses never delete prior snapshots.

**Frontend:**
- Skeleton loading states on all data-fetching views.
- Timestamps displayed in the user's local timezone.
- Stale data indicators when provider sync is overdue.
- No blocking fetches from the UI on lengthy historical backfills.

---

## 12. User experience and design

**Visual language:** Clean, dark-first, data-dense interface inspired by professional
analytics tools and trading terminals. Green for positive PnL, red for negative PnL,
neutral for unknown or unavailable data.

**Design priorities:**
- Clear information hierarchy — most important question always easy to answer.
- Readable charts and tables.
- Fast search, keyboard-accessible.
- Consistent terminology throughout.
- Responsive layouts (desktop-first, mobile-capable).
- Useful states for loading, empty, error, and stale data.
- Animations that add clarity, not noise.

**The most important question a user should always be able to answer easily:**

> *"Who is this trader, how have they performed, what are they holding or trading,
> and what are they doing now?"*

**Principle of progressive disclosure:**
- Show concise summaries on the dashboard and list views.
- Provide transaction-level detail when users click in to investigate.
- Do not overwhelm users with every available metric on the main dashboard.

**Animation guidelines (current implementation):**
- Entrance animations on page navigation (`pageSlideIn`, `fadeInUp`).
- Staggered card animations via `--idx` CSS variable.
- Shimmer skeleton rows while loading.
- Sonar/radar pulsing effect on the Discover page.
- No JavaScript animation libraries — all animations via CSS `@keyframes` and
  CSS custom properties.

---

## 13. MVP scope and implementation order

Build in incremental, testable phases. Each phase should be usable before the next
begins.

### Phase 1 — Foundation ✅ Complete

- Monorepo setup (pnpm workspaces, TypeScript, ESLint, Prettier).
- PostgreSQL + Prisma schema + migrations.
- Environment variables, `.env.example`, Docker Compose.
- Shared types and validation schemas (`@cti/shared`).
- Basic dashboard and API health checks.
- README and development scripts.

### Phase 2 — Data Integrations ✅ Complete

- Verify FOMO API documentation and implement all supported endpoints.
- Implement Bitquery adapter for Pump.fun historical trades.
- Implement PumpPortal WebSocket stream adapter.
- Normalize and deduplicate provider responses.
- Add synchronization state (`ProviderSyncRun`) and error handling.
- Background worker with opt-in streams and sync loop.
- Retry logic with bounded exponential backoff.

### Phase 3 — Trader and Wallet Intelligence ✅ Complete

- X handle → trader profile identity resolution service.
- Identity evidence system with typed statuses.
- Trader profiles API (`/api/v1/traders/:id`, trades, positions, performance).
- Wallet explorer API (`/api/v1/wallets/:chain/:address`).
- Normalized trade ingestion with side classification and deduplication.
- Trade history API with pagination and filters.

### Phase 4 — Analytics ✅ Complete

- FIFO PnL engine (pure module, decimal.js, data-quality reporting).
- Realized PnL, unrealized PnL, ROI, win rate, cost basis.
- Data quality issue taxonomy and methodology string.
- Unit tests for all 10 PnL calculation scenarios.
- Performance endpoint (`/api/v1/traders/:id/performance`).

### Phase 5 — Live Monitoring ✅ Partially complete

- Persistent WebSocket connections to FOMO and PumpPortal (done).
- Event persistence, reconnection, retries, and deduplication (done).
- Alert creation and deduplication (done).
- Alert API endpoints: list, mark-read (done).
- Watchlist CRUD with ownership enforcement (done).
- Alert preferences per watchlist entry (done).
- Live activity feed page (done — polling; SSE not yet wired).
- ⬜ Backend SSE endpoint for push events to frontend.
- ⬜ Copy-address control in wallet views.

### Phase 6 — Production Readiness 🔶 In progress

- Authentication with Argon2id + database-backed sessions (done).
- CSRF protection on mutations (done).
- Rate limiting on API (done).
- Log redaction for credentials (done).
- DB integration tests (done; require live PostgreSQL to run).
- ⬜ Frontend unit/integration tests.
- ⬜ Deployment configuration (Docker, CI/CD).
- ⬜ Performance monitoring and alerting.
- ⬜ PumpPortal event payload schema verification against live connection.
- ⬜ Bitquery cursor pagination and archive dataset support.

---

## 14. Definition of done

The product is not complete merely because the screens look convincing.

### A functional MVP requires:

A user must be able to:
1. Search for a **real** trader or wallet.
2. Retrieve data from a **working** provider (not a mock).
3. Inspect the underlying individual trades behind any metric.
4. Understand the available identity evidence (source, type, confidence).
5. View defensible performance metrics with their data-quality status.
6. Add the account to a watchlist.
7. Receive an alert from a **real** supported event.

### Hard rules

| Rule | Status |
|------|--------|
| No fabricated API responses presented as live data | ✅ Enforced |
| No mock integration presented as a working integration | ✅ Enforced |
| No unsupported claims of complete historical coverage | ✅ Enforced — `dataMode` field on every trade |
| No invented wallet ownership | ✅ Enforced — evidence types explicitly typed |
| No untested PnL formulas | ✅ All 10 scenarios have unit tests |
| No secrets in client-side code | ✅ Enforced — BFF proxy, no `NEXT_PUBLIC_*` secrets |
| No silent failures when providers are unavailable | ✅ Enforced — explicit `unconfigured` / `provider_error` status |

Mocks may be used for UI development, but they must be clearly labeled and
replaceable with real integrations. The seed database record has `isDemo: true`
and a `DEMO ONLY` label — it is never returned alongside real trader data as
if it were live.

---

## 15. Product vision

Crypto Trader Intelligence aims to turn fragmented social and on-chain trading
information into an understandable, traceable, and continuously updated research
workflow.

It helps users move from seeing a trader mentioned on social media to:

1. Understanding the evidence behind their identity.
2. Evaluating their historical performance.
3. Monitoring their public activity.
4. Organizing the traders worth watching.

**The product should not:**
- Tell users whom to blindly copy.
- Promise profitable trades.
- Present uncertain data as established fact.

**The product should:**
- Give users better data.
- Provide transparent, auditable analytics.
- Make the data-quality of every calculation visible.
- Support users in performing their own research.

---

> **Product principle:**
>
> *Discover the trader. Verify the connection. Understand the performance.*
> *Monitor the activity. Make your own decision.*
