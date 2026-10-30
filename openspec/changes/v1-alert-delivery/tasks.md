## 1. Delivery infrastructure

- [ ] 1.1 Select and verify an email provider, sender setup, rate limits, bounce handling, cost, and terms.
- [ ] 1.2 Implement durable alert outbox and per-channel delivery attempt/status tracking.
- [ ] 1.3 Add stable idempotency keys and bounded retries for email and Telegram sends.
- [ ] 1.4 Ensure event commit precedes delivery and failed delivery does not lose the source alert event.

## 2. Email

- [ ] 2.1 Define verified account-email prerequisite and address-change/reverification flow.
- [ ] 2.2 Implement server-side email adapter and templates for individual holder and combo event types.
- [ ] 2.3 Add tests for rendering, opt-out, retries, duplicate delivery prevention, and provider errors.

## 3. Telegram

- [ ] 3.1 Add server-configured app bot credentials; never accept/store user bot tokens.
- [ ] 3.2 Implement expiring, single-use account-link challenge and Telegram identity/chat association.
- [ ] 3.3 Implement unlink/relink and safe destination handling; redact Telegram identifiers from logs.
- [ ] 3.4 Implement message delivery for individual holder and combo event types with idempotent retries.
- [ ] 3.5 Add tests for invalid/expired/replayed challenges, cross-user isolation, unlink behavior, and provider failures.

## 4. Preferences and verification

- [ ] 4.1 Add independently configurable per-holder and per-combo email/Telegram preferences and authenticated API operations.
- [ ] 4.2 Deliver individual watched-holder buy/sell alerts separately from combo events; verify a sale that deactivates a combo produces distinct holder and combo notifications when both are enabled.
- [ ] 4.3 Add UI for channel selection, Telegram link status, test/confirmation state, and delivery failures.
- [ ] 4.4 Keep in-app alert history and show external delivery status without exposing provider secrets.
- [ ] 4.5 Run security review plus API, worker, integration, lint, typecheck, test, and build checks.
