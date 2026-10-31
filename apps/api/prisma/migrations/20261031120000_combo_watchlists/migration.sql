-- CreateEnum
CREATE TYPE "ComboThresholdMode" AS ENUM ('any', 'all', 'k_of_n');

-- CreateEnum
CREATE TYPE "ComboEvaluationStatus" AS ENUM ('determinate', 'indeterminate');

-- CreateEnum
CREATE TYPE "ComboEventType" AS ENUM ('qualified', 'reactivated', 'activity', 'deactivated');

-- CreateTable
CREATE TABLE "ComboWatchlist" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "name" VARCHAR(64) NOT NULL,
    "normalizedName" VARCHAR(64) NOT NULL,
    "holderThresholdMode" "ComboThresholdMode" NOT NULL DEFAULT 'any',
    "holderThresholdK" INTEGER,
    "coinThresholdMode" "ComboThresholdMode" NOT NULL DEFAULT 'any',
    "coinThresholdK" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "everActivated" BOOLEAN NOT NULL DEFAULT false,
    "evaluationStatus" "ComboEvaluationStatus" NOT NULL DEFAULT 'indeterminate',
    "evaluationError" VARCHAR(64),
    "matchedCoinCount" INTEGER NOT NULL DEFAULT 0,
    "matchCounts" JSONB,
    "lastEvaluatedAt" TIMESTAMP(3),
    "lastFreshObservationAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ComboWatchlist_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ComboWatchlist_holderThreshold_check" CHECK (
      ("holderThresholdMode" = 'k_of_n' AND "holderThresholdK" > 0)
      OR ("holderThresholdMode" <> 'k_of_n' AND "holderThresholdK" IS NULL)
    ),
    CONSTRAINT "ComboWatchlist_coinThreshold_check" CHECK (
      ("coinThresholdMode" = 'k_of_n' AND "coinThresholdK" > 0)
      OR ("coinThresholdMode" <> 'k_of_n' AND "coinThresholdK" IS NULL)
    )
);

-- CreateTable
CREATE TABLE "ComboPersonMember" (
    "comboId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "personId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ComboPersonMember_pkey" PRIMARY KEY ("comboId", "personId")
);

-- CreateTable
CREATE TABLE "ComboWalletMember" (
    "comboId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "walletId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ComboWalletMember_pkey" PRIMARY KEY ("comboId", "walletId")
);

-- CreateTable
CREATE TABLE "ComboCoinMember" (
    "comboId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "coinId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ComboCoinMember_pkey" PRIMARY KEY ("comboId", "coinId")
);

-- CreateTable
CREATE TABLE "ComboEvent" (
    "id" UUID NOT NULL,
    "comboId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "type" "ComboEventType" NOT NULL,
    "sourceKey" VARCHAR(255) NOT NULL,
    "occurredAt" TIMESTAMP(3),
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ComboEvent_pkey" PRIMARY KEY ("id")
);

-- Persist source-event receipt keys even when an event is intentionally suppressed while inactive or indeterminate.
CREATE TABLE "ComboSourceReceipt" (
    "id" UUID NOT NULL,
    "comboId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "sourceKey" VARCHAR(255) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ComboSourceReceipt_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ComboWatchlist_userId_createdAt_idx" ON "ComboWatchlist"("userId", "createdAt");
CREATE UNIQUE INDEX "ComboWatchlist_id_userId_key" ON "ComboWatchlist"("id", "userId");
CREATE UNIQUE INDEX "ComboWatchlist_userId_normalizedName_key" ON "ComboWatchlist"("userId", "normalizedName");
CREATE INDEX "ComboPersonMember_userId_personId_idx" ON "ComboPersonMember"("userId", "personId");
CREATE INDEX "ComboWalletMember_userId_walletId_idx" ON "ComboWalletMember"("userId", "walletId");
CREATE INDEX "ComboCoinMember_userId_coinId_idx" ON "ComboCoinMember"("userId", "coinId");
CREATE INDEX "ComboEvent_userId_comboId_createdAt_idx" ON "ComboEvent"("userId", "comboId", "createdAt");
CREATE UNIQUE INDEX "ComboEvent_comboId_sourceKey_key" ON "ComboEvent"("comboId", "sourceKey");
CREATE INDEX "ComboSourceReceipt_userId_comboId_receivedAt_idx" ON "ComboSourceReceipt"("userId", "comboId", "receivedAt");
CREATE UNIQUE INDEX "ComboSourceReceipt_comboId_sourceKey_key" ON "ComboSourceReceipt"("comboId", "sourceKey");
CREATE UNIQUE INDEX "WatchedCoin_id_userId_key" ON "WatchedCoin"("id", "userId");
CREATE UNIQUE INDEX "WatchlistWallet_id_userId_key" ON "WatchlistWallet"("id", "userId");

ALTER TABLE "ComboWatchlist" ADD CONSTRAINT "ComboWatchlist_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ComboPersonMember" ADD CONSTRAINT "ComboPersonMember_comboId_userId_fkey"
  FOREIGN KEY ("comboId", "userId") REFERENCES "ComboWatchlist"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ComboPersonMember" ADD CONSTRAINT "ComboPersonMember_personId_userId_fkey"
  FOREIGN KEY ("personId", "userId") REFERENCES "WatchlistPerson"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ComboWalletMember" ADD CONSTRAINT "ComboWalletMember_comboId_userId_fkey"
  FOREIGN KEY ("comboId", "userId") REFERENCES "ComboWatchlist"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ComboWalletMember" ADD CONSTRAINT "ComboWalletMember_walletId_userId_fkey"
  FOREIGN KEY ("walletId", "userId") REFERENCES "WatchlistWallet"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ComboCoinMember" ADD CONSTRAINT "ComboCoinMember_comboId_userId_fkey"
  FOREIGN KEY ("comboId", "userId") REFERENCES "ComboWatchlist"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ComboCoinMember" ADD CONSTRAINT "ComboCoinMember_coinId_userId_fkey"
  FOREIGN KEY ("coinId", "userId") REFERENCES "WatchedCoin"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ComboEvent" ADD CONSTRAINT "ComboEvent_comboId_userId_fkey"
  FOREIGN KEY ("comboId", "userId") REFERENCES "ComboWatchlist"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ComboSourceReceipt" ADD CONSTRAINT "ComboSourceReceipt_comboId_userId_fkey"
  FOREIGN KEY ("comboId", "userId") REFERENCES "ComboWatchlist"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- Align legacy generated index names with the current Prisma schema.
ALTER INDEX "ChainHoldingSnapshot_network_normalizedTokenAddress_observedAt_"
  RENAME TO "ChainHoldingSnapshot_network_normalizedTokenAddress_observe_idx";
ALTER INDEX "ChainHoldingSnapshot_network_normalizedWalletAddress_normalized"
  RENAME TO "ChainHoldingSnapshot_network_normalizedWalletAddress_normal_key";
ALTER INDEX "ChainHoldingSnapshot_network_normalizedWalletAddress_observedAt"
  RENAME TO "ChainHoldingSnapshot_network_normalizedWalletAddress_observ_idx";
