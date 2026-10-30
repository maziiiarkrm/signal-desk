## Why

Combo rules only help users if meaningful state and holder changes reach them. The requested V1 requires email and an optional Telegram connection, while current alerts are in-app only.

## What Changes

- Add separate delivery preferences for individual holder activity alerts and combo alerts, using email and linked Telegram while retaining in-app alert history.
- Add an app-managed Telegram bot linking flow; users never submit or store bot tokens.
- Deliver individual watched-holder buy/sell alerts and combo qualification, qualifying buy/sell update, deactivation, and reactivation events as distinct notifications.
- Make delivery idempotent, retryable, observable, and safe against cross-user notification leakage.

## Capabilities

### New Capabilities

- `alert-delivery`: separate individual-holder and combo alert delivery by email and Telegram.

### Modified Capabilities

None. There are no existing OpenSpec capability specs in this repository yet.

## Impact

- Database: verified/linked Telegram destination, per-holder and per-combo channel settings, delivery outbox/attempt records.
- API: link/unlink Telegram and configure delivery channels, with CSRF and owner checks.
- Worker/service: email and Telegram adapters, bounded retry and status handling.
- Web: per-combo channel controls and Telegram link state.
- Provider/service selection for email remains a deployment decision; credentials stay server-side.
