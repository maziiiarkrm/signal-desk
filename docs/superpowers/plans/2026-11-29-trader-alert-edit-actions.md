# Trader Alert Edit and Card Actions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give saved Trader alerts the same enabled switch, Edit alert, and Delete alert controls as saved Combo alerts, and allow editing a Trader alert's definition.

**Architecture:** Keep the existing Trader-overlap APIs. Reuse the existing form for create/edit, initialize it from a saved rule, and submit full definitions with the existing PATCH route. Reuse Combo card action styles and keep Trader's current browser delete confirmation.

**Tech Stack:** React 19, TypeScript, Next.js, Vitest, Testing Library, existing Trader-overlap PATCH API and `globals.css`.

**Spec:** `docs/superpowers/specs/2026-11-29-trader-alert-actions-design.md`

## Global Constraints

- Show an enabled switch, **Edit alert**, and red **Delete alert** button together in each Trader alert card header.
- Reuse the existing Trader alert form for editing and prefill name, selected Traders, holder threshold/K, acquisition filter, and notification channels.
- Submit edits to the existing Trader alert PATCH endpoint with the full current rule definition.
- Keep the current browser confirmation when deleting Trader alerts; do not add Combo alerts' inline delete-confirmation panel.
- Preserve scan status, saved rule history, Trader-only matching, and the existing API contract.
- Work directly on `main`, as requested; do not modify `graphify-out/`.

## Review Focus

- Edit opens a prefilled form for the chosen alert — assert name, selected Traders, threshold, filter, and channels.
- Saving edits PATCHes the chosen alert ID with the complete updated definition — assert method, URL, body, and CSRF header.
- Canceling an edit sends no mutation and exits edit mode — assert no PATCH call and the normal create action is available again.
- Enable/disable remains an enabled-state-only PATCH via an accessible switch — assert the switch's request body.
- Delete remains protected by the current browser confirmation and uses the Combo-style red Delete alert control — assert confirmation gating and request behavior.

---

### Task 1: Add Combo-style actions and editing for Trader alert cards

**Files:**
- Modify: `apps/web/src/components/trader-overlap-alerts.tsx`
- Modify: `apps/web/src/components/trader-overlap-alerts.test.tsx`
- Modify: `apps/web/src/app/globals.css`

**Interfaces:**
- Consumes: `Rule` data from `/watchlist/trader-overlap-alerts`, the existing create form state, CSRF-protected `mutate`, and the route's existing full-definition PATCH behavior.
- Produces: an Edit alert button that loads the selected rule into the existing form and submits a full-definition PATCH; an enabled switch and Edit/Delete controls styled like Combo alert actions.

- [ ] **Step 1: Write failing tests for saved-card actions and edit flow**

  Add a saved-rule test asserting the card header contains an accessible enabled switch, **Edit alert**, and **Delete alert** controls, and no footer Disable alert button. Verify the switch PATCHes only the enabled flag. Add an edit test with a saved `k_of_n` rule and notification settings: click Edit alert, assert all form values and selected Traders are restored, change a field, save, and assert a PATCH to that rule's URL with the complete definition and CSRF header. Add cancellation coverage proving Cancel edit leaves the server untouched and returns to create mode. Verify Delete alert does not issue a DELETE until the existing browser confirmation is accepted.

- [ ] **Step 2: Run the focused test and verify expected failures**

  Run: `npx --yes pnpm@9.15.9 --filter @cti/web test -- src/components/trader-overlap-alerts.test.tsx`

  Expected: FAIL because saved Trader cards have no Edit alert or switch, and there is no edit-mode PATCH form.

- [ ] **Step 3: Implement edit state, PATCH submission, and Combo-style card actions**

  In `trader-overlap-alerts.tsx`, add `editingId` and a reset helper. Edit should set form state from the selected rule (`rule.traders.map(({ person }) => person.id)`, `rule.mode`, `rule.k`, `rule.acquisition`, `rule.emailEnabled`, and `rule.telegramEnabled`) and open the form. Refactor submit to choose POST for creation or PATCH at `/backend/api/v1/watchlist/trader-overlap-alerts/${editingId}` for edits, sending `{ name, traderIds, mode, k, acquisition, emailEnabled, telegramEnabled }`. Use an update-specific notice and submit label; Cancel edit resets form state. Use a `combo-alert-actions` header group with `combo-enabled-switch`, `combo-edit-alert-button`, and `combo-delete-alert-button`; preserve the existing toggle PATCH and `window.confirm` delete behavior. If the rule being edited is deleted, reset edit mode. Add only Trader-scoped responsive styles as needed; do not change API code.

- [ ] **Step 4: Run focused tests and confirm they pass**

  Run: `npx --yes pnpm@9.15.9 --filter @cti/web test -- src/components/trader-overlap-alerts.test.tsx`

  Expected: PASS; create, edit, toggle, delete confirmation, and existing event rendering all work.

- [ ] **Step 5: Run web tests, lint, and typecheck**

  Run: `npx --yes pnpm@9.15.9 --filter @cti/web test && npx --yes pnpm@9.15.9 --filter @cti/web lint && npx --yes pnpm@9.15.9 --filter @cti/web typecheck`

  Expected: all web tests pass, ESLint exits successfully, and TypeScript reports no errors.
