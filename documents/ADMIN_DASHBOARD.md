# Admin operations dashboard

The manually addressable `/admin` page is a private, read-only operator console.
It is not linked from customer navigation and sends `noindex` metadata, but
those are not security controls: every admin API request requires a valid
SignalDesk session and a matching server-side SignalDesk UUID, linked X account
ID, or linked X username allowlist.

## Grant or revoke access

1. Sign in to SignalDesk with the account that should receive access.
2. Make sure you are signed in as the intended X account. You can verify the
   linked handle in the browser console:

   ```js
   fetch('/backend/api/v1/auth/me')
     .then((response) => response.json())
     .then(({ data }) => {
       const user = data?.user;
       console.log('Signed in X username:', user?.xUsername);
       console.log('Stable X account ID:', user?.xUserId);
     })
   ```

   For this account, set `ADMIN_X_USERNAMES=maziiiarkrm`. The API compares this
   against the username on the signed-in account's stored X OAuth identity; it
   does not trust a username supplied by the browser. X usernames can change
   or be reassigned, so `ADMIN_X_USER_IDS` (numeric, stable X account IDs) is a
   safer alternative if you want the grant tied to the underlying X account.
3. Set this API environment variable (comma-separated for multiple operators):

   ```env
   ADMIN_X_USERNAMES=maziiiarkrm
   ```

   On Railway, set it on the **API service only**. Do not set
   it on the web or worker, and never use a `NEXT_PUBLIC_` variable. Restart/
   redeploy the API after changing it. For local development, put it in the
   repository-root `.env` and restart `pnpm dev`. `ADMIN_USER_IDS` with
   SignalDesk UUIDs remains available for accounts without X OAuth.
4. While signed in as an allowlisted user, visit `/admin` directly.

To revoke access, remove the username from `ADMIN_X_USERNAMES` (or the X ID or
SignalDesk UUID from its corresponding allowlist), then restart/redeploy the
API. Missing or malformed entries fail closed for that allowlist. Admin
access attempts log the request ID, outcome, and authenticated SignalDesk user
UUID; credentials and request payloads are not logged.

## Dashboard data

The dashboard has three sections:

- **Business** — account/workspace totals, signup counts over rolling 24-hour,
  7-day, or 30-day UTC windows, X-linked accounts, verified notification
  addresses (boolean only), Telegram-linked workspaces, saved coins/Traders/
  standalone wallets, alerts, and current adoption ratios. Signup windows use
  `User.createdAt`. Adoption denominators are distinct accounts with saved
  resources divided by all accounts, or workspaces with enabled alerts divided
  by all workspaces.
- **Accounts** — searchable (account UUID or X username), cursor-paginated
  directory with at most 50 rows per request and account usage summaries.
  Creation dates, non-clickable public X and Telegram usernames, email
  verification, and resource/alert counts are included. Email is masked in the
  table; hover over a verified address to reveal its full value.
- **Operations** — founder metrics for saved coins/Traders, alert rules, and
  accounts with multiple rules; UTC growth trends compared with the prior
  equal-length window; setup milestones for the selected signup cohort; and
  email/Telegram delivery outcomes. The completion rate is delivered attempts
  divided by delivered plus failed attempts; blocked and in-progress attempts
  are shown separately. It also shows current delivery queue status; last outbox
  update/attempt; and sync, ingestion, and provider diagnostics. A due pending
  delivery overdue by 15 minutes or a processing delivery with no update for
  15 minutes triggers a red warning. Old last
  activity alone is not an alert when the queue is empty. Windowed diagnostics
  use the selected rolling UTC window; current queue and provider state are
  independent of it.

Zero means no matching persisted rows; unavailable or unknown means the source
could not be observed. The optional worker-health lookup is made by the API
server, not the browser. Set `WORKER_INTERNAL_URL` only on the API if it can
reach the worker's private `/health` route. The lookup has a 1.5-second timeout;
an absent or unreachable worker is shown as unknown, while database-backed
operations metrics continue to load. Only selected status labels and
subscription quotas are exposed.

## Privacy and limitations

Responses are explicit summaries, not serialized database records. Contact
emails are returned only to allowlisted administrators for the account
directory and are masked in the UI until hover. Internal X-auth placeholder
addresses, wallet addresses, session or CSRF values, credentials, Telegram
IDs/chat IDs, message bodies, verification codes, delivery recipients, raw
provider/event/outbox JSON, and raw errors are excluded. The page is read-only:
it has no impersonation, edit, delete, or unrestricted export action.

SignalDesk does not currently collect authoritative revenue, billing or plan
data, provider spend, email opens/bounces, or reliable active-user/session
recency. These are explicitly labeled not tracked; `UserSession.lastSeenAt` is
not used as an activity heartbeat. The dashboard supplements but does not
replace Railway deployment and worker logs.
