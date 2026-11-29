# Focused Alerts Tabs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Alerts page's three views with dedicated Coin alerts and Trader alerts tabs, retaining saved rules and fixing the Trader tab layout.

**Architecture:** Keep the existing combo-watchlist and Trader-overlap APIs and components as separate saved-rule sources. Remove only the global History view and its client-side feed; style the existing Trader-overlap view using the current design system.

**Tech Stack:** React 19, TypeScript, Next.js, Vitest, Testing Library, shared `globals.css`.

**Spec:** `docs/superpowers/specs/2026-11-29-focused-alert-tabs-design.md`

## Global Constraints

- Provide **Coin alerts** for existing Trader+Coin watchlist rules and **Trader alerts** for standalone overlap rules.
- Show previously saved rules in their respective tab, along with rule-specific event history already returned by the APIs.
- Remove the global History tab and its notification feed from this page.
- Keep saved data, API routes, alert creation/editing, and rule-specific history intact.
- Preserve existing saved alerts and links/filters entering the Alerts page.
- Keep current accessibility semantics for tab buttons, labels, and status/error messages.
- Do not combine or migrate the two alert types into a new data model or endpoint.

## Review Focus

- Existing Coin alert rules still load in Coin alerts — test with a previously saved combo and its events.
- Existing Trader-only rules still load in Trader alerts — test with a saved overlap rule, its members, and token events.
- Switching tabs must not show the other alert type's saved data — assert each dedicated view renders only its own saved rules.
- Initial Coin/Trader filters must continue to reach the Coin alerts component — assert supplied filters are applied after tab selection.
- Empty/error/loading states on the Trader page must retain their accessible messages — verify the existing status/error markup still works; inspect their scoped styles.
- Trader rule cards need real visible styling — load the real stylesheet and assert a rendered rule card's computed style; review the narrow-screen rules for wrapping behavior.

---

### Task 1: Make Alerts a two-tab saved-rules page

**Files:**
- Modify: `apps/web/src/components/alerts-inbox.tsx`
- Modify: `apps/web/src/components/combo-watchlists.tsx:573-580`
- Modify: `apps/web/src/components/research-workspace.tsx:80-85`
- Test: `apps/web/src/components/alerts-inbox.test.tsx`
- Test: `apps/web/src/components/combo-watchlists.test.tsx`

**Interfaces:**
- Consumes: existing `ComboWatchlists` filter props, `/watchlist/combos`, and `/watchlist/trader-overlap-alerts` APIs.
- Produces: two accessible buttons labelled **Coin alerts** and **Trader alerts**; Coin alerts displays `ComboWatchlists`; Trader alerts displays `TraderOverlapAlerts`.

- [ ] **Step 1: Update tests to establish the new tabs and retained rule lists**

  In `alerts-inbox.test.tsx`, replace references to the Saved alerts and History buttons with Coin alerts. Add assertions that the History button is absent, saved combos remain in Coin alerts, and saved Trader-only rules (including recent token events) appear after selecting Trader alerts without appearing in Coin alerts. Preserve/add a test that supplied `initialFilters` are passed to the Coin alert list. In `combo-watchlists.test.tsx`, assert the section heading reads Coin alerts.

- [ ] **Step 2: Run the focused tests and confirm the new assertions fail**

  Run: `pnpm --filter @cti/web test -- src/components/alerts-inbox.test.tsx src/components/combo-watchlists.test.tsx`

  Expected: FAIL because the UI still includes History and labels the combo section Saved alerts.

- [ ] **Step 3: Update the Alerts view and remove only the global History feed**

  In `alerts-inbox.tsx`, limit `view` to `'coins' | 'traders'`, make Coin alerts the initial view, label the buttons Coin alerts and Trader alerts, and render only the corresponding saved-rule component. Remove the now-unreachable `AlertHistory` component and its history-only types/helpers/imports. Keep the existing filter state and pass it to `ComboWatchlists` unchanged. In `combo-watchlists.tsx`, rename the section heading to Coin alerts. Update the Alerts description in `research-workspace.tsx` to say users manage their saved coin and Trader alerts.

- [ ] **Step 4: Run focused tests and confirm they pass**

  Run: `pnpm --filter @cti/web test -- src/components/alerts-inbox.test.tsx src/components/combo-watchlists.test.tsx`

  Expected: PASS; both saved-rule views remain separate and History is absent.

### Task 2: Restore the Trader alerts layout

**Files:**
- Modify: `apps/web/src/app/globals.css`
- Test: `apps/web/src/components/trader-overlap-alerts.test.tsx`

**Interfaces:**
- Consumes: existing `.trader-overlap-alerts`, `.trader-alert-form`, `.trader-alert-choice`, `.trader-overlap-rule`, `.trader-overlap-members`, `.trader-overlap-events`, and `.trader-overlap-event` markup.
- Produces: responsive styling for the existing Trader alert view without changing API or component behavior.

- [ ] **Step 1: Write a failing Trader alert stylesheet regression test**

  In `trader-overlap-alerts.test.tsx`, load the actual `globals.css` into the JSDOM document and render a saved Trader rule. Assert its rule card computes to a visible bordered/padded card with rounded corners. Do not test CSS by grepping stylesheet text. Keep the test focused on the missing rendered card styling.

- [ ] **Step 2: Run the Trader alert test and confirm the style regression fails**

  Run: `pnpm --filter @cti/web test -- src/components/trader-overlap-alerts.test.tsx`

  Expected: FAIL because the rendered Trader rule card currently has no border, padding, or rounded corners.

- [ ] **Step 3: Add responsive styling for Trader alert states and saved rule cards**

  Add scoped styles in `globals.css` for the Trader alert section/header and actions; builder form, fields, and Trader choices; empty, loading, and error states; saved rule cards, status, members, and token events; and card footer actions. Reuse existing dark surfaces, borders, muted text, lime accents, and button conventions. Include narrow-screen layout rules so headers/forms/actions wrap without overflow.

- [ ] **Step 4: Run Trader alert and Alerts component tests**

  Run: `pnpm --filter @cti/web test -- src/components/trader-overlap-alerts.test.tsx src/components/alerts-inbox.test.tsx`

  Expected: PASS; stylesheet assertions, existing create/edit/event behaviors, and tab navigation all remain green.

- [ ] **Step 5: Run web lint and typecheck**

  Run: `pnpm --filter @cti/web lint && pnpm --filter @cti/web typecheck`

  Expected: both commands exit successfully.
