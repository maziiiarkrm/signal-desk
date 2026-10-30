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

- **Use provider adapters by network and capability.** Raw RPC may be suitable for some reads but does not necessarily provide indexed swaps or historical coverage. Select RPC/indexer services only after capability, cost, rate-limit, and terms verification.
- **Poll relevant saved wallet/coin pairs every five minutes.** This bounds work to user intent and aligns with the requested cadence; provider limits may require a visible delayed/degraded state.
- **Evaluate people through same-network wallets and count each person once.** This prevents querying an EVM wallet for a Solana coin and avoids multiplying a person's signal by their number of addresses.
- **Persist event and snapshot provenance.** Stable provider event IDs/transaction references, network, wallet, coin, source/event time, observation time, and cursors support deduplication and auditability.
- **Keep worker writes behind the internal API.** This preserves the current service boundary and authorization model.

## Risks / Trade-offs

- [A provider may not supply both holdings and buy/sell history] → Report capabilities separately and mark evaluation partial rather than implying complete monitoring.
- [Five-minute polling may exceed provider quotas/cost budgets] → Bound concurrency, honor rate limits, expose actual freshness, and define a safe degraded cadence.
- [Provider retries can replay observations] → Use idempotency keys and persisted cursors; do not emit duplicate events.

## Migration Plan

- Add observation/progress persistence and internal API support before enabling scheduled network work.
- Enable Solana in a controlled opt-in rollout, verify end-to-end, then enable Robinhood Chain only after production access/data coverage is verified.
- Keep monitoring opt-in/configurable during rollout; rollback disables the new scheduled jobs without deleting saved resources or observations.

## Open Questions

- Which providers meet the required Solana and Robinhood Chain holdings and swap coverage?
- What should the evaluator do when only one of holdings/history is available, or an observation is stale?
- What per-provider budget/quotas and fallback cadence are acceptable?
