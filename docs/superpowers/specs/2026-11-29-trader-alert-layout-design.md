# Trader Alert Builder Layout Design

## Intent

Improve the Trader alert builder by separating Trader selection from the alert settings in a clear two-column desktop layout.

## Goals

- Put the full Trader picker (search field and selectable Trader rows) in the right column.
- Put Alert name, Holder threshold and optional K input, Acquisition filter, Notification channels, helper note, and Save action in the left column.
- Use the app's custom dropdown layout for both Holder threshold and Acquisition filter, with the Acquisition options and values unchanged.
- Add a little extra room between each Trader checkbox and its avatar without changing spacing between the avatar and Trader name.
- Stack the two columns on narrow screens without horizontal overflow.
- Preserve current alert behavior, selection/search behavior, copy, and API payload.

## Non-goals

- Do not change matching rules, alert persistence, API requests, or notification delivery.
- Do not move or redesign the page header or saved alert cards.
- Do not alter the Trader picker or threshold labels from the preceding approved controls change.
- Do not change Acquisition filter semantics, option labels, or submitted values.

## Approaches

1. **Group settings and Trader picker into semantic columns (chosen):** Add a left settings group and keep search plus Trader list together in the right-side picker. This clearly communicates the two different jobs and adapts cleanly to mobile.
2. **Keep current markup and place individual controls with CSS grid areas:** Smaller markup change, but each control's position is more brittle as the form evolves.

## Implementation calls

- Keep the alert name and all settings, channels, explanatory note, and Save button on the left.
- Keep Trader search and selectable Trader rows together on the right.
- Render Acquisition filter with `UiDropdown` so its menu and chevron match the app's dropdowns; preserve `buy`, `transfer`, and `any` values and their existing labels.
- Add a 4px right margin to Trader-row checkboxes, in addition to the shared row gap; keep avatar-to-name spacing unchanged.
- At the existing narrow-screen breakpoint, stack settings before the Trader picker.
- Work directly on `main`, as requested; do not touch the unrelated `graphify-out/` files.

## Constraints

- Preserve accessible field labels, checkbox semantics, and the existing responsive form behavior.
- Add no dependencies and make no API or database changes.
