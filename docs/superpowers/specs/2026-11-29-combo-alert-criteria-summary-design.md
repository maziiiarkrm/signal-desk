# Combo Alert Criteria Summary Design

## Intent

Make the saved Combo alert card's matching criteria visible without expanding it, so the user can immediately see how many selected holders must share a coin and how many selected coins must qualify.

## Goals

- Add a compact criteria line beneath the collapsed Traders/wallets and coins chips.
- Show the resolved count for each rule, such as `2 of 8 holders must share each coin · 1 of 1 coins must qualify`.
- Derive both counts from the saved alert's existing threshold modes/K values and selected totals.
- Keep the existing expanded rule overview and evaluation logic unchanged.

## Non-goals and constraints

- Do not change alert matching, API payloads, persistence, or notification behavior.
- Do not alter the existing card header, action controls, or target chips.
- Use “holders” because Combo alerts may include standalone wallets as well as Traders.

## Approaches

1. **Compact line under collapsed targets (chosen):** Add the criteria where users already see selected holders and coins. It makes the relationship visible while keeping the title/actions uncluttered.
2. **Append criteria to the title/status header:** Rejected because the header already contains status, channel warning, and actions and can wrap at narrow widths.
3. **Repeat the full expanded overview:** Rejected because the expanded overview already provides detailed explanation; repeating all of it in the collapsed card would add unnecessary height.

## Implementation calls

- Reuse the existing `thresholdCount` helper to resolve `requiredHolders` and `requiredCoins` in the saved alert card.
- Render an accessible summary after the collapsed target chips: `Criteria: {requiredHolders} of {holderCount} selected holders must share each coin · {requiredCoins} of {coinCount} selected coins must qualify`.
- Align the criteria text start with the HOLDERS label by applying the same 27px left indent as `.combo-collapsed-targets`; do not change Combo matching behavior.
- Add component coverage for K-of-N and ALL/ANY resolved counts on the collapsed card.

## Verification

Run the focused ComboWatchlists tests and the web test/typecheck suites.
