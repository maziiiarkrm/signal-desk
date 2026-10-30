## Context

The worker already has an opt-in synchronization loop and provider streams, but sync is FOMO-oriented and existing FOMO, Bitquery, and PumpPortal coverage does not establish complete wallet holdings or swap coverage on Robinhood Chain. The worker must continue to avoid direct database writes and persist through authenticated internal API operations.

## Goals / Non-Goals

**Goals:**

- Observe saved wallet/coin holdings and buy/sell activity on a five-minute target cadence.
- Deliver Solana support first, then verified Robinhood Chain support before V1 completion.
- Preserve provenance, idempotency, restart recovery, and explicit freshness/coverage state.

**Non-Goals:**

- Base or Ethereum monitoring in V1.
- Treating unsupported or failed reads as empty holdings.
- Promising full chain history or exact five-minute freshness without provider evidence.

## Decisions

- **Solana provider: Helius RPC + Parsed Events.** Use `getTokenAccountsByOwner` for SPL/Token-2022 snapshots and `POST /v1/parsed-events/transaction-history` for decoded swaps. Parsed Events is available on all Helius plans at 10 credits/request; the published Free plan includes 1M credits/month, 2 requests/s for Parsed Events, and 10 standard RPC requests/s. Use cursors and bounded pages; do not backfill unbounded history. Configure `HELIUS_API_KEY` server-side.
- **Robinhood provider: Bitquery Trading + configured EVM RPC.** Use Bitquery `Trading.Trades` filtered to `bid:robinhood`, watched trader addresses, and a recent time window for buy/sell events. The docs state the Trading cube covers realtime plus roughly 30 days. Use configured Robinhood RPC `eth_call(balanceOf)` for saved-token snapshots, verifying chain ID `0x1237`; this avoids requiring Bitquery's historical balance add-on for current balances. Bitquery requires a token; its published Personal plan is $49/month, 100k API points/month, 30 requests/minute. No plan is purchased or credential assumed by this change.
- **Provider adapter by capability.** Keep Helius, Bitquery, and RPC access behind interfaces. The API/worker must report unconfigured status when `HELIUS_API_KEY`, `BITQUERY_API_TOKEN`, or the appropriate Robinhood RPC URL is absent. Provider pricing and quota can change; treat provider account configuration as deployment responsibility.
- **Poll relevant saved wallet/coin pairs every five minutes.** This bounds work to user intent and aligns with the requested cadence; provider limits may require a visible delayed/degraded state.
- **Evaluate people through same-network wallets and count each person once.** This prevents querying an EVM wallet for a Solana coin and avoids multiplying a person's signal by their number of addresses.
- **Persist event and snapshot provenance.** Stable provider event IDs/transaction references, network, wallet, coin, source/event time, observation time, and cursors support deduplication and auditability.
- **Keep worker writes behind the internal API.** This preserves the current service boundary and authorization model.

## Risks / Trade-offs

- [A provider may not supply both holdings and buy/sell history] → Report capabilities separately and mark evaluation partial rather than implying complete monitoring.
- [Five-minute polling may exceed provider quotas/cost budgets] → Bound concurrency, honor rate limits, expose actual freshness, and define a safe degraded cadence.
- [Provider retries can replay observations] → Use idempotency keys and persisted cursors; do not emit duplicate events.
- [No provider credentials are currently available in this workspace] → Test adapters with deterministic fixtures; do not claim live coverage until end-to-end provider checks run with user-configured keys.
- [Provider terms can restrict redistribution or competing use] → Review current Helius account terms and Bitquery's commercial-use restriction before public/commercial launch; never return raw provider payloads to browsers.

## Migration Plan

- Add observation/progress persistence and internal API support before enabling scheduled network work.
- Enable Solana in a controlled opt-in rollout, verify end-to-end, then enable Robinhood Chain only after production access/data coverage is verified.
- Keep monitoring opt-in/configurable during rollout; rollback disables the new scheduled jobs without deleting saved resources or observations.

## Open Questions

- What per-user/provider budget and overload policy should production use if the five-minute target cannot be met?
- Should the app display DEX swap activity only, or add a distinct transfer activity type in a later phase?
- Confirm Helius account terms and Bitquery's anti-competition restriction against this product's intended launch/distribution before enabling live provider credentials.

## Research references

- Helius Parsed Events history and cursor format: https://www.helius.dev/docs/parsed-events/transaction-history
- Helius RPC token account lookup: https://www.helius.dev/docs/api-reference/rpc/http/gettokenaccountsbyowner
- Helius published plan limits/credits: https://www.helius.dev/docs/billing/plans and https://www.helius.dev/docs/billing/credits
- Bitquery Robinhood trades and 30-day Trading coverage: https://docs.bitquery.io/docs/blockchain/robinhood/robinhood-trades/
- Bitquery Robinhood balances (`EVM.Balances`, `dataset: combined`): https://docs.bitquery.io/docs/blockchain/robinhood/robinhood-balances-api/
- Bitquery plan limits and historical add-ons: https://docs.bitquery.io/docs/ide/paid/
- Bitquery Terms of Service (lawful commercial/non-commercial use subject to scope limits; restriction against directly competing/substitute services): https://bitquery.io/terms-of-service
- Helius current plan/credit/rate limits: https://www.helius.dev/docs/billing/plans and https://www.helius.dev/docs/billing/credits
- Robinhood Chain RPC/chain ID and public RPC warning: https://docs.robinhood.com/chain/connecting/
