## Why

Users need to express group signals over private people, standalone wallets, and saved coins—not receive an independent alert for every watched address. They also need precise thresholds and clear lifecycle notifications so an alert is understandable as holders enter or leave a qualifying state.

## What Changes

- Add private combo watchlists with a **HOLDERS** side (people and standalone wallets) and a **COINS** side (saved coins).
- Support independent ANY, ALL, and K-of-N thresholds for both sides.
- Count each person once per coin; same-network attached wallets determine that person's match.
- Evaluate a holder/coin pair as matching when the holder buys or currently holds the coin; sells update the holding state.
- Notify on initial qualification, qualifying buy/sell changes while active, and one final deactivation when a combo falls below its thresholds. Remain quiet while inactive and notify again on reactivation.

## Capabilities

### New Capabilities

- `combo-watchlists`: user-owned combo definitions, threshold evaluation, and alert state transitions.

### Modified Capabilities

None. There are no existing OpenSpec capability specs in this repository yet.

## Impact

- Database: combo definitions/members, threshold configuration, state snapshots/transitions, deduplication keys.
- API: authenticated combo CRUD and alert state/history.
- Worker/service: evaluate normalized monitoring observations and emit idempotent transition/event records.
- Web: combo creation/editing, HOLDERS/COINS selectors, threshold controls, current match counts, and alert history.
- Email/Telegram delivery is specified separately in `v1-alert-delivery`.
