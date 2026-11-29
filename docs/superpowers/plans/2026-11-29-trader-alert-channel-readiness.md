# Trader Alert Channel Readiness Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Trader alert notification channels selectable only when the account's Email or Telegram setup is ready, matching Coin alerts.

**Architecture:** Fetch `/backend/api/v1/delivery/preferences` from `TraderOverlapAlerts`, derive per-channel readiness using the same rules as `ComboWatchlists`, and disable unavailable controls while showing existing Settings guidance. Preserve saved channel flags and the current Trader alert payload.

**Tech Stack:** React 19, TypeScript, Next.js, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-29-trader-alert-channel-readiness-design.md`

## Global Constraints

- Read readiness from the existing `/backend/api/v1/delivery/preferences` endpoint.
- Email is selectable only when verified and configured; Telegram is selectable only when linked and configured.
- Disable both checkboxes while readiness loads or cannot be checked.
- Show the same loading, unavailable-channel, and Settings guidance used by Coin alerts.
- Preserve saved channel values and the existing Trader alert POST/PATCH payload.
- Do not change API or delivery-worker behavior.
- Work directly on `main`, as requested; do not touch `graphify-out/`.

## Review Focus

- Verified/configured Email and linked/configured Telegram are enabled — assert each readiness predicate.
- Unverified Email and unlinked Telegram are disabled with the corresponding Settings guidance — assert the unavailable branch.
- A linked or verified channel whose sender is not configured remains disabled — assert configured is also required.
- Pending or failed readiness checks leave all channels disabled and explain why — assert loading and error states.
- Previously saved channel flags remain checked when unavailable, and remain in any full-definition PATCH — assert edit form and payload preserve them.

---

### Task 1: Gate Trader notification channels on delivery readiness

**Files:**
- Modify: `apps/web/src/components/trader-overlap-alerts.tsx`
- Modify: `apps/web/src/components/trader-overlap-alerts.test.tsx`

**Interfaces:**
- Consumes: existing `/backend/api/v1/delivery/preferences` response (`email.verified`, `email.configured`, `telegram.linked`, `telegram.configured`), Trader alert form state, and existing Settings route.
- Produces: Email/Telegram controls disabled until their channel is available, with the Combo alerts loading/error/unavailable guidance; no API payload changes.

- [ ] **Step 1: Write failing tests for readiness and preserved saved values**

  Stub the existing preferences endpoint in the create test with both channels ready. Add tests proving Email requires both `verified` and `configured`, Telegram requires both `linked` and `configured`, and an existing checked-but-unavailable flag remains checked but disabled while editing. Add pending-request and failed-request cases proving both controls remain disabled and show the corresponding guidance. Assert ready channels remain interactive and creation still submits the expected channel flags.

- [ ] **Step 2: Run the focused test and verify expected failures**

  Run: `npx --yes pnpm@9.15.9 --filter @cti/web test -- src/components/trader-overlap-alerts.test.tsx`

  Expected: FAIL because Trader alert checkboxes currently do not load or enforce delivery readiness.

- [ ] **Step 3: Fetch readiness and gate the notification controls**

  In `trader-overlap-alerts.tsx`, add delivery readiness state initialized as loading/unavailable and fetch `/backend/api/v1/delivery/preferences` on mount with effect cleanup. Treat Email as available only when `email.verified && email.configured`, and Telegram only when `telegram.linked && telegram.configured`. Disable both controls while loading or on fetch failure; otherwise disable only unavailable channels. Reuse Combo alert setup guidance and Settings links. Leave existing checked flags and POST/PATCH body unchanged; do not add backend changes.

- [ ] **Step 4: Run focused tests and confirm they pass**

  Run: `npx --yes pnpm@9.15.9 --filter @cti/web test -- src/components/trader-overlap-alerts.test.tsx`

  Expected: PASS for ready, unavailable, loading, failed-readiness, and saved-value cases.

- [ ] **Step 5: Run web tests, lint, and typecheck**

  Run: `npx --yes pnpm@9.15.9 --filter @cti/web test && npx --yes pnpm@9.15.9 --filter @cti/web lint && npx --yes pnpm@9.15.9 --filter @cti/web typecheck`

  Expected: all web tests pass, ESLint exits successfully, and TypeScript reports no errors.
