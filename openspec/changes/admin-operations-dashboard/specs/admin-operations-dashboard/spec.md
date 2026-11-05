## ADDED Requirements

### Requirement: Administrator access is explicit and server-authorized
The system SHALL allow the admin dashboard and its APIs only to authenticated SignalDesk user accounts whose SignalDesk UUID is in the server-side `ADMIN_USER_IDS`, whose linked X OAuth account ID is in `ADMIN_X_USER_IDS`, or whose linked X username is explicitly in `ADMIN_X_USERNAMES`. All allowlists SHALL remain API-only; username matching SHALL use the authenticated account's stored X OAuth identity and SHALL NOT trust browser input. Since X usernames are mutable and may be reassigned, deployments SHALL document `ADMIN_X_USER_IDS` as the safer option when stable identity is required. The dashboard SHALL NOT be linked in customer navigation or indexed, but route obscurity SHALL NOT replace authorization. Malformed entries SHALL fail closed for their allowlist; if no allowlist contains a valid identity, all admin access SHALL be denied.

#### Scenario: Allowlisted administrator opens the dashboard directly
- **WHEN** an authenticated user's UUID is in `ADMIN_USER_IDS` and they navigate directly to `/admin`
- **THEN** the dashboard loads without adding an admin link to customer navigation

#### Scenario: Allowlisted X account opens the dashboard directly
- **WHEN** an authenticated user's linked X account ID is in `ADMIN_X_USER_IDS` and they navigate directly to `/admin`
- **THEN** the dashboard loads even if their SignalDesk UUID changed after a local database reset

#### Scenario: Explicitly allowlisted X username opens the dashboard
- **WHEN** an authenticated user's linked X OAuth username matches an entry in `ADMIN_X_USERNAMES`, ignoring case and an optional leading `@`
- **THEN** the dashboard loads without trusting a username supplied by the browser

#### Scenario: Authenticated non-admin opens the dashboard directly
- **WHEN** an authenticated user's UUID is not in `ADMIN_USER_IDS` and they navigate to `/admin` or call an admin API
- **THEN** the system returns no admin data and a non-disclosing not-found/denied response

#### Scenario: Anonymous request accesses admin API
- **WHEN** a request to an admin API has no valid SignalDesk session
- **THEN** the system returns the normal unauthenticated response and no aggregate data

#### Scenario: Admin allowlists are absent or malformed
- **WHEN** neither `ADMIN_USER_IDS` nor `ADMIN_X_USER_IDS` contains a valid identity
- **THEN** every admin page/API access is denied by default

### Requirement: Business overview reports available account and feature-adoption metrics
The system SHALL show aggregate account/workspace counts, signup counts for documented UTC time windows, and adoption of saved Traders, standalone wallets, coins, and alerts. It SHALL distinguish current totals, time-bounded counts, zero, and unavailable data, and label metric sources/denominators.

#### Scenario: Administrator opens the business overview
- **WHEN** an allowlisted administrator requests `/admin`
- **THEN** the overview shows persisted account/workspace totals, signup cohorts, verified-email and Telegram-link counts, watchlist resource totals, alert totals, and adoption measures derived from stored records

#### Scenario: Administrator changes the signup reporting window
- **WHEN** the administrator selects an available window such as 24 hours, 7 days, or 30 days
- **THEN** signup and related time-window metrics use that UTC interval and identify the selected interval

#### Scenario: Database contains no records for a metric
- **WHEN** the corresponding source table has no matching records
- **THEN** the dashboard displays a real zero or explicit empty state rather than sample data

### Requirement: Account directory is bounded and privacy-conscious
The system SHALL provide an administrator-only, cursor-paginated account directory with bounded page size and search by account UUID or X username. Account rows SHALL include the X username/display identity, notification email when available, verified-email status, Telegram username/link status, account creation time, resource counts, and alert counts. The UI SHALL mask email addresses by default and reveal the full address only on hover. Internal X-auth placeholder addresses SHALL NOT be returned. Rows SHALL NOT expose password hashes, session/CSRF tokens, verification codes, wallet addresses, Telegram IDs/chat IDs, or raw provider payloads.

#### Scenario: Administrator searches and pages accounts
- **WHEN** an allowlisted administrator searches the directory or requests another page
- **THEN** only matching account summaries within the requested bounded page are returned with a continuation cursor when more results exist

#### Scenario: Account has no linked X account or workspace settings
- **WHEN** an account lacks optional identity or delivery records
- **THEN** its row displays explicit absent/unconfigured values without failing the directory response

#### Scenario: A non-admin requests an account summary
- **WHEN** a user not in the admin allowlist requests the directory or an account detail endpoint
- **THEN** no customer summary is returned

### Requirement: Operations overview shows delivery, ingestion, sync, and provider health
The system SHALL summarize existing provider configuration (without credential values), provider sync-run status/record counts/error codes, ingestion event volumes and processing errors by provider/event type/data mode, and delivery outbox/attempt counts by channel/status plus bounded recent error-code and pending-age summaries. The system SHALL omit email/Telegram recipient identifiers, message bodies, tokens, wallet addresses, and raw payloads.

#### Scenario: Administrator reviews operations
- **WHEN** an allowlisted administrator opens the operations section
- **THEN** the system displays bounded operational summaries from persisted sync, ingestion, outbox, and delivery-attempt records and the current provider configuration capabilities

#### Scenario: A worker health endpoint is configured and reachable
- **WHEN** the API can reach the worker's private health endpoint within the configured timeout
- **THEN** the operations view displays the worker's job/stream statuses and subscription/quota status without secrets

#### Scenario: Worker health is not configured or unreachable
- **WHEN** worker health cannot be fetched
- **THEN** the dashboard labels runtime worker status unknown/unavailable and continues to show database-backed operational records

#### Scenario: Provider or delivery errors exist
- **WHEN** sync runs, ingestion events, or delivery attempts contain error codes
- **THEN** the dashboard summarizes safe error codes and counts without returning raw error payloads or recipient data

### Requirement: Operations highlights founder-relevant adoption and delivery health
The system SHALL show current saved coin and Trader totals, saved/enabled/matching alert-rule totals, the number of accounts with more than one saved alert rule, bounded growth trends compared with the previous equal-length UTC window, signup-cohort setup milestones, per-channel delivery attempt reliability, current pending/processing/blocked delivery counts, last outbox activity, last delivery-attempt time, and oldest pending age. The setup milestones SHALL be labeled as current persisted setup, not retention or time-to-conversion. Delivery success rate SHALL define its denominator. If a pending item has been due for 15 minutes or a processing item has not updated for 15 minutes, the dashboard SHALL display an actionable warning. It SHALL distinguish no recorded queue activity from a stale non-empty queue and keep detailed provider/sync/ingestion diagnostics secondary.

#### Scenario: Administrator reviews founder metrics
- **WHEN** an allowlisted administrator opens Operations
- **THEN** the section shows persisted saved-resource and alert adoption counts, including accounts with multiple saved rules, without presenting them as revenue, activity, or grant outcomes

#### Scenario: Administrator compares growth periods
- **WHEN** the administrator selects a reporting window
- **THEN** the dashboard shows UTC-bucketed signup, saved-resource, alert-rule, and delivered-attempt trends compared with the preceding equal-length period, using explicit zero buckets and persisted event definitions

#### Scenario: Administrator reviews signup setup milestones
- **WHEN** the administrator views the setup funnel
- **THEN** it counts signups in the selected window that currently have a saved resource, an alert rule, or a configured delivery channel, and labels these as setup milestones rather than retention or time-to-conversion

#### Scenario: Administrator reviews delivery reliability by channel
- **WHEN** the administrator views delivery outcomes for a reporting window
- **THEN** the dashboard shows delivered, failed, blocked, and in-progress attempts per channel and defines the delivered-rate denominator

#### Scenario: Delivery queue has a stale pending or processing item
- **WHEN** the oldest pending or processing outbox item is at least 15 minutes old
- **THEN** the dashboard highlights the queue in red and shows the oldest-item age and last outbox/attempt timestamps

#### Scenario: Delivery queue is empty or has never had an attempt
- **WHEN** there are no pending or processing items, or no delivery attempts have ever been recorded
- **THEN** the dashboard shows an explicit empty/never-recorded state and does not raise a stale-queue warning solely because the last activity is old

### Requirement: Uncollected business metrics are never inferred
The system SHALL identify revenue, billing/subscription, provider spend, email engagement, and trustworthy active-user/session-recency metrics as unavailable unless dedicated authoritative data is added. It SHALL NOT derive active-user status from stale session fields or infer revenue from provider/API usage.

#### Scenario: Administrator views metrics not stored by SignalDesk
- **WHEN** billing, spend, email engagement, or reliable activity instrumentation is absent
- **THEN** the dashboard labels the metric “not tracked” or “unavailable” and shows no estimate or fabricated value

#### Scenario: Session timestamps are not maintained as activity heartbeats
- **WHEN** the dashboard reports user activity or active accounts
- **THEN** it does not present `UserSession.lastSeenAt` as a reliable last-active timestamp

### Requirement: Admin views are read-only and use bounded aggregate queries
The admin dashboard SHALL be read-only, SHALL use explicit aggregate/account-summary DTOs, and SHALL bound date ranges, row counts, and query inputs. It SHALL NOT support impersonation, modifying customer workspaces, deleting customer data, or exporting unrestricted raw datasets.

#### Scenario: Administrator views an account or operational row
- **WHEN** the dashboard renders account and operations data
- **THEN** it shows only the specified summary fields and never serializes database models or JSON payload columns wholesale

#### Scenario: Administrator supplies excessive pagination or date range
- **WHEN** a request exceeds the maximum page size or supported time window
- **THEN** the API rejects or clamps it to the documented safe bound before querying

#### Scenario: Administrator attempts to mutate data
- **WHEN** the admin UI is used to modify, impersonate, or delete a customer account
- **THEN** no such control or mutation endpoint is available
