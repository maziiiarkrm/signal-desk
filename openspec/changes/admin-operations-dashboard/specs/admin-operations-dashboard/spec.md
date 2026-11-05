## ADDED Requirements

### Requirement: Administrator access is explicit and server-authorized
The system SHALL allow the admin dashboard and its APIs only to authenticated SignalDesk user accounts whose user UUID is present in the server-side `ADMIN_USER_IDS` allowlist. The dashboard SHALL NOT be linked in customer navigation or indexed, but route obscurity SHALL NOT replace authorization. Missing or invalid allowlist configuration SHALL deny all admin access.

#### Scenario: Allowlisted administrator opens the dashboard directly
- **WHEN** an authenticated user's UUID is in `ADMIN_USER_IDS` and they navigate directly to `/admin`
- **THEN** the dashboard loads without adding an admin link to customer navigation

#### Scenario: Authenticated non-admin opens the dashboard directly
- **WHEN** an authenticated user's UUID is not in `ADMIN_USER_IDS` and they navigate to `/admin` or call an admin API
- **THEN** the system returns no admin data and a non-disclosing not-found/denied response

#### Scenario: Anonymous request accesses admin API
- **WHEN** a request to an admin API has no valid SignalDesk session
- **THEN** the system returns the normal unauthenticated response and no aggregate data

#### Scenario: Admin allowlist is absent or malformed
- **WHEN** `ADMIN_USER_IDS` is missing or contains no valid UUIDs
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
The system SHALL provide an administrator-only, cursor-paginated account directory with bounded page size and search by account UUID or X username. Account rows SHALL include account/workspace creation time, available public X display identity, resource and alert counts, verified-email status, and Telegram-linked status; they SHALL NOT expose password hashes, session/CSRF tokens, contact email values, verification codes, wallet addresses, or raw provider payloads.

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
