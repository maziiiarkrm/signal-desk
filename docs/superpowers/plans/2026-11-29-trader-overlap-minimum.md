# Trader Overlap Minimum Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ensure Trader overlap alerts only match when at least two selected Traders hold the same token.

**Architecture:** Enforce the invariant in the shared input schema and web form, retain a defensive evaluator guard, and migrate stored `any` rules to 2-of-N or disable them if they have fewer than two members.

**Tech Stack:** TypeScript, Zod, React, Vitest, Prisma, PostgreSQL SQL migration.

**Spec:** `docs/superpowers/specs/2026-11-29-trader-overlap-minimum-design.md`

## Global Constraints

- Trader overlap definitions require at least two distinct Trader IDs.
- Trader overlap threshold modes are `all` or `k_of_n`; `k_of_n` requires `2 <= k <= traderIds.length`.
- Preserve `ComboThresholdMode.any` for Combo alerts.
- Convert persisted `any` and K=1 Trader overlap alerts with at least two Traders to `k_of_n`, K=2; disable any persisted alert with fewer than two.
- Disabled legacy rules with fewer than two Traders remain editable, but cannot be re-enabled through the card switch or API until edited with two or more Traders.
- Do not change acquisition filters or notification delivery.

## Review Focus

- One selected Trader must not pass shared validation or save from the form; test schema rejection and disabled/guarded submit.
- A `k_of_n` threshold of 1 must be rejected; test schema and form minimum input value.
- A two-of-N alert remains valid and sends `mode: k_of_n, k: 2`; test API payload and web submission.
- Legacy `any` / K=1 alerts with enough members must be converted and re-scanned; test migration SQL logic by inspection and preserve explicit update fields.
- Any legacy alert with fewer than two members must be disabled; test migration SQL logic by inspection and avoid continuing evaluation.
- A disabled legacy single-Trader alert must not be re-enabled by direct API or its UI switch; test both boundaries.

---

### Task 1: Shared definition and evaluator safety

**Files:**
- Modify: `packages/shared/src/trader-overlap.ts`
- Test: `packages/shared/src/trader-overlap.test.ts`
- Modify: `apps/api/src/trader-overlap/evaluator.ts`

**Interfaces:**
- `overlapDefinitionSchema` remains the shared API parser, requiring at least two Trader IDs and allowing only `all` and `k_of_n`; K-of-N requires K >= 2.
- Evaluator skips any enabled persisted rule with fewer than two Traders.

- [x] **Step 1: Add failing schema tests** for one Trader, `mode: any`, `k_of_n` with K=1, and valid two-of-N / all-with-two definitions.
- [x] **Step 2: Run** `pnpm --filter @cti/shared test` and confirm the new invalid-definition assertions fail.
- [x] **Step 3: Implement** the minimum-two constraints in `overlapDefinitionSchema`, retaining unique-ID checks and shared enum compatibility.
- [x] **Step 4: Add an evaluator test** proving an enabled persisted rule with fewer than two Traders emits no event or match transition; implement the guard before loading/evaluating holdings.
- [x] **Step 5: Run** `pnpm --filter @cti/shared test` and the focused API evaluator test.

### Task 2: Form controls and coverage

**Files:**
- Modify: `apps/web/src/components/trader-overlap-alerts.tsx`
- Test: `apps/web/src/components/trader-overlap-alerts.test.tsx`

**Interfaces:**
- Form mode is `all | k_of_n`; initial form state is `k_of_n` with K=`2`.
- The threshold dropdown exposes only “All selected Traders” and “At least K selected Traders”.
- Required matching Traders input has minimum 2 and maximum selected Trader count; submit requires at least two selected Traders.

- [x] **Step 1: Update tests first** to assert no “Any selected Trader” option, K minimum 2, one selected Trader cannot submit, and a valid two-of-three rule still submits K=2.
- [x] **Step 2: Run** the focused Trader overlap component test and confirm the new expectations fail.
- [x] **Step 3: Update** form state, dropdown options, input bounds, validation feedback, reset, and legacy edit-prefill handling without changing acquisition or delivery fields.
- [x] **Step 4: Run** `pnpm --filter @cti/web test -- trader-overlap-alerts.test.tsx` and confirm it passes.

### Task 3: API coverage and persisted-rule migration

**Files:**
- Modify: `apps/web/src/components/trader-overlap-alerts.tsx`
- Test: `apps/web/src/components/trader-overlap-alerts.test.tsx`
- Modify: `apps/api/src/routes/trader-overlap.ts`
- Modify: `apps/api/src/routes/trader-overlap.test.ts`
- Create: `apps/api/src/trader-overlap/eligibility.test.ts`
- Create: `apps/api/src/trader-overlap/eligibility.ts`
- Create: `apps/api/prisma/migrations/20261129120000_trader_overlap_minimum/migration.sql`

**Interfaces:**
- Create/update routes reject one-Trader, `any`, and K=1 definitions through the shared schema; enabling a legacy one-Trader rule is rejected.
- Migration converts each persisted `any` / K=1 alert with at least two linked Traders to `mode='k_of_n'`, `k=2`, `scanStatus='scanning'`; it disables any alert with fewer than two linked Traders.

- [x] **Step 1: Add UI and route regression tests first**: a one-Trader saved rule has a disabled switch and remains editable; a direct API enable request for a persisted one-Trader rule returns 400. Update the DB integration test to use two valid Traders and assert one-Trader/`any`/K=1 definitions return 400 while a two-of-two definition succeeds.
- [x] **Step 2: Run** `pnpm --filter @cti/api test -- routes/trader-overlap.test.ts` with DB integration disabled/enabled as available; verify validation assertions.
- [x] **Step 3: Add the SQL migration** using correlated Trader counts: convert `any` and K=1 rules with count >= 2, set K=2 and scan status to `scanning`; disable every rule with count < 2.
- [x] **Step 4: Inspect** the migration and run schema/type checks plus focused web/shared/API tests.
