## Why

SignalDesk has no private operator view across accounts, adoption, alert delivery, and provider/worker activity. The administrator currently has to infer business and operational health from separate Railway logs and direct database checks; an authenticated, read-only dashboard would make the data already collected visible in one place.

## What Changes

- Add a manually addressable `/admin` dashboard that is not linked from customer navigation, public landing pages, or sitemaps.
- Add server-enforced admin authorization using an explicit server-side allowlist of existing account IDs; hiding the route is not considered security.
- Provide aggregate account/workspace adoption, saved-resource, alert, delivery, ingestion, and synchronization views based only on persisted records.
- Provide a paginated, privacy-conscious account directory for authorized support and usage review.
- Explicitly distinguish available measurements from business metrics SignalDesk does not collect. Do not invent revenue, billing, user activity, or provider cost metrics.
- Keep this dashboard read-only. No account impersonation, workspace edits, email/chat content, credentials, wallet-secret data, or destructive actions are added.

## Capabilities

### New Capabilities

- `admin-operations-dashboard`: private, allowlisted operator access to aggregated business, account-adoption, alert-delivery, provider-ingestion, and synchronization data already present in SignalDesk.

### Modified Capabilities

None. Existing customer-facing workspace, watchlist, alert, and provider contracts remain unchanged.

## Impact

- Fastify API: admin authentication/authorization and aggregate, paginated read-only endpoints.
- Prisma/PostgreSQL: read existing account, workspace, watchlist, alert, outbox/attempt, ingestion, sync-run, and provider-sync records; schema changes are not assumed unless design review identifies a necessary aggregate index.
- Next.js: an unlinked `/admin` page and admin-only data views.
- Deployment: configure an explicit admin account-ID allowlist as a server-only Railway variable on the API; document how the owner finds their account ID and grants/revokes access.
- Tests: verify non-admin denial, non-disclosure, workspace-aggregate correctness, pagination, empty states, and no secret/message-body exposure.
