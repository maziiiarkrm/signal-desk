ALTER TABLE "WatchlistPerson"
  ADD COLUMN "source" VARCHAR(16),
  ADD COLUMN "providerHandle" VARCHAR(128),
  ADD COLUMN "normalizedProviderHandle" VARCHAR(128),
  ADD COLUMN "providerProfileId" VARCHAR(191),
  ADD COLUMN "providerDisplayName" VARCHAR(191),
  ADD COLUMN "providerBio" TEXT;

-- Older saves have no reliable provenance; leave it unknown rather than guessing.
ALTER TABLE "WatchlistPerson" ADD CONSTRAINT "WatchlistPerson_source_check"
  CHECK ("source" IS NULL OR "source" IN ('manual', 'fomo', 'pumpfun'));

CREATE UNIQUE INDEX "WatchlistPerson_workspaceId_source_providerProfileId_key"
  ON "WatchlistPerson"("workspaceId", "source", "providerProfileId");
CREATE UNIQUE INDEX "WatchlistPerson_workspaceId_source_normalizedProviderHandle_key"
  ON "WatchlistPerson"("workspaceId", "source", "normalizedProviderHandle");
