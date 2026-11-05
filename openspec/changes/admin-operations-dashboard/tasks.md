## 1. Admin identity and API authorization

- [ ] 1.1 Add a fail-closed parser/helper for the API-only `ADMIN_USER_IDS` UUID allowlist.
- [ ] 1.2 Add an admin authorization helper that uses the existing authenticated session and returns no protected data to anonymous or non-allowlisted users.
- [ ] 1.3 Add admin-only Fastify routes under `/api/v1/admin`; keep workspace/customer routes and auth behavior unchanged.
- [ ] 1.4 Add API tests for missing, malformed, configured, anonymous, non-admin, and admin identities before any aggregate query runs.

## 2. Business overview and account summaries

- [ ] 2.1 Implement bounded UTC signup/account/workspace and resource/alert adoption aggregates with documented denominators and explicit zero states.
- [ ] 2.2 Implement an allowlisted, cursor-paginated account directory searchable by UUID or X username, with only approved account/workspace summary fields.
- [ ] 2.3 Implement bounded account detail/usage summaries without returning contact email values, addresses, sessions, or raw provider/event data.
- [ ] 2.4 Add query tests for signup windows, adoption counts, pagination, optional relations, and forbidden/PII fields.

## 3. Operations and provider health

- [ ] 3.1 Implement provider sync-run, provider-sync-state, ingestion, and delivery-outbox/attempt aggregates with bounded windows and safe error-code summaries.
- [ ] 3.2 Add optional API-to-worker private health lookup with a strict timeout and unknown/unavailable fallback; expose statuses and quotas only.
- [ ] 3.3 Ensure metrics DTOs omit credentials, message bodies, recipient/chat identifiers, addresses, and raw JSON payloads.
- [ ] 3.4 Add tests for empty, unavailable, and populated operations metrics plus worker-health timeout/error paths.

## 4. Unlinked admin dashboard UI

- [ ] 4.1 Add a manually accessible `/admin` page with no navigation entry, `noindex` metadata, and clear loading/empty/error/unauthorized states.
- [ ] 4.2 Add Business, Accounts, and Operations sections with selectable documented UTC windows and bounded account pagination/search.
- [ ] 4.3 Label metric sources, definitions, unavailable/unknown values, and business metrics that are not currently collected.
- [ ] 4.4 Add UI tests confirming direct route behavior, authorized data rendering, pagination/filter handling, and no customer-navigation link.

## 5. Deployment documentation and verification

- [ ] 5.1 Document how an owner retrieves their authenticated account UUID, sets `ADMIN_USER_IDS` only on the API, and removes access.
- [ ] 5.2 Document the dashboard route, available metrics, privacy exclusions, known uncollected metrics, and any optional `WORKER_INTERNAL_URL` setting.
- [ ] 5.3 Run database/API/web tests, lint, typecheck, build, and diff checks; verify admin integration tests use fixtures and disclose no production data.
