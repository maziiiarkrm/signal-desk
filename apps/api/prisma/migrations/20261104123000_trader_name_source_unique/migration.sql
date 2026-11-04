DROP INDEX "WatchlistPerson_userId_normalizedName_key";

CREATE UNIQUE INDEX "WatchlistPerson_workspaceId_source_normalizedName_key"
  ON "WatchlistPerson"("workspaceId", "source", "normalizedName");

-- Preserve unknown legacy provenance, but place it in the same name-uniqueness
-- bucket as manually saved Traders. PostgreSQL otherwise treats NULLs as distinct.
CREATE UNIQUE INDEX "WatchlistPerson_workspace_name_source_key"
  ON "WatchlistPerson"("workspaceId", COALESCE("source", 'manual'), "normalizedName");
