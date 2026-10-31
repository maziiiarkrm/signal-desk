## Context

The app currently has in-app alerts only. V1 requires email and optional Telegram. Existing individual wallet activity alerts and new combo state/activity alerts must remain separate; a holder alert must not imply a combo's state.

## Goals / Non-Goals

**Goals:**
- Deliver individual watched-holder buy/sell alerts and combo events independently by email and/or Telegram.
- Provide per-holder and per-combo channel preferences while retaining in-app history.
- Make delivery durable, idempotent, retryable, and secure.

**Non-Goals:**
- User-supplied Telegram bot tokens.
- Email/Telegram delivery of unrelated system notifications.
- Telegram groups/channels unless separately approved; private account linking is the V1 default assumption.

## Decisions

- **Separate individual and combo notifications.** They have independent preferences, event keys, content, and delivery status. If one sale also deactivates a combo, send the enabled individual sale alert and a separate combo deactivation alert.
- **Use an app-managed Telegram bot.** Keep the bot token in server configuration and link users through a short-lived, single-use challenge. User-owned bot tokens were rejected to avoid collecting and storing credentials.
- **Use per-holder and per-combo preferences.** This preserves independent control for the two alert categories, as requested. Telegram linking is user-level; delivery opt-in is category/resource-level.
- **Persist an outbox before sending.** Sending only after the source event commits avoids losing messages on worker restart. Unique event/user/channel keys and bounded retries prevent duplicate delivery.
- **Keep email provider-neutral until deployment selection.** Define and test an `EmailSender` adapter contract and report delivery as unconfigured until an operator selects a provider, verifies sender setup/terms, and supplies server credentials. Do not send through an implicit or user-supplied provider.
- **Require verified account email.** Send a single-use, expiring verification link; changing an account email clears its verified state and requires verification of the new address before alert delivery resumes.
- **Limit Telegram linking to private chats.** The app bot associates a one-time deep-link challenge with the user's private chat; reject group/channel chats and never return the chat identifier to the browser.
- **Bound delivery retries.** Retry explicit transient failures with exponential backoff and a maximum attempt count. Keep permanent failures and ambiguous send timeouts visible rather than retrying indefinitely.
- **Keep in-app history.** External delivery complements rather than replaces the current alert experience.

## Risks / Trade-offs

- [Email/Telegram provider outages can delay delivery] → Persist events, expose status, retry with bounded backoff, and retain in-app alerts.
- [Unverified email destinations or bounce behavior] → Define address confirmation and provider-specific bounce handling before enabling email.
- [Telegram link challenge leakage or replay] → Use short expiry, single use, binding to authenticated user, and log redaction.
- [The same source event produces individual and combo notifications] → Use distinct event types and templates so messages are intentionally separate, not accidental duplicates.

## Migration Plan

- Add delivery preferences, Telegram link state, and outbox records additively.
- Keep delivery disabled until server credentials/provider setup and user preferences are ready.
- Deploy outbox processing before enabling email/Telegram toggles. Roll back by disabling external sends while retaining in-app history and pending records.

## Resolved Decisions and Deployment Gates

- Implement a provider-neutral email transport now; production provider, sender/domain, plan, and commercial terms remain a deployment gate before live sending.
- Verify account email with a single-use one-hour token. Address changes require the current password, reset verification immediately, and send a new verification link.
- Telegram V1 linking accepts private chats only, using a ten-minute single-use deep-link challenge. The app's bot username/token are server configuration, never user input.
- Configure an approved app-managed Telegram bot username/token before enabling live Telegram linking or delivery.
