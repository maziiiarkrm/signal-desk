# Publication safety safeguards

## Intent

Reduce the chance of publishing generated, machine-specific graph artifacts and
limit exposure of the local development database when running Docker Compose.

## Approaches

- **Ignore generated output and bind PostgreSQL to loopback (recommended):**
  preserves local development while avoiding accidental `graphify-out/` commits
  and access to the database from other network interfaces.
- **Delete generated output and remove the host port:** safer by default, but
  destructive to local artifacts and breaks host-based database clients.

## Design

- Add `graphify-out/` to `.gitignore`; do not delete its existing untracked files.
- Bind the Compose PostgreSQL host port to `127.0.0.1`, preserving the existing
  configurable host-port setting.
- Keep the sample database credentials for local setup; they are not production
  credentials and must not be reused in hosted environments.

## Scope and verification

Only `.gitignore` and `docker-compose.yml` will change. Verify Git ignores
`graphify-out/` and Docker Compose renders the PostgreSQL port on loopback.
