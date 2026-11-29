# Trader Overlap Minimum Design

## Intent and goals

Shared-token alerts must mean that at least two selected Traders hold the same token. Remove the one-holder `Any` threshold, require at least two selected Traders, and require every threshold to match at least two.

## Non-goals and constraints

- Do not change Combo watchlists, acquisition filters, or notification delivery.
- Keep the shared `ComboThresholdMode` enum because Combo alerts still use `any`.
- Existing Trader overlap alerts with an effective one-holder threshold (`any`, or `k_of_n` with K=1) are converted to `k_of_n` with `k = 2` when they have at least two Traders. Any saved rule with fewer than two Traders is disabled and cannot be re-enabled until edited to include at least two Traders.
- Reject invalid definitions in shared schema/API as well as in the web form.

## Approaches

1. **End-to-end invariant (chosen):** Remove `any` from Trader alert creation/editing and validation, require two Traders and threshold >= 2, and migrate saved alerts so they cannot continue matching one Trader. This consistently protects UI and API callers.
2. **UI-only restriction:** Hide `any` and adjust the form but leave API and stored alerts unchanged. Rejected because clients or existing rules could still create one-holder alerts.

## Implementation calls

- New/edited definitions accept `all` or `k_of_n` only; `k_of_n` requires `k >= 2` and `k <= selected Traders`.
- Require at least two distinct Trader IDs.
- Default the form to `k_of_n` with K = 2; keep the existing “All selected Traders” option.
- Convert saved `any` and K=1 rules with >=2 Traders to `k_of_n`, K=2; disable any saved rule with fewer than two Traders.
- Preserve disabled legacy rules and their history; block re-enabling them through both the card switch and API until edited with at least two Traders.
- Keep defensive evaluation behavior from emitting matches for enabled rules with fewer than two Traders.

## Verification

Add schema, route, evaluator, and web tests for the minimum-two invariant; run the focused test suites and project typecheck.
