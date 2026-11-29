# Trader Alert Builder Controls Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring the Trader alert builder's threshold dropdown and Trader picker in line with the other alert builder while preserving Trader-only behavior.

**Architecture:** Reuse `UiDropdown` for the threshold control and the existing Combo alert selector/list styles for a searchable Trader-only picker. Keep the same selected Trader IDs, threshold values, and API payload; do not add wallet choices.

**Tech Stack:** React 19, TypeScript, Next.js, Vitest, Testing Library, shared `globals.css`.

**Spec:** `docs/superpowers/specs/2026-11-29-trader-threshold-dropdown-design.md`

## Global Constraints

- Use the exact threshold option labels **Any selected Trader**, **All selected Traders**, and **At least K selected Traders**.
- Label the K input **Required matching Traders**.
- Show the saved Trader picker as a searchable, full-width list with checkbox, avatar, name, and wallet-count detail.
- Do not offer standalone wallets in Trader-only alerts.
- Preserve threshold values (`any`, `all`, `k_of_n`), POST payload behavior, and selection state when filtering.
- Keep the separate Acquisition filter native and unchanged.

## Review Focus

- Choosing `k_of_n` still submits `mode: 'k_of_n'` and the numeric K — assert the POST payload in the create test.
- Searching filters names but does not clear previous selections — select, filter away, clear, and assert both checked rows.
- A search with no matching Traders communicates the empty result — assert the no-results message.
- Each available Trader is selectable and shows its wallet count; no standalone wallet is offered — assert row text and choice count.
- An empty saved-Trader catalog retains its guidance and blocks saving — assert the existing message and disabled submit.

---

### Task 1: Match Trader alert controls to existing alert-builder patterns

**Files:**
- Modify: `apps/web/src/components/trader-overlap-alerts.tsx`
- Modify: `apps/web/src/components/trader-overlap-alerts.test.tsx`
- Modify: `apps/web/src/app/globals.css`

**Interfaces:**
- Consumes: existing `UiDropdown`, `TraderAvatar`, Combo selector/list styles, the catalog's `people` entries, and the existing Trader-overlap alert API.
- Produces: accessible Holder threshold combobox/options with the exact labels above; a searchable Trader-only list whose selected IDs continue to populate the existing `traderIds` POST field.

- [ ] **Step 1: Write failing tests for the new controls**

  Update the create test to open the custom Holder threshold combobox, assert all three exact option labels, choose **At least K selected Traders**, enter K through **Required matching Traders**, and still assert the current POST payload. Add a picker test with several saved Traders that checks row/avatar/wallet-count content, filters the list by name, selects a second Trader, clears the search, and verifies both selections remain checked. Assert the no-results message for a non-matching query and that no wallet choices are rendered. Add an empty-catalog assertion for the existing Watchlist guidance and disabled submit.

- [ ] **Step 2: Run the focused tests and verify expected failures**

  Run: `npx --yes pnpm@9.15.9 --filter @cti/web test -- src/components/trader-overlap-alerts.test.tsx`

  Expected: FAIL because the Holder threshold is a native select with abbreviated labels and the Trader picker has no search/list rows.

- [ ] **Step 3: Implement the custom threshold dropdown and searchable Trader list**

  In `trader-overlap-alerts.tsx`, render `UiDropdown` with values `any`, `all`, and `k_of_n`; update its labels and the conditional K input label exactly as specified. Add `traderSearch` state and filter `people` by a case-insensitive name substring. Replace the inline Trader chips with a fieldset/search/list layout patterned on the Combo alert Trader selector; list rows show each Trader's checkbox, avatar, name, and `Trader · N wallet(s)` detail. Preserve selection state outside the filtered view and the existing empty-catalog message; show `No Traders match this search.` when a non-empty catalog has no visible matches. Add only scoped CSS needed where the Trader form's existing fieldset rules conflict with the shared selector/list styles. Keep Acquisition filter and API body unchanged.

- [ ] **Step 4: Run focused tests and confirm they pass**

  Run: `npx --yes pnpm@9.15.9 --filter @cti/web test -- src/components/trader-overlap-alerts.test.tsx`

  Expected: PASS; the new controls work and the existing Trader alert behavior remains green.

- [ ] **Step 5: Run web tests, lint, and typecheck**

  Run: `npx --yes pnpm@9.15.9 --filter @cti/web test && npx --yes pnpm@9.15.9 --filter @cti/web lint && npx --yes pnpm@9.15.9 --filter @cti/web typecheck`

  Expected: all web tests pass, ESLint exits successfully, and TypeScript reports no errors.
