## Context

SignalDesk is a pnpm monorepo with a Next.js web app, Fastify API, worker, and PostgreSQL/Prisma. Customer accounts authenticate through an HttpOnly session cookie; the web BFF supplies the API bearer token to the API. The API already has `requireUser`, workspace ownership, provider status, and reporting data across `User`, `Workspace`, saved watchlist models, `ComboWatchlist`, `Alert`, `DeliveryOutbox`/`DeliveryAttempt`, `IngestionEvent`, `ProviderSyncRun`, `ProviderSyncState`, trades, profiles, and snapshots.

There is no admin role, billing integration, subscription table, payment history, or trustworthy activity heartbeat today. `UserSession.lastSeenAt` is initialized but not refreshed on requests, so it cannot be used as a reliable active-user measure. The dashboard must report what is actually stored and identify missing business telemetry instead of estimating it.

## Goals / Non-Goals

**Goals:**
- Give specifically allowlisted operators a private, manually addressable `/admin` operations and business overview.
- Aggregate signup, workspace adoption, watchlist, alert, delivery, ingestion, and provider synchronization data already stored in PostgreSQL.
- Offer a bounded, paginated account directory and account-level usage summary without weakening workspace privacy in customer APIs.
- Make administrator-only API authorization the security boundary; unlisted navigation and no-index metadata are defense-in-depth only.
- Keep all metrics traceable to source tables, UTC windows, and explicit definitions.

**Non-Goals:**
- Billing, subscription tiers, revenue, provider spend, email opens/bounces, or conversion funnels: those data are not collected today.
- True DAU/WAU/MAU, session recency, or “active user” claims based on stale `UserSession.lastSeenAt`.
- Impersonation, editing/deleting customer data, raw wallet exports, access to passwords/session tokens, verification codes, notification bodies, provider credentials, or unmasked contact emails.
- Replacing Railway deployment/worker logs or adding a general-purpose analytics warehouse.

## Decisions

### Admin identity and authorization

- Add server-only `ADMIN_USER_IDS`, a comma-separated allowlist of existing SignalDesk user UUIDs, to the API configuration. The application does not infer admin status from an email domain, X username, query parameter, client flag, or possession of the general API bearer token.
- Resolve the current user through the existing session and `requireUser`; admin handlers then require the session user's UUID to match the allowlist. Missing/malformed allowlist configuration fails closed. Authenticated non-admins receive a non-disclosing not-found response; unauthenticated requests retain the standard authentication response.
- The `/admin` page is omitted from all navigation, marketing links, sitemap, and search indexing. Direct URL access still invokes the same server-side authorization; hiding the page is not treated as protection.
- Bootstrap instructions use the current user's ID from authenticated `GET /api/v1/auth/me`, then configure that UUID on the API service in Railway. No database role column or migration is needed for the first admin.

**Alternative considered:** adding `User.isAdmin` and managing roles in the database. Rejected for the initial single-owner console: it requires a privileged bootstrap/migration path and is harder to provision safely than deployment-controlled allowlisting. A future multi-operator system can replace the allowlist with audited database roles.

### API boundary and response shapes

- Add isolated read-only routes under `/api/v1/admin`: overview, accounts (cursor-paginated/searchable), account detail/usage, and operations. Every route performs both session authentication and admin authorization before database reads.
- The browser continues to use the existing same-origin `/backend/*` BFF; no database access, Railway token, or provider key is sent to the client.
- Return explicit DTOs assembled from aggregate queries rather than serializing Prisma models. Bound time windows and page size; use indexed/grouped/SQL aggregate queries rather than loading all rows into application memory.
- Public provider configuration is represented as booleans/capability labels only. Worker health may be fetched from an optional server-only `WORKER_INTERNAL_URL` with a short timeout; absent/unreachable worker health is shown as unknown, never as healthy. The API must not make this call on every dashboard card request if it can be fetched once per overview request.

**Alternative considered:** querying PostgreSQL directly from Next.js or exposing existing internal worker endpoints to the browser. Rejected because it bypasses the API's auth boundary and risks leaking internal credentials or cross-workspace data.

### Dashboard information architecture

- Use top-level sections/cards for **Business**, **Accounts**, and **Operations** at `/admin`.
- Business overview includes total accounts/workspaces; signup counts for selectable 24-hour, 7-day, and 30-day UTC windows; X-linked accounts; verified notification email; Telegram-linked workspaces; watched coins, Traders, and standalone wallets; saved/enabled/active alerts; and watchlist/alert adoption rates with documented denominators.
- Accounts is a bounded, cursor-paginated directory searchable by account UUID or X username. Show account/workspace creation dates, X display identity, email-verification and Telegram-linked booleans, and per-account resource/alert counts. Mask contact email if shown; do not display internal X-auth placeholder addresses.
- Operations includes provider-configuration status (not secrets), latest worker health when reachable, sync-run status/records/error codes, ingestion volumes and processing errors by provider/type/data mode, and outbox counts by channel/status plus recent error-code counts and oldest pending age. Do not return payload bodies or recipient addresses.
- Each metric has a label/help note naming its table/source and time window. Unknown, unavailable, and zero are distinct states.
- Explicitly show that revenue, plan/billing, true active-user metrics, and provider spend are not tracked yet.

**Alternative considered:** a single dashboard with a giant customer table. Rejected because it obscures operational issues and encourages unbounded PII exposure; use aggregate overview plus deliberate, paginated drill-down.

### Privacy, observability, and data minimization

- Access attempts to admin endpoints are logged with request ID, allow/deny outcome, and administrator user UUID; never log session cookies, API tokens, contact email values, wallet addresses, or query/body payloads.
- Outbox/ingestion operational views may include status, counts, timestamps, provider/type, retry counts, and bounded error codes only. Exclude JSON payloads, email recipient, email body/verification code, Telegram IDs/chat IDs, API keys, and wallet addresses.
- Signup cohorts use `User.createdAt`; workspace notification verification and Telegram linkage use persisted booleans/timestamps. Do not label `Workspace.updatedAt` or stale session fields as last user activity.
- Admin summary aggregates are global by design; customer-facing APIs and UI remain workspace-scoped and unchanged.

## Risks / Trade-offs

- [A forgotten or mistyped allowlist locks out the admin] → Fail closed, validate UUID entries, document retrieving the authenticated account UUID, and cover missing/invalid configuration in tests.
- [A hidden URL may be assumed to be secure] → Enforce allowlist checks at every API request and page data load; test direct-route and direct-API access as non-admin.
- [Large event/outbox tables could make dashboard queries expensive] → Bound recent windows and pagination, prefer indexed aggregates, and add only evidence-backed indexes after query-plan review.
- [Admin views could leak customer secrets or private workspace data] → Define explicit DTOs, mask contact details, omit raw payloads/addresses/secrets, and test response schemas for forbidden fields.
- [Operators may interpret stored event volume as complete provider coverage] → Show source, window, status, and provider limitations alongside every metric.
- [Business users may assume revenue/active-user charts are authoritative] → Show “not tracked” until billing and reliable activity instrumentation exist; do not substitute inferred values.
- [Worker health may be unavailable over private networking] → Make health optional/unknown; database-backed sync and delivery records remain independently visible.

## Migration Plan

1. Configure `ADMIN_USER_IDS` on the API service with the owner's existing authenticated user UUID; confirm API and worker internal service connectivity if worker health is enabled.
2. Deploy the API with the admin endpoints first. Existing endpoints and schema remain unchanged.
3. Deploy the web UI. Visit `/admin` directly while signed in as an allowlisted account.
4. Verify an unlisted authenticated account and an unauthenticated request receive no admin data.
5. Rollback by reverting the web/API deployment and removing `ADMIN_USER_IDS`; no database migration or customer-data rewrite is required.

## Open Questions

- None blocking for the initial implementation. Billing/revenue, reliable user activity tracking, configurable operator roles, and administrative actions are intentionally deferred.
