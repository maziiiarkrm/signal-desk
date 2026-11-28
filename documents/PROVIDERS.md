# Providers and notifications

[← Back to the README](../README.md)

SignalDesk uses different providers for **profile discovery**, **balance
checks**, **live activity**, and **notifications**. A working key for one
capability does not automatically enable the others.

## Contents

- [Environment and credentials](#environment-and-credentials)
- [PumpFomo: Trader search and coin metadata](#pumpfomo-trader-search-and-coin-metadata)
- [RPC: holding-based alerts and wallet research](#rpc-holding-based-alerts-and-wallet-research)
- [Trader overlap monitoring](#trader-overlap-monitoring)
- [PumpDev: live Pump.fun activity](#pumpdev-live-pumpfun-activity)
- [Email and Telegram](#email-and-telegram)
- [Optional and legacy integrations](#optional-and-legacy-integrations)
- [Verification](#verification)
- [Troubleshooting](#troubleshooting)

## Environment and credentials

Keep settings in the root `.env`. The API and worker load this file; the web
app forwards requests through its same-origin `/backend/*` proxy.

- Set `API_ACCESS_TOKEN` before enabling provider credentials or custom RPCs.
- Use a **different** `WORKER_INGEST_TOKEN` for worker ingestion and delivery.
- Keep `API_INTERNAL_URL` pointed at the API service; the local default is
  `http://127.0.0.1:4000`.
- Set `WEB_ORIGINS` to the browser origins you actually use.
- Restart services after editing environment variables.
- Never expose credentials in screenshots, Git, or browser bundles.

X OAuth settings are described in [the README](../README.md#x-sign-in).
`X_API_BEARER_TOKEN` is an optional public-data credential, **not** an X
sign-in credential. Consult X's current pricing before enabling lookups.

## PumpFomo: Trader search and coin metadata

### Setup

1. Sign in at [pumpfomo.com](https://pumpfomo.com/signin).
2. Create a key with **`read:fomo`** and **`read:pump`** scopes.
3. Add it as `PUMPFOMO_API_KEY` in `.env` and restart the API.

This is an **unofficial third-party provider**. Its key is separate from both
`FOMO_API_KEY` and the approved official `PUMP_API_KEY`.

### Requests used by Lookup

Base URL: `https://api.pumpfomo.com`. Authentication is a server-side
`Authorization: Bearer …` header.

| Capability | Endpoint | Input |
| --- | --- | --- |
| FOMO Trader search | `GET /v1/fomo/search?q=…` | Handle or name; up to 30 characters. |
| FOMO profile | `GET /v1/fomo/users/{handle}` | Handle, not a profile UUID. |
| Pump.fun Trader search | `GET /v1/pump/search/users?q=…` | Username or wallet search; up to 64 characters. |
| Pump.fun profile | `GET /v1/pump/users/{id}` | Returned user ID or wallet address. |
| Solana coin metadata | `GET /v1/pump/coins/{mint}` | Valid mint address. |

Search results are filtered for relevance. An exact handle returns only the
matching Trader; broader searches retain relevant name/handle matches.
Solana wallet matches preserve case; EVM wallet matches ignore hex case.

Profile details are loaded only when the user requests them. Lookup does not
automatically fetch portfolios, trade history, dossiers, or reverse-wallet
reveals.

### Credits and pacing

The live public `/v1/plans` response checked on **November 4, 2026** advertised
the following free allowance:

| Limit | Value at that check |
| --- | --- |
| Credits | 2,500 per 30 days |
| Request rate | 2 requests/second |
| FOMO search/profile cost | 2 credits per documented call |
| Pump.fun search/profile/coin cost | 1 credit per documented call |

Marketing pages have shown different quotas. **Confirm your dashboard or the
current plans endpoint** rather than treating these values as permanent.

The API spaces request starts by at least 500 ms across both search platforms
and coin lookup. It bounds the queue and does not automatically retry failed
requests or upgrade plans. This limiter is in-process: multiple API instances
using one key share the upstream quota, not the local limiter.

### Coin logos

- Returned mints are checked before metadata is accepted.
- Successful coin metadata is cached for 10 minutes; misses/errors for 1 minute.
- Concurrent lookup/save requests for a coin share the same metadata request.
- Provider failures fall back to existing RPC metadata reads.
- Image URLs are saved, not downloaded image bytes. Off-chain metadata URIs
  are not fetched by this adapter.
- `ipfs.io` and `cf-ipfs.com` image URLs use the same content address through
  `gateway.pinata.cloud`; native `ipfs://` URIs are normalized too.
- Missing, unsafe, or broken images use a fallback icon.

New event snapshots include coin images for history and HTML email. Older
events or saves with no image metadata remain valid but may show a fallback.
Watchlist does not have a manual refresh button or bulk-fetch logos on page
load. The owner-scoped metadata refresh API remains available.

## RPC: holding-based alerts and wallet research

### Enable balance checks

```env
CHAIN_MONITORING_ENABLED=true
CHAIN_MONITORING_INTERVAL_MS=60000
```

Restart the worker. The minimum polling interval is one minute.

The worker evaluates saved rules using fresh token-balance observations.
It does not require a trade-history provider to decide whether a holder owns
a selected coin.

| Setting | Purpose |
| --- | --- |
| `SOLANA_RPC_URL` | Override the Solana balance/metadata RPC. |
| `ROBINHOOD_RPC_URL` | Override the Robinhood Chain RPC. |
| `HELIUS_API_KEY` | Add Solana market metadata and parsed swap data. |
| `BITQUERY_API_TOKEN` | Add supported indexed trade data. |

MVP worker balance monitoring and the production Wallet Explorer can use
public RPC endpoints. These can rate-limit or become unavailable. Configure
`SOLANA_RPC_URL` and `ROBINHOOD_RPC_URL` (or `HELIUS_API_KEY` for the Solana
Explorer) for dedicated endpoints when needed. A public Robinhood RPC reports
native balance; arbitrary ERC-20 enumeration still requires an indexed endpoint.

### Wallet Explorer behavior

- Solana metadata can come from Helius DAS, Metaplex, or Token-2022 metadata.
- Robinhood ERC-20 reads verify mainnet chain ID **4663**.
- Arbitrary Robinhood token enumeration needs an indexed endpoint supporting
  `alchemy_getTokenBalances`; a public RPC may return only native balance data.
- Native spot valuations use available Helius data or Coinbase references.
- Robinhood stock-token estimates use address-matched asset/quote data and
  the token multiplier.
- Unknown prices stay unknown. Partial coverage does not imply a complete
  valuation, and estimates do not account for sell-side slippage.

### Trader overlap monitoring

Trader overlap alerts scan saved Trader wallets directly. Enable
`CHAIN_MONITORING_ENABLED=true`; both RPC URLs default to their public mainnet
endpoints, but dedicated standard JSON-RPC endpoints are recommended for
reliability. Trader overlap monitoring does **not** call Helius or Bitquery and
does not need either credential. Those integrations remain available to other,
separate product capabilities.

| Chain | Standard JSON-RPC methods used | Coverage requirements |
| --- | --- | --- |
| Solana | `getTokenAccountsByOwner`, `getSignaturesForAddress`, `getTransaction`, `getBlock` | Parsed SPL and Token-2022 account data; transaction history for the wallet and discovered token accounts. V0 transactions are requested. |
| Robinhood Chain (chain ID 4663 / `0x1237`) | `eth_chainId`, `eth_getBlockByNumber`, `eth_getLogs`, `eth_getTransactionReceipt`, `eth_getTransactionByHash`, `eth_call` | Finalized blocks, address-filtered ERC-20 transfer logs, receipt/transaction lookup, `balanceOf`, and token metadata calls. Historical backfill needs archive-capable log access. |

Both scanners page history and persist cursors so polling resumes after restarts.
The Robinhood scanner bounds each history window and reduces the range when a
provider rejects a large request; slow archive scans can therefore take many
poll cycles. RPC providers differ in retention, rate limits, transaction
version support, and log-range caps. Missing/pruned Solana transactions or
unsupported archive history leave provenance unverified; they must not be
treated as evidence that a prior holding disappeared. A scan failure does not
submit a zero balance. Loss notifications are held until a rule's initial
coverage is complete and its wallet observations are fresh. Positive holdings
can qualify during the initial scan.

Known permanent Solana history gaps (cleaned-up blocks, skipped/archive-missing
slots, transaction history disabled by the node, or an unsupported transaction
version) are recorded as unverified and skipped so other readable activity can
be processed. A signature-page history error leaves that stream incomplete and
is retried; transient errors such as an unhealthy node, unavailable recent
block, rate limit, or unreachable archive fail the scan so its cursor is not
accepted.

Only SPL and Token-2022 fungible balances and ERC-20 balances are included;
native SOL/ETH and NFTs are excluded. Robinhood has no general token-enumeration
method in standard JSON-RPC, so the scanner discovers ERC-20 contracts from
transfer logs and continues checking indexed token candidates. Tokens with no
discoverable transfer history cannot be found through a balance call alone.

Acquisition lots are reconstructed in FIFO order from indexed net token
movements. Recognized Jupiter swap output on Solana and supported direct pool
swap output on Robinhood Chain can be labeled **buy**. Plain recognized inbound
token transfers are **transfer**. Other deposits, unrecognized programs, and
incomplete history are **unknown**. Unknown holdings deliberately qualify for
Buy-only, Transfer-only, and Any rules, and notices identify them. Outgoing
transfers and sales consume the oldest lots; the same Trader counts once per
token/chain regardless of wallet count.

Metadata is optional enrichment, not a monitoring dependency. Solana names and
symbols use PumpFomo when configured and otherwise direct Metaplex/Token-2022
RPC; Robinhood uses ERC-20 name/symbol calls and an optional public asset
catalog for logos. Failed metadata lookup falls back to the token address and
the app's generic icon. No off-chain token URI is fetched by this feature.

## PumpDev: live Pump.fun activity

### Setup

Get an optional free **WebSocket data-feed key** from
[pumpdev.io/my-account](https://pumpdev.io/my-account) → **Get free WS key**.

```env
PUMPDEV_STREAM_ENABLED=true
PUMPDEV_WS_URL=wss://pumpdev.io/ws
PUMPDEV_API_KEY=
```

Leave the key empty for anonymous access, or paste the free data-feed key.
Restart the API and worker. The key is sent in an authentication message,
not appended to the URL.

No trading wallet, private key, funding, or transaction signing is needed.

### Free-tier limits

| Access | Combined wallet/token slots | Trade messages/month |
| --- | --- | --- |
| No key | 5 | 10,000 |
| Free key | 25 | 50,000 |

These are provider-published limits and may change. The MVP caps subscriptions
at 25 even with a higher-tier key. Launch subscriptions do not consume the
combined wallet/token pool.

- Targets are deduplicated across workspaces.
- Saved Solana wallets are prioritized before saved token mints.
- Omitted targets are reported rather than presented as fully monitored.
- Use one worker connection per IP on these tiers.
- Bursts are handled by a bounded ingestion queue; this is not a lossless
  market archive.

Worker `/health` exposes:

| Field | Meaning |
| --- | --- |
| `pumpdev` | Connection, authentication, upstream, or quota status. |
| `pumpdevSubscriptions.limit` | Current subscription budget. |
| `pumpdevSubscriptions.wallets` | Acknowledged wallet subscriptions. |
| `pumpdevSubscriptions.tokens` | Acknowledged token subscriptions. |
| `pumpdevSubscriptions.omitted` | Saved targets outside the current budget. |

Events are collected from subscription time onward, not backfilled. History
is scoped to workspaces watching the wallet or mint and their alert
preferences. Unrelated global launches remain ingestion-only.

**PumpDev does not provide profile search or avatars.** Holding-based rules
continue using scheduled balance checks, and disabled rules stay disabled.

`PUMPDEV_PONS_WS_URL=wss://rhc.pumpdev.io/ws` is reserved for the Robinhood
Chain/PONS feed; it is **not integrated into the current worker**.

## Email and Telegram

Enable delivery in the API and worker environments:

```env
ALERT_DELIVERY_ENABLED=true
```

The flag alone is not enough: configure a sender/bot, complete user setup in
Settings, and select notification channels on saved alerts.

### Resend (recommended for Railway)

Railway Free, Trial, and Hobby plans block outbound SMTP. Resend uses HTTPS,
so it works without upgrading to an SMTP-capable plan.

Create a sending API key at [resend.com/api-keys](https://resend.com/api-keys).
Set these variables on **both the API and worker**:

```env
EMAIL_DELIVERY_PROVIDER=resend
RESEND_API_KEY=your-private-resend-key
EMAIL_FROM_ADDRESS=SignalDesk <onboarding@resend.dev>
ALERT_DELIVERY_ENABLED=true
```

`onboarding@resend.dev` is a **test sender**: it can email only the address
associated with your Resend account. Use that address as your SignalDesk
contact email when testing. To send to other users, verify a domain you own
in Resend and change `EMAIL_FROM_ADDRESS` to an address on that domain, such
as `SignalDesk <alerts@your-domain.com>`. Do not use a Gmail address as the
Resend sender.

Keep the key server-side; it does not belong on the web service. No generic
`EMAIL_DELIVERY_ENDPOINT` or `EMAIL_DELIVERY_TOKEN` is needed for Resend.
Restart/redeploy the API and worker after setting the variables. In Settings,
click **Send verification code**; a successfully queued request exposes the
verification input, and the worker sends the email.

The adapter posts to `https://api.resend.com/emails`, includes HTML and text,
and records Resend's returned email ID. Retries keep the same hashed
idempotency key and payload; Resend retains those keys for 24 hours. Key,
domain, test-recipient, quota, and payload conflicts are reported as safe
error codes in delivery history/logs. No account upgrade is performed
automatically. Configured credentials do not prove the provider accepts a
sender or recipient; check Resend's email dashboard for live delivery.

With no explicit provider, a configured Resend key is preferred before Gmail
or the generic HTTP gateway. An explicitly selected provider never silently
falls back to another sender.

### Gmail (local development or SMTP-enabled hosting)

1. Enable 2-Step Verification on the sending Google account.
2. Create a **Google App Password**.
3. Configure the sender:

```env
EMAIL_DELIVERY_PROVIDER=gmail
GMAIL_USER=sender@example.com
GMAIL_APP_PASSWORD=your-google-app-password
EMAIL_FROM_ADDRESS=sender@example.com
```

Use the App Password, not the Google account password. Mail is sent through
`smtp.gmail.com` over TLS. This option requires Railway Pro or above when
hosted on Railway; it does not work on Trial or Hobby.

Users add a contact address in Settings and enter the emailed eight-digit
verification code. It expires after ten minutes; five incorrect attempts
lock the challenge. Email settings do not change X sign-in.

### HTTP email gateway

Instead of Gmail, configure:

```env
EMAIL_DELIVERY_PROVIDER=http
EMAIL_DELIVERY_ENDPOINT=https://your-mail-gateway.example/send
EMAIL_DELIVERY_TOKEN=your-server-side-gateway-token
EMAIL_FROM_ADDRESS=sender@example.com
```

Without a configured sender, users may save a contact address but cannot
verify it or receive email alerts.

### Telegram

Set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_BOT_USERNAME`, then complete the linking
flow in Settings. Keep the token server-side and configure `APP_BASE_URL` for
the URL users should open.

Telegram messages are text-only. Trader links open wallet explorers; inline
coin/Trader images are displayed in HTML email and the web app instead.

### Disabled alerts

Disabling a saved rule keeps its setup/history, suppresses new evaluations,
and cancels pending or blocked notices. Already-in-flight deliveries may
finish. Deleting a saved rule removes its history but not watchlist items.

## Optional and legacy integrations

These remain separate from the PumpFomo Lookup workflow. Do not enable them
unless the corresponding capability and provider access are needed.

| Integration | Settings | Purpose and limitations |
| --- | --- | --- |
| Legacy FOMO adapter | `FOMO_API_KEY`, `FOMO_API_BASE_URL` | Existing profile/history/holdings routes; default REST host is `https://api.fomoapi.io`. Not used by the main Trader search UI. |
| Legacy FOMO stream | `FOMO_STREAM_ENABLED=true`, optional `FOMO_STREAM_HANDLE` | Plan-gated alerts feed; one Trader filter per connection. |
| Official Pump.fun API | `PUMP_API_KEY`, `PUMP_API_BASE_URL` | Approved-organization REST access for supported profile/history/positions operations. Lookup does not need this key. |
| Bitquery | `BITQUERY_API_TOKEN`, optional `PUMPFUN_STREAM_ENABLED=true` | Indexed token/wallet trade reads and streaming; separate access, costs, and coverage limits. |
| PumpPortal | `PUMPPORTAL_API_KEY`, `PUMPPORTAL_STREAM_ENABLED=true` | Alternative live feed; trade streams may require a linked, funded provider wallet. No profile discovery. |
| Legacy watchlist sync | `WORKER_SYNC_ENABLED=true` | Bounded provider synchronization, separate from scheduled chain monitoring. |

Legacy FOMO REST and stream calls have provider-specific credit/plan limits.
The default stream host is `wss://api.fomoapi.io/ws/alerts`; its Trader comes
from `FOMO_STREAM_HANDLE` or the first legacy FOMO watchlist entry.

Official Pump.fun REST defaults to `https://api.pump.fun/v1`; approved devnet
access can use `https://api-devnet.pump.fun/v1`. Bitquery uses
`https://streaming.bitquery.io/graphql` for supported trade queries. Consult
each provider's current documentation and dashboard before enabling paid or
metered operations.

## Verification

### Local checks

```sh
pnpm test
pnpm test:db
pnpm lint
pnpm build
pnpm typecheck
```

Start PostgreSQL and apply migrations before `pnpm test:db`. That suite clears
provider credentials to avoid spending credits; passing mocks/database tests
does not prove a live provider account is working.

The optional seed adds a **DEMO ONLY** profile. It creates no synthetic
wallets, trades, prices, or PnL.

### Live-provider checks

The existing opt-in integration command covers the legacy FOMO/Bitquery
adapters. Configure `FOMO_API_KEY` and `PROVIDER_INTEGRATION_HANDLE`; add
`BITQUERY_API_TOKEN` and `PROVIDER_INTEGRATION_WALLET` for Bitquery coverage.

```sh
pnpm test:providers:integration
```

The command enables `RUN_PROVIDER_INTEGRATION` for those tests. It may consume
provider credits and is **not** a blanket verification of PumpFomo, PumpDev,
or official Pump.fun access. Test those capabilities independently through
Lookup or worker health and actual received events.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| X sign-in fails or loses state | Exact registered callback, OAuth 2.0 client credentials, and matching `127.0.0.1` browser/callback hosts. |
| Trader search says the key is missing | Set `PUMPFOMO_API_KEY`, not a PumpDev key; restart the API. |
| Provider denies access | Required scopes, active key, credit balance, and current plan. |
| Resend rejects a test recipient | With `onboarding@resend.dev`, use your Resend account email; verify a sending domain for other recipients. |
| Resend rejects the sender | Use an address on a domain verified in your Resend account, not a Gmail address. |
| Gmail works locally but not on Railway | Free/Trial/Hobby block SMTP; configure Resend's HTTPS provider instead. |
| Worker reports missing credentials | Both internal tokens, `API_INTERNAL_URL`, and the relevant job/provider settings. |
| Alert matches but no notification arrives | Selected channels, delivery flag, sender/bot configuration, email verification, and Telegram linking. |
| A saved target is not streamed | Worker health's subscription counts, omitted targets, connection state, and quota status. |
| Coin shows a fallback image | Missing stored metadata, invalid URL, or unreachable image host. A resolved name/symbol does not guarantee a working logo. |
| Data is partial or stale | Latest successful monitoring check, RPC/provider availability, and supported network/indexing capabilities. |
| Database connection fails | PostgreSQL health, applied migrations, and matching ports in `POSTGRES_HOST_PORT` and `DATABASE_URL`. |
