# Alert delivery specification

## ADDED Requirements

### Requirement: Users configure delivery separately for holder and combo alerts

The system MUST allow users to independently enable email and linked Telegram delivery for individual watched-holder activity alerts and for each combo. These preference scopes MUST remain separate. Existing in-app alert history MUST remain available. All delivery preferences MUST be private to the owning user.

#### Scenario: Configure holder and combo channels independently

- WHEN a user enables email and/or Telegram for an individual holder and selects different channels for an owned combo
- THEN each alert category uses only its own selected channels

#### Scenario: Access another user's delivery settings

- WHEN a user attempts to read or change another user's settings
- THEN the system denies the request without revealing settings or destinations

### Requirement: Email delivery is supported

The system MUST deliver enabled combo events to the user's verified account email and MUST keep provider credentials server-side.

#### Scenario: Send an enabled email alert

- WHEN an owned combo emits a deliverable event and email is enabled
- THEN the system sends an email that identifies the combo, holder, coin/network, event, observed time, and relevant threshold counts

#### Scenario: Email is unverified or unavailable

- WHEN the account email is not verified or the provider is unavailable
- THEN the system does not claim successful delivery
- AND records an actionable pending/failed status without losing the event

#### Scenario: Account email is not yet verified

- WHEN email is enabled but the account address has not been verified
- THEN external email delivery is withheld and its status is shown as awaiting verification
- AND in-app event history remains available

#### Scenario: Account email changes

- WHEN an authenticated user changes their account email address
- THEN the new address is marked unverified until its single-use verification link is completed
- AND email alert delivery to the new address remains withheld in the meantime

### Requirement: Telegram uses an app-managed bot

The system MUST support linking a user's Telegram destination through an app-managed bot. The system MUST NOT ask users for bot tokens. Bot credentials MUST remain server-side and MUST be redacted from logs.

#### Scenario: Link Telegram

- WHEN an authenticated user completes a valid, unexpired, single-use Telegram link challenge
- THEN the Telegram destination is linked only to that user

#### Scenario: Reject group or channel linking

- WHEN a Telegram challenge is used from a group or channel
- THEN the system rejects the link and stores no group/channel destination

#### Scenario: Reject an invalid challenge

- WHEN a challenge is expired, already used, or invalid
- THEN the system rejects it and does not link a Telegram destination

#### Scenario: Unlink Telegram

- WHEN a user unlinks Telegram
- THEN future Telegram deliveries stop for that user
- AND email and in-app alert history remain unaffected

### Requirement: Individual and combo notifications remain distinct

The system MUST deliver individual watched-holder buy/sell alerts and combo state/activity alerts as separate notifications. A holder activity alert MUST NOT imply that a combo is active or inactive, and a combo notification MUST NOT suppress an enabled holder activity alert.

#### Scenario: Holder sale deactivates a combo

- WHEN a watched holder sells a selected coin and that sale causes a combo to fall below its threshold
- THEN the user receives a separate holder sale alert according to holder preferences
- AND receives a separate final combo deactivation alert according to combo preferences
- AND each alert states only its own event context

### Requirement: Delivery is durable and idempotent

The system MUST persist delivery work after the source combo event commits, track per-channel status, and retry transient failures with bounded backoff. Reprocessing an event MUST NOT create duplicate deliveries.

#### Scenario: Retry a transient failure

- WHEN a channel provider temporarily fails
- THEN the event remains queued/retryable and its status is visible
- AND retries are bounded

#### Scenario: Duplicate event processing

- WHEN the same combo event is processed more than once
- THEN the system MUST NOT intentionally send duplicate messages for a user/channel/event key

### Requirement: Inactive combo updates are suppressed

The system MUST deliver one deactivation event when a combo stops meeting its thresholds and MUST suppress further combo activity events while it remains inactive. A later reactivation MUST be delivered according to the user's enabled channels.

#### Scenario: Combo deactivates

- WHEN a combo falls below a configured threshold
- THEN the user receives one final deactivation message explaining the condition and observed counts

#### Scenario: Combo remains inactive

- WHEN later observations still do not meet the thresholds
- THEN no additional combo activity messages are sent
