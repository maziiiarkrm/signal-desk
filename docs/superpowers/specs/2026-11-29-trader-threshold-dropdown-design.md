# Trader Alert Builder Controls Design

## Intent

Make the Trader alert builder’s Holder threshold and Trader picker match the app’s existing custom controls, while keeping the choices explicit for Trader-only rules.

## Goals

- Replace the native Holder threshold select with the existing accessible `UiDropdown` component.
- Use these exact option labels: **Any selected Trader**, **All selected Traders**, and **At least K selected Traders**.
- When K-of-N is selected, label its number input **Required matching Traders**.
- Replace the inline Trader chips with a searchable, full-width list styled like the Trader list in the Combo alert builder.
- Show each saved Trader as a checkbox row with avatar, name, and existing wallet-count detail; do not offer standalone wallets in Trader-only alerts.
- Preserve the existing values (`any`, `all`, `k_of_n`) and submission behavior.

## Non-goals

- Do not change the separate Acquisition filter.
- Do not add wallet choices to Trader-only alerts.
- Do not change alert matching, persistence, or API behavior.

## Approaches

1. **Reuse existing controls (chosen):** Use `UiDropdown` for Holder threshold and mirror the Combo alert Trader selector’s search/list row layout. This matches both supplied references while preserving Trader-only behavior.
2. **Keep native select and inline chips, add local CSS:** Smaller markup change, but it retains the browser-styled option menu and cramped chip layout shown in the screenshots; rejected because it does not meet the visual request.

## Implementation calls

- Use `UiDropdown` in `TraderOverlapAlerts` for Holder threshold.
- Keep the current `ariaLabel` as `Holder threshold` and retain the underlying threshold values.
- Add a search field to the Trader picker and filter only the available saved Traders by name.
- Render matching Traders as full-width rows with checkbox, avatar, name, and wallet count, using the Combo alert selector visual pattern. Preserve selected IDs when the filter changes.
- Keep the empty-watchlist message and add a clear no-search-results message.
- Keep the Acquisition filter native and unchanged.
- Update tests to select options through the custom dropdown and verify exact visible labels and unchanged POST payload values.
- Test Trader list search, row presentation, selection, and retaining selected Traders when filtering.

## Constraints

- Preserve keyboard operation and accessible option semantics from `UiDropdown`.
- Keep existing Trader alert creation behavior and tests passing.
