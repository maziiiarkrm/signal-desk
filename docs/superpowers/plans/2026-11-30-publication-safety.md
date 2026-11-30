# Publication Safety Safeguards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prevent accidental staging of generated graph output and restrict the local PostgreSQL port to loopback.

**Architecture:** Add the generated output directory to Git's ignore rules and explicitly bind the Compose host port to `127.0.0.1`. Preserve existing local database credentials and the configurable host port.

**Tech Stack:** Git, Docker Compose.

**Spec:** `docs/superpowers/specs/2026-11-30-publication-safety-design.md`

## Global Constraints

- Do not delete or modify existing `graphify-out/` artifacts.
- Keep the host port configurable with `POSTGRES_HOST_PORT`, defaulting to `5432`.
- Keep the current local-only database credentials; never reuse them in hosted environments.

## Review Focus

- Existing generated graph files remain intact and Git ignores future files under `graphify-out/`.
- Default Compose port publishes only on loopback, not all interfaces.
- A custom `POSTGRES_HOST_PORT` remains supported and loopback-bound.

---

### Task 1: Ignore generated graph output

**Files:**
- Modify: `.gitignore`
- Test: `git check-ignore`

**Interfaces:**
- Consumes: Git ignore rules.
- Produces: `graphify-out/` paths ignored by Git.

- [x] **Step 1: Verify the current behavior fails the intended check**

Run: `git check-ignore -q graphify-out/graph.json`
Expected: non-zero exit status before the change.

- [x] **Step 2: Add `graphify-out/` to `.gitignore`**

- [x] **Step 3: Verify ignore behavior and preserve current files**

Run: `git check-ignore -v graphify-out/graph.json && test -f graphify-out/graph.json`
Expected: the ignore rule is reported and the existing graph file remains present.

### Task 2: Restrict the local database port to loopback

**Files:**
- Modify: `docker-compose.yml`
- Test: `docker compose config`

**Interfaces:**
- Consumes: `POSTGRES_HOST_PORT`, default `5432`.
- Produces: PostgreSQL host port bound to `127.0.0.1`.

- [x] **Step 1: Verify the current Compose mapping is not explicitly loopback-bound**

Run: `docker compose config`
Expected: the rendered PostgreSQL port has no `127.0.0.1` host IP before the change.

- [x] **Step 2: Prefix the host-port mapping with `127.0.0.1`**

Use `127.0.0.1:${POSTGRES_HOST_PORT:-5432}:5432` in `docker-compose.yml`.

- [x] **Step 3: Verify the existing override, clean default, and a custom port**

Run: `docker compose config`, `docker compose --env-file /dev/null config`, and `POSTGRES_HOST_PORT=55432 docker compose --env-file /dev/null config`
Expected: each renders with host IP `127.0.0.1`; ports remain the local `.env` override in the first config, `5432` in the clean default, and `55432` in the explicit override.
