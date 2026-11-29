# Trader Alert Builder Layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reorganize the Trader alert builder into left-side alert settings and a right-side Trader picker, stacking the columns on narrow screens.

**Architecture:** Group all settings in a left-side wrapper and keep the existing Trader search/list as a separate right-side fieldset. Use scoped CSS grid rules on the existing form, retaining its fields, labels, selection state, and submit behavior.

**Tech Stack:** React 19, TypeScript, Next.js, Vitest, Testing Library, shared `globals.css`.

**Spec:** `docs/superpowers/specs/2026-11-29-trader-alert-layout-design.md`

## Global Constraints

- Put the full Trader picker (search field and selectable Trader rows) in the right column.
- Put Alert name, Holder threshold and optional K input, Acquisition filter, Notification channels, helper note, and Save action in the left column.
- Stack the two columns on narrow screens without horizontal overflow.
- Preserve current alert behavior, selection/search behavior, copy, and API payload.
- Render Acquisition filter with the app's `UiDropdown`, preserving its current option labels, values, and API payload.
- Add 4px between a Trader checkbox and its avatar only; leave avatar-to-name spacing unchanged.
- Work directly on `main`, as requested; do not touch the unrelated `graphify-out/` files.

## Review Focus

- Every setting, notification channel, helper note, and Save action remains on the left — assert the rendered DOM grouping.
- Trader search and selectable rows stay together on the right — assert both render inside the right picker column.
- The desktop form uses two columns — assert rendered computed layout with the actual stylesheet.
- Existing Trader selection and threshold submission still work — keep the existing component create/payload test passing.
- Acquisition filter opens the app dropdown and retains its selected enum value — assert the options and submitted `acquisition` value.
- Trader checkbox has the requested extra gap before its avatar — assert the computed 4px right margin.
- The form stacks on narrow viewports — review the scoped narrow-screen CSS and preserve single-column behavior.

---

### Task 1: Split Trader alert settings and picker into responsive columns

**Files:**
- Modify: `apps/web/src/components/trader-overlap-alerts.tsx`
- Modify: `apps/web/src/components/trader-overlap-alerts.test.tsx`
- Modify: `apps/web/src/app/globals.css`

**Interfaces:**
- Consumes: existing Trader alert form state, `UiDropdown`, Trader picker/search behavior, and submit handler.
- Produces: a `.trader-alert-settings` left column containing all alert settings and a `.trader-alert-trader-selector` right column containing Trader search and list.

- [ ] **Step 1: Write a failing layout regression test**

  In `trader-overlap-alerts.test.tsx`, render the create form with the real stylesheet and assert the form contains distinct settings and Trader-picker columns. Verify Alert name, Holder threshold, Acquisition filter, Notification channels, note, and Save are inside `.trader-alert-settings`; verify the search field and Trader rows are inside `.trader-alert-trader-selector`. Assert the rendered form uses a two-column desktop grid. In the existing create test, select `Transfer only` through Acquisition filter's app dropdown and verify the POST still submits `acquisition: 'transfer'`.

- [ ] **Step 2: Run the focused test and verify expected failure**

  Run: `npx --yes pnpm@9.15.9 --filter @cti/web test -- src/components/trader-overlap-alerts.test.tsx`

  Expected: FAIL because the settings wrapper does not exist and the current form has no distinct left/right groups.

- [ ] **Step 3: Group the form and add responsive layout styles**

  In `trader-overlap-alerts.tsx`, place Alert name, threshold/K, Acquisition filter, notification channels, helper note, and Save inside `.trader-alert-settings`. Keep `.trader-alert-trader-selector` as the separate right-side fieldset with its search and list. Use `UiDropdown` for Acquisition filter with its existing labels and values, including its app-positioned chevron. In `globals.css`, give the form a balanced two-column desktop grid, style the left settings group as a vertical grid, keep the Trader list within the right column, and switch to one column at the existing narrow-screen breakpoint. Give each Trader checkbox a 4px right margin while preserving the shared gap for avatar-to-name spacing. Do not change any input state, copy, API behavior, or field semantics.

- [ ] **Step 4: Run focused tests and confirm they pass**

  Run: `npx --yes pnpm@9.15.9 --filter @cti/web test -- src/components/trader-overlap-alerts.test.tsx`

  Expected: PASS; both groups are correctly placed and existing Trader creation behavior remains unchanged.

- [ ] **Step 5: Run web tests, lint, and typecheck**

  Run: `npx --yes pnpm@9.15.9 --filter @cti/web test && npx --yes pnpm@9.15.9 --filter @cti/web lint && npx --yes pnpm@9.15.9 --filter @cti/web typecheck`

  Expected: all web tests pass, ESLint exits successfully, and TypeScript reports no errors.
