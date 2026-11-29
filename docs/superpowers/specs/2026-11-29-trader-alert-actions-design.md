# Trader Alert Card Actions Design

## Intent

Make saved Trader-only alert cards consistent with Combo alert cards by adding editing and using the same enable/edit/delete controls.

## Goals

- Show an enabled switch, **Edit alert**, and red **Delete alert** button together in each Trader alert card header.
- Reuse the existing form for editing and prefill the alert name, selected Traders, holder threshold/K, acquisition filter, and notification channels.
- Submit edits to the existing Trader alert PATCH endpoint with the full current rule definition.
- Preserve scan status, saved rule history, and Trader-only matching behavior.

## Non-goals

- Do not change backend/API contracts or alert matching behavior.
- Keep the current browser confirmation when deleting Trader alerts; do not add Combo alerts' inline delete-confirmation panel.
- Do not redesign the Trader alert card's event/history content.

## Approaches

1. **Match the visible controls and placement (chosen):** Reuse the Combo card's enabled switch and Edit/Delete button styles in a card-header action group. Keep the existing delete confirmation behavior.
2. **Copy the complete Combo card interaction:** Also replace browser deletion confirmation with an inline panel. Rejected because the request targets the controls in the supplied screenshot, not the deletion confirmation flow.

## Implementation calls

- Add Edit alert to each saved Trader rule and use the existing builder form in edit mode.
- Prefill every field represented by the existing Trader rule definition, including email/Telegram notification flags.
- Use the existing full-definition PATCH route for edits; it already accepts the complete Trader alert definition.
- Keep enabled/disabled state on the existing endpoint, presented as the shared switch component.
- Preserve delete confirmation via `window.confirm` and keep the existing delete endpoint.
- Work directly on `main`, as previously requested.

## Constraints

- Preserve accessible labels and the current API values.
- Add no backend changes or dependencies.
