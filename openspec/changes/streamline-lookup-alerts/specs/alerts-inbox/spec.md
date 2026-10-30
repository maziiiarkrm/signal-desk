## ADDED Requirements

### Requirement: Alerts is a first-class navigation destination

The system MUST expose an `Alerts` navigation item and `/alerts` page backed by the existing authenticated alert list and read-state API. The Alerts page MUST remain distinct from the Watchlist management page.

#### Scenario: Open Alerts

- **WHEN** an authenticated user selects Alerts
- **THEN** the page lists only that user's existing alerts
- **AND** existing read/unread behavior remains available

#### Scenario: Open the retired Live Feed URL

- **WHEN** a user opens `/feed`
- **THEN** the browser redirects to `/alerts`
- **AND** the user sees the same authenticated alert inbox rather than a second feed implementation

### Requirement: Alert data and delivery behavior are unchanged

This navigation change MUST NOT alter alert persistence, read-state APIs, or delivery channels. Email and Telegram delivery, when implemented, remain governed by the alert-delivery capability.

#### Scenario: Existing alert endpoint is used

- **WHEN** the Alerts page loads
- **THEN** it requests the existing `/api/v1/alerts` endpoint
- **AND** it does not fabricate events or claim a live stream connection
