## Context

The product needs user-defined matching across two independent sets: HOLDERS (people and standalone wallets) and COINS (saved assets). The user specified ANY, ALL, and K-of-N thresholds on both sides and wants useful event updates without repeated notifications from unchanged five-minute snapshots.

## Goals / Non-Goals

**Goals:**

- Define deterministic, independently configurable holder and coin thresholds.
- Count a person once per coin through matching wallets on that coin's network.
- Persist combo state and emit bounded qualification, activity, deactivation, and reactivation events.

**Non-Goals:**

- Delivering messages through email or Telegram; that is handled by `v1-alert-delivery`.
- General market signals, price triggers, or recommendations.

## Decisions

- **Model a combo as two sides.** For each coin, apply the holder threshold; then count qualifying coins against the coin threshold. This directly captures the user's examples such as “3 of 5 holders + all selected coins.”
- **Use independent ANY/ALL/K-of-N settings.** `K` is validated against the selected set size whenever members or thresholds change; silently changing `K` would alter user intent.
- **Persist observed state and transitions.** Five-minute snapshots must not create repeated events. Key transitions and source events for idempotent reprocessing.
- **Treat the person's same-network wallets as one logical holder.** Any same-network attached wallet may establish a match, but multiple matching addresses do not inflate the person's count.
- **Reject overlapping holder selections.** A combo cannot select a person and one of that person's wallets as separate holders. Wallet assignment is rejected if it would create overlap in an existing combo, so threshold sizes and meaning remain stable.
- **Use a conservative 15-minute holdings freshness window.** If any required wallet/coin observation is unsupported, unavailable, or older than 15 minutes, surface the combo as indeterminate, preserve its last known active state, and suppress combo events. Reevaluate only after fresh holdings arrive; activity events are emitted only from newly ingested, deduplicated trades while determinate and active.
- **Retain combo history with the combo.** Persist transition/activity events until the combo is deleted; combo deletion cascades its memberships and event history.
- **Emit activity updates only while the combo is active.** Initial qualification, qualifying holder changes, and one final deactivation explain changes; inactive combos remain quiet until they qualify again.
- **Keep combo events separate from individual holder alerts.** A later delivery phase handles each category with independent settings and messages.

## Risks / Trade-offs

- [Stale data can look like a false sell/non-match] → Mark evaluation indeterminate and avoid false activation/deactivation until a reliable observation is available.
- [A combo selects both a person and one of that person's wallets] → Reject overlapping selections or define an explicit de-duplication rule before implementation.
- [Partial buys/sells and event-vs-snapshot timing can disagree] → Preserve both event and current holding state; define transition precedence in evaluator tests.

## Migration Plan

- Add combo definitions and memberships without changing existing individual watchlist alerts.
- Deploy rule evaluation behind the persisted observation pipeline; create no combo event until required data is available.
- Roll back by disabling evaluation and retaining combo definitions/events for later re-enable.

## Resolved Product Decisions

- Reject person + attached-wallet overlap, including assignments that would make an existing combo ambiguous.
- Mark combos indeterminate after 15 minutes without fresh, supported holdings for all required wallet/coin pairs; retain last known state and suppress events until recovery.
- Keep transition/activity history for the lifetime of the combo.
