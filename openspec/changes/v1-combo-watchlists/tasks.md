## 1. Rule and persistence

- [ ] 1.1 Define user-owned combo, membership, threshold, evaluation-state, and transition/event persistence.
- [ ] 1.2 Enforce non-empty holder and coin sets and validate ANY/ALL/K-of-N values against current set size.
- [ ] 1.3 Prevent invalid or ambiguous selections, including duplicate holder coverage through a person and its attached wallet.
- [ ] 1.4 Define stale/unavailable observation policy before implementing state transitions.

## 2. Evaluation

- [ ] 2.1 Implement deterministic holder/coin matching using monitoring observations and network-aware person aggregation.
- [ ] 2.2 Evaluate holder threshold per selected coin, then coin threshold across qualifying coins.
- [ ] 2.3 Implement active/inactive transitions, including initial qualification, member buy/sell updates, deactivation notice, quiet inactive state, and reactivation.
- [ ] 2.4 Make evaluation and transition writes idempotent under repeated events and worker retries.
- [ ] 2.5 Add unit tests for ANY, ALL, K-of-N on both axes; cross-chain filtering; multi-wallet person count; buys, sells, stale data, and transitions.

## 3. API and web

- [ ] 3.1 Add authenticated CRUD/list routes for combos and memberships with strict owner validation.
- [ ] 3.2 Expose current match counts, thresholds, state, freshness, and transition history.
- [ ] 3.3 Add UI for creating/editing combos with distinct HOLDERS and COINS selectors and independent thresholds.
- [ ] 3.4 Add readable active/deactivated/indeterminate status and notification history.
- [ ] 3.5 Add API/database/frontend tests for ownership, threshold validation, and transition behavior.
