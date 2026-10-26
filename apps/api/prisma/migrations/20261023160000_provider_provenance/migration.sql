ALTER TABLE "Trade"
  ADD COLUMN "sourceTimestamp" TIMESTAMP(3),
  ADD COLUMN "ingestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "dataMode" VARCHAR(16) NOT NULL DEFAULT 'historical';

ALTER TABLE "PositionSnapshot"
  ADD COLUMN "sourceTimestamp" TIMESTAMP(3),
  ADD COLUMN "ingestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "dataMode" VARCHAR(16) NOT NULL DEFAULT 'polled';

CREATE UNIQUE INDEX "PositionSnapshot_walletId_tokenAddress_observedAt_key"
  ON "PositionSnapshot"("walletId", "tokenAddress", "observedAt");

CREATE TABLE "ProviderSyncState" (
  "id" UUID NOT NULL,
  "provider" VARCHAR(64) NOT NULL,
  "resourceKey" VARCHAR(191) NOT NULL,
  "cursor" TEXT,
  "lastSuccessfulSyncAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProviderSyncState_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ProviderSyncState_provider_resourceKey_key"
  ON "ProviderSyncState"("provider", "resourceKey");
CREATE INDEX "ProviderSyncState_provider_lastSuccessfulSyncAt_idx"
  ON "ProviderSyncState"("provider", "lastSuccessfulSyncAt");

ALTER TABLE "Alert"
  ADD COLUMN "sourceTimestamp" TIMESTAMP(3),
  ADD COLUMN "ingestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "dataMode" VARCHAR(16) NOT NULL DEFAULT 'realtime';

ALTER TABLE "IngestionEvent"
  ADD COLUMN "sourceTimestamp" TIMESTAMP(3),
  ADD COLUMN "dataMode" VARCHAR(16) NOT NULL DEFAULT 'realtime';
