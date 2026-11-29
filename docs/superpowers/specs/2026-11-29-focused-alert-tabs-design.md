# Focused Alerts Tabs Design

## Intent

Organize the Alerts page around the two kinds of saved rules users manage: Trader+Coin alerts and Trader-only alerts. Remove the separate History tab so each alert type has its own dedicated saved-rule view.

## Goals

- Provide two focused tabs: **Coin alerts** (existing Trader+Coin rules) and **Trader alerts** (existing Trader-only overlap rules).
- Show previously saved rules in their respective tab, along with the rule-specific event history already returned by the APIs.
- Remove the global History tab and its notification feed from this page.
- Fix the Trader alerts view's unstyled/broken layout and make it consistent with the existing dark UI.
- Keep saved data, API routes, alert creation/editing, and rule-specific history intact.

## Non-goals and anti-goals

- Do not combine or migrate the two alert types into a new data model or endpoint.
- Do not delete alert events or saved rules.
- Do not add global notification-history UI elsewhere as part of this change.
- Do not change alert matching, notification delivery, or rule semantics.

## Approaches

1. **Two focused tabs (chosen):** Rename the existing saved-alert tab to Coin alerts, keep Trader alerts as a separate view, remove History, and style the Trader view. This matches the requested separation and reuses existing APIs and saved-rule lists.
2. **One combined list with type filters:** Normalize both rule types into one view. This would mix different rule builders and is less consistent with the requested dedicated pages.

## Design and implementation calls

- Use **Coin alerts** for existing Trader+Coin watchlist rules; preserve any Trader and wallet selectors that those rules already support.
- Use **Trader alerts** for standalone overlap rules that do not specify a coin.
- Default to Coin alerts, consistent with the current page's initial saved-alert view.
- Keep each tab's existing rule-specific events visible with its saved rules; remove only the separate global History view and associated client UI.
- Update the Alerts description to explain that users manage saved coin and Trader alerts.
- Add responsive styles for the Trader alert header, builder form, empty/loading/error states, saved rules, Trader members, token events, and actions, using existing app colors and control patterns.
- Reuse current API behavior: combo rules include recent events; Trader-overlap rules include their recent events. No backend changes are expected.

## Constraints

- Preserve existing saved alerts and links/filters entering the Alerts page.
- Keep current accessibility semantics for tab buttons, labels, and status/error messages.
- Verify with focused component tests, web typecheck, lint, and tests.
