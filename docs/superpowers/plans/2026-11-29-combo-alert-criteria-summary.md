# Combo Alert Criteria Summary Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show how many selected holders must share a coin and how many selected coins must qualify directly on collapsed Combo alert cards.

**Architecture:** Resolve counts with the existing `thresholdCount` helper and render one compact summary beneath the collapsed target chips. Keep the expanded overview, matching logic, API, and shared CSS unchanged.

**Tech Stack:** React, TypeScript, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-29-combo-alert-criteria-summary-design.md`

## Global Constraints

- Show the resolved holder and coin thresholds from each saved Combo alert.
- Use “holders” because Combo alerts may include standalone wallets as well as Traders.
- Do not change alert matching, API payloads, persistence, notification behavior, card header/actions, or target chips.
- Reuse existing `.combo-threshold-summary` styling and align its text start with the HOLDERS label using the collapsed-target row's 27px left indent.

## Review Focus

- `any`, `all`, and `k_of_n` thresholds must show their effective counts; test each mode with explicit selected totals.
- Wallets count as holders alongside Traders; test a mixed Trader/wallet alert.
- Criteria must be visible without expanding the alert; test the collapsed card and confirm its expanded body remains collapsed.
- Holder threshold applies per coin while coin threshold counts qualifying coins; assert exact copy containing both distinct counts.

---

### Task 1: Render criteria on collapsed Combo cards

**Files:**
- Modify: `apps/web/src/components/combo-watchlists.tsx`
- Modify: `apps/web/src/app/globals.css`
- Test: `apps/web/src/components/combo-watchlists.test.tsx`

**Interfaces:**
- Use the existing `thresholdCount(mode, k, total)` helper for both holder and coin counts.
- Render an accessible `p.combo-threshold-summary` under `.combo-collapsed-targets` with copy: `Criteria: {requiredHolders} of {holderCount} selected holders must share each coin · {requiredCoins} of {coinCount} selected coins must qualify`.

- [x] **Step 1: Add failing component coverage** for ANY, ALL, and K-of-N threshold counts, including a standalone wallet in the holder total; assert the criteria line appears while collapsed and aligns with the HOLDERS label.
- [x] **Step 2: Run** `node_modules/.bin/vitest run --root apps/web src/components/combo-watchlists.test.tsx` and verify missing criteria first, then the 0px-vs-27px alignment mismatch.
- [x] **Step 3: Implement** the compact criteria line using resolved threshold counts in the saved-alert card; leave matching and expanded overview unchanged.
- [x] **Step 4: Run** the focused ComboWatchlists test and `node_modules/.bin/tsc --noEmit` from `apps/web`.
- [x] **Step 5: Match** `.combo-threshold-summary`'s left margin to the collapsed target row's 27px inset and verify its computed start alignment.
