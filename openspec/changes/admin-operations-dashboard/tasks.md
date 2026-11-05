## 1. Admin identity and API authorization

- [x] 1.1 Add a fail-closed parser/helper for the API-only `ADMIN_USER_IDS` UUID allowlist.
- [x] 1.2 Add an admin authorization helper that uses the existing authenticated session and returns no protected data to anonymous or non-allowlisted users.
- [x] 1.3 Add admin-only Fastify routes under `/api/v1/admin`; keep workspace/customer routes and auth behavior unchanged.
- [x] 1.4 Add API tests for missing, malformed, configured, anonymous, non-admin, and admin identities before any aggregate query runs.
- [x] 1.5 Add API-only `ADMIN_X_USER_IDS` authorization using a linked X account's immutable numeric ID, never the mutable username.
- [x] 1.6 Expose the signed-in user's own X account ID through `/auth/me` and test X-ID admin authorization.
- [x] 1.7 Add an explicit, case-insensitive API-only `ADMIN_X_USERNAMES` allowlist checked against the session's linked X OAuth identity.

## 2. Business overview and account summaries

- [x] 2.1 Implement bounded UTC signup/account/workspace and resource/alert adoption aggregates with documented denominators and explicit zero states.
- [x] 2.2 Implement an allowlisted, cursor-paginated account directory searchable by UUID or X username, with only approved account/workspace summary fields.
- [x] 2.3 Implement bounded account detail/usage summaries without returning contact email values, addresses, sessions, or raw provider/event data.
- [x] 2.4 Add query tests for signup windows, adoption counts, pagination, optional relations, and forbidden/PII fields.
- [x] 2.5 Show X and Telegram usernames as non-clickable text and show contact email masked by default with full value on hover.

## 3. Operations and provider health

- [x] 3.1 Implement provider sync-run, provider-sync-state, ingestion, and delivery-outbox/attempt aggregates with bounded windows and safe error-code summaries.
- [x] 3.2 Add optional API-to-worker private health lookup with a strict timeout and unknown/unavailable fallback; expose statuses and quotas only.
- [x] 3.3 Ensure metrics DTOs omit credentials, message bodies, recipient/chat identifiers, addresses, and raw JSON payloads.
- [x] 3.4 Add tests for empty, unavailable, and populated operations metrics plus worker-health timeout/error paths.
- [x] 3.5 Add founder-focused totals for saved resources, alert rules, and accounts with multiple rules.
- [x] 3.6 Show latest outbox activity/attempt and current queue status with a tested stale-queue warning.
- [x] 3.7 Add UTC growth trends with prior-period comparisons and signup-cohort setup milestones.
- [x] 3.8 Add delivery attempt reliability metrics by notification channel with documented denominators.

## 4. Unlinked admin dashboard UI

- [x] 4.1 Add a manually accessible `/admin` page with no navigation entry, `noindex` metadata, and clear loading/empty/error/unauthorized states.
- [x] 4.2 Add Business, Accounts, and Operations sections with selectable documented UTC windows and bounded account pagination/search.
- [x] 4.3 Label metric sources, definitions, unavailable/unknown values, and business metrics that are not currently collected.
- [x] 4.4 Add UI tests confirming direct route behavior, authorized data rendering, pagination/filter handling, and no customer-navigation link.

## 5. Deployment documentation and verification

- [x] 5.1 Document how an owner retrieves their authenticated identity, configures API-only UUID/X-ID allowlists, and removes access.
- [x] 5.2 Document the dashboard route, available metrics, privacy exclusions, known uncollected metrics, and any optional `WORKER_INTERNAL_URL` setting.
- [x] 5.3 Run database/API/web tests, lint, typecheck, build, and diff checks; verify admin integration tests use fixtures and disclose no production data.
- [x] 5.4 Document how an owner verifies an X username and configures the stable X account ID so admin access survives local database resets.
- [x] 5.5 Document username-based setup and the mutability/reassignment caveat, with immutable X IDs as the safer alternative.
