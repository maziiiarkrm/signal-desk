CREATE TABLE "ChainHoldingSnapshot" (
    "id" UUID NOT NULL,
    "network" "WatchlistNetwork" NOT NULL,
    "walletAddress" VARCHAR(128) NOT NULL,
    "normalizedWalletAddress" VARCHAR(128) NOT NULL,
    "tokenAddress" VARCHAR(128) NOT NULL,
    "normalizedTokenAddress" VARCHAR(128) NOT NULL,
    "tokenSymbol" VARCHAR(64),
    "quantity" DECIMAL(38,18) NOT NULL,
    "provider" VARCHAR(64) NOT NULL,
    "observedAt" TIMESTAMP(3) NOT NULL,
    "sourceTimestamp" TIMESTAMP(3),
    "dataMode" VARCHAR(16) NOT NULL DEFAULT 'polled',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChainHoldingSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ChainHoldingSnapshot_network_normalizedWalletAddress_normalizedTokenAddress_observedAt_key"
    ON "ChainHoldingSnapshot"("network", "normalizedWalletAddress", "normalizedTokenAddress", "observedAt");
CREATE INDEX "ChainHoldingSnapshot_network_normalizedWalletAddress_observedAt_idx"
    ON "ChainHoldingSnapshot"("network", "normalizedWalletAddress", "observedAt");
CREATE INDEX "ChainHoldingSnapshot_network_normalizedTokenAddress_observedAt_idx"
    ON "ChainHoldingSnapshot"("network", "normalizedTokenAddress", "observedAt");

ALTER TABLE "ProviderSyncState"
    ADD COLUMN "lastAttemptAt" TIMESTAMP(3),
    ADD COLUMN "holdingsStatus" VARCHAR(24),
    ADD COLUMN "tradesStatus" VARCHAR(24),
    ADD COLUMN "lastErrorCode" VARCHAR(64);
