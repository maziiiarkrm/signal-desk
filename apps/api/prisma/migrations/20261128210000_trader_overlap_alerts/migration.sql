-- AlterEnum
ALTER TYPE "DeliverySourceType" ADD VALUE 'trader_overlap_event';

-- CreateTable
CREATE TABLE "TraderOverlapAlert" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "name" VARCHAR(64) NOT NULL,
    "mode" "ComboThresholdMode" NOT NULL,
    "k" INTEGER,
    "acquisition" VARCHAR(16) NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "emailEnabled" BOOLEAN NOT NULL DEFAULT false,
    "telegramEnabled" BOOLEAN NOT NULL DEFAULT false,
    "scanStatus" VARCHAR(24) NOT NULL DEFAULT 'scanning',
    "lastEvaluatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TraderOverlapAlert_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TraderOverlapAlertTrader" (
    "alertId" UUID NOT NULL,
    "personId" UUID NOT NULL,
    "userId" UUID NOT NULL,

    CONSTRAINT "TraderOverlapAlertTrader_pkey" PRIMARY KEY ("alertId","personId")
);

-- CreateTable
CREATE TABLE "TraderOverlapTokenState" (
    "alertId" UUID NOT NULL,
    "network" "WatchlistNetwork" NOT NULL,
    "tokenAddress" VARCHAR(128) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 0,
    "payload" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TraderOverlapTokenState_pkey" PRIMARY KEY ("alertId","network","tokenAddress")
);

-- CreateTable
CREATE TABLE "TraderOverlapEvent" (
    "id" UUID NOT NULL,
    "alertId" UUID NOT NULL,
    "network" "WatchlistNetwork" NOT NULL,
    "tokenAddress" VARCHAR(128) NOT NULL,
    "version" INTEGER NOT NULL,
    "type" VARCHAR(24) NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TraderOverlapEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WalletActivityCursor" (
    "id" UUID NOT NULL,
    "network" "WatchlistNetwork" NOT NULL,
    "walletAddress" VARCHAR(128) NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "cursor" JSONB NOT NULL DEFAULT '{}',
    "balancesComplete" BOOLEAN NOT NULL DEFAULT false,
    "backfillComplete" BOOLEAN NOT NULL DEFAULT false,
    "historyVerified" BOOLEAN NOT NULL DEFAULT false,
    "observedAt" TIMESTAMP(3),

    CONSTRAINT "WalletActivityCursor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WalletActivityEvent" (
    "indexId" UUID NOT NULL,
    "eventKey" VARCHAR(255) NOT NULL,
    "payload" JSONB NOT NULL,

    CONSTRAINT "WalletActivityEvent_pkey" PRIMARY KEY ("indexId","eventKey")
);

-- CreateTable
CREATE TABLE "WalletTokenAcquisitionLot" (
    "indexId" UUID NOT NULL,
    "tokenAddress" VARCHAR(128) NOT NULL,
    "quantity" VARCHAR(100) NOT NULL,
    "decimals" INTEGER NOT NULL,
    "lots" JSONB NOT NULL,

    CONSTRAINT "WalletTokenAcquisitionLot_pkey" PRIMARY KEY ("indexId","tokenAddress")
);

-- CreateIndex
CREATE INDEX "TraderOverlapAlert_workspaceId_createdAt_idx" ON "TraderOverlapAlert"("workspaceId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "TraderOverlapAlert_id_userId_key" ON "TraderOverlapAlert"("id", "userId");

-- CreateIndex
CREATE INDEX "TraderOverlapAlertTrader_personId_idx" ON "TraderOverlapAlertTrader"("personId");

-- CreateIndex
CREATE INDEX "TraderOverlapEvent_alertId_createdAt_id_idx" ON "TraderOverlapEvent"("alertId", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "TraderOverlapEvent_alertId_network_tokenAddress_version_key" ON "TraderOverlapEvent"("alertId", "network", "tokenAddress", "version");

-- CreateIndex
CREATE UNIQUE INDEX "WalletActivityCursor_network_walletAddress_key" ON "WalletActivityCursor"("network", "walletAddress");

-- AddForeignKey
ALTER TABLE "TraderOverlapAlert" ADD CONSTRAINT "TraderOverlapAlert_workspaceId_userId_fkey" FOREIGN KEY ("workspaceId", "userId") REFERENCES "Workspace"("id", "ownerUserId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TraderOverlapAlertTrader" ADD CONSTRAINT "TraderOverlapAlertTrader_alertId_userId_fkey" FOREIGN KEY ("alertId", "userId") REFERENCES "TraderOverlapAlert"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TraderOverlapAlertTrader" ADD CONSTRAINT "TraderOverlapAlertTrader_personId_userId_fkey" FOREIGN KEY ("personId", "userId") REFERENCES "WatchlistPerson"("id", "userId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TraderOverlapTokenState" ADD CONSTRAINT "TraderOverlapTokenState_alertId_fkey" FOREIGN KEY ("alertId") REFERENCES "TraderOverlapAlert"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TraderOverlapEvent" ADD CONSTRAINT "TraderOverlapEvent_alertId_fkey" FOREIGN KEY ("alertId") REFERENCES "TraderOverlapAlert"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletActivityEvent" ADD CONSTRAINT "WalletActivityEvent_indexId_fkey" FOREIGN KEY ("indexId") REFERENCES "WalletActivityCursor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletTokenAcquisitionLot" ADD CONSTRAINT "WalletTokenAcquisitionLot_indexId_fkey" FOREIGN KEY ("indexId") REFERENCES "WalletActivityCursor"("id") ON DELETE CASCADE ON UPDATE CASCADE;
