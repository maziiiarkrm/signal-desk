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

## Open Questions

- Which email delivery provider and sender setup should V1 use?
- Does email require verified account addresses, and what is the reverification flow?
- Which Telegram chat types are allowed in V1, and what exact link flow/API constraints apply?
