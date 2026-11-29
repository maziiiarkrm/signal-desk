# Trader Alert Notification Channel Readiness Design

## Intent

Prevent users from enabling notification channels in Trader alerts until their account has the required verified/linked setup, matching the existing Coin alerts builder.

## Goals

- Read readiness from the existing `/backend/api/v1/delivery/preferences` endpoint.
- Email is selectable only when verified and configured; Telegram is selectable only when linked and configured.
- Disable both checkboxes while readiness loads or cannot be checked.
- Show the same loading, unavailable-channel, and Settings guidance used by Coin alerts.
- Preserve saved channel values and the existing Trader alert POST/PATCH payload.

## Non-goals

- Do not change API or delivery-worker behavior.
- Do not migrate saved notification preferences or force-clear a previously enabled channel.
- Do not change other alert builders.

## Approaches

1. **Reuse the delivery preferences endpoint and readiness rules (chosen):** Match Coin alerts exactly, including configured-sender checks and handling for loading/errors.
2. **Check only for a Telegram account in the Trader component:** Smaller implementation, but it would still allow unverified email and configured-service failures, and it would diverge from Coin alerts.

## Implementation calls

- Mirror Coin alerts' readiness state shape and `/delivery/preferences` response fields.
- Render controls disabled until each channel is available; disable both on readiness failure.
- Preserve a saved checked value when disabled, but do not allow changing it until the channel is available.
- Keep the current Trader alert payload and endpoints unchanged.

## Constraints

- Preserve accessible checkbox labels and current settings links/messages.
- No database, API, or dependency changes.
