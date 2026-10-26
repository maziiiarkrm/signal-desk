CREATE TABLE "TraderProfile" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "platform" VARCHAR(32) NOT NULL,
  "handle" VARCHAR(128) NOT NULL,
  "externalProfileId" VARCHAR(191),
  "displayName" VARCHAR(191),
  "bio" TEXT,
  "avatarUrl" TEXT,
  "verified" BOOLEAN,
  "isDemo" BOOLEAN NOT NULL DEFAULT false,
  "sourceUpdatedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "TraderProfile_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "TraderProfile_platform_handle_key" ON "TraderProfile"("platform", "handle");
CREATE UNIQUE INDEX "TraderProfile_platform_externalProfileId_key" ON "TraderProfile"("platform", "externalProfileId");
CREATE INDEX "TraderProfile_platform_createdAt_idx" ON "TraderProfile"("platform", "createdAt");
CREATE INDEX "TraderProfile_handle_idx" ON "TraderProfile"("handle");

CREATE TEMP TABLE "_TraderProfileMigrationMap" ("legacyId" TEXT PRIMARY KEY, "profileId" UUID NOT NULL);
INSERT INTO "_TraderProfileMigrationMap" ("legacyId", "profileId")
SELECT "id", gen_random_uuid() FROM "Trader";
INSERT INTO "TraderProfile" ("id", "platform", "handle", "externalProfileId", "displayName", "bio", "avatarUrl", "createdAt", "updatedAt")
SELECT map."profileId", 'fomo', trader."handle", trader."handle", trader."displayName", trader."bio", trader."avatarUrl", trader."createdAt", trader."updatedAt"
FROM "Trader" trader JOIN "_TraderProfileMigrationMap" map ON map."legacyId" = trader."id";

ALTER TABLE "Wallet" DROP CONSTRAINT "Wallet_pkey";
ALTER TABLE "Wallet" ALTER COLUMN "id" TYPE UUID USING gen_random_uuid();
ALTER TABLE "Wallet" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "Wallet" ADD CONSTRAINT "Wallet_pkey" PRIMARY KEY ("id");
ALTER TABLE "Wallet" ALTER COLUMN "address" TYPE VARCHAR(128);
ALTER TABLE "Wallet" ALTER COLUMN "chain" TYPE VARCHAR(32);
ALTER TABLE "Wallet" ALTER COLUMN "platform" TYPE VARCHAR(32);
ALTER TABLE "Wallet" ADD COLUMN "normalizedAddress" VARCHAR(128);
ALTER TABLE "Wallet" ADD COLUMN "profileId" UUID;
UPDATE "Wallet" SET "chain" = 'evm' WHERE "address" ~ '^0x[0-9A-Fa-f]{40}$';
UPDATE "Wallet" SET "normalizedAddress" = CASE WHEN "chain" = 'evm' THEN lower("address") ELSE "address" END;
UPDATE "Wallet" wallet SET "profileId" = map."profileId"
FROM "_TraderProfileMigrationMap" map WHERE wallet."traderId" = map."legacyId";
ALTER TABLE "Wallet" ALTER COLUMN "normalizedAddress" SET NOT NULL;
DROP INDEX "Wallet_address_key";
CREATE UNIQUE INDEX "Wallet_chain_normalizedAddress_key" ON "Wallet"("chain", "normalizedAddress");
CREATE INDEX "Wallet_profileId_createdAt_idx" ON "Wallet"("profileId", "createdAt");
CREATE INDEX "Wallet_chain_platform_idx" ON "Wallet"("chain", "platform");
ALTER TABLE "Wallet" ADD CONSTRAINT "Wallet_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "TraderProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;
DROP TABLE "_TraderProfileMigrationMap";

ALTER TABLE "Trade" DROP CONSTRAINT "Trade_pkey";
ALTER TABLE "Trade" ALTER COLUMN "id" TYPE UUID USING gen_random_uuid();
ALTER TABLE "Trade" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_pkey" PRIMARY KEY ("id");
ALTER TABLE "Trade" ALTER COLUMN "externalId" DROP NOT NULL;
ALTER TABLE "Trade" ALTER COLUMN "externalId" TYPE VARCHAR(255);
ALTER TABLE "Trade" ALTER COLUMN "walletAddress" TYPE VARCHAR(128);
ALTER TABLE "Trade" ALTER COLUMN "platform" TYPE VARCHAR(32);
ALTER TABLE "Trade" ALTER COLUMN "tokenAddress" TYPE VARCHAR(128);
ALTER TABLE "Trade" ALTER COLUMN "side" TYPE VARCHAR(24);
ALTER TABLE "Trade" ALTER COLUMN "amount" TYPE DECIMAL(38,18);
ALTER TABLE "Trade" ALTER COLUMN "price" TYPE DECIMAL(38,18);
ALTER TABLE "Trade" ADD COLUMN "provider" VARCHAR(64) NOT NULL DEFAULT 'unknown';
ALTER TABLE "Trade" ADD COLUMN "providerTradeId" VARCHAR(191);
ALTER TABLE "Trade" ADD COLUMN "chain" VARCHAR(32) NOT NULL DEFAULT 'solana';
ALTER TABLE "Trade" ADD COLUMN "transactionId" VARCHAR(191);
ALTER TABLE "Trade" ADD COLUMN "eventIndex" INTEGER;
ALTER TABLE "Trade" ADD COLUMN "walletId" UUID;
ALTER TABLE "Trade" ADD COLUMN "traderProfileId" UUID;
ALTER TABLE "Trade" ADD COLUMN "quoteAmount" DECIMAL(38,18);
ALTER TABLE "Trade" ADD COLUMN "quoteAsset" VARCHAR(128);
ALTER TABLE "Trade" ADD COLUMN "rawPayload" JSONB;
UPDATE "Trade" trade SET "walletId" = wallet."id", "traderProfileId" = wallet."profileId", "chain" = wallet."chain", "walletAddress" = wallet."normalizedAddress"
FROM "Wallet" wallet WHERE trade."walletAddress" = wallet."address";
CREATE UNIQUE INDEX "Trade_provider_providerTradeId_key" ON "Trade"("provider", "providerTradeId");
CREATE UNIQUE INDEX "Trade_chain_transactionId_eventIndex_key" ON "Trade"("chain", "transactionId", "eventIndex");
CREATE INDEX "Trade_walletId_tradedAt_idx" ON "Trade"("walletId", "tradedAt");
CREATE INDEX "Trade_traderProfileId_tradedAt_idx" ON "Trade"("traderProfileId", "tradedAt");
CREATE INDEX "Trade_chain_tokenAddress_tradedAt_idx" ON "Trade"("chain", "tokenAddress", "tradedAt");
CREATE INDEX "Trade_platform_tradedAt_idx" ON "Trade"("platform", "tradedAt");
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "Wallet"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_traderProfileId_fkey" FOREIGN KEY ("traderProfileId") REFERENCES "TraderProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PositionSnapshot" DROP CONSTRAINT "PositionSnapshot_pkey";
ALTER TABLE "PositionSnapshot" ALTER COLUMN "id" TYPE UUID USING gen_random_uuid();
ALTER TABLE "PositionSnapshot" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "PositionSnapshot" ADD CONSTRAINT "PositionSnapshot_pkey" PRIMARY KEY ("id");
ALTER TABLE "PositionSnapshot" ALTER COLUMN "walletAddress" TYPE VARCHAR(128);
ALTER TABLE "PositionSnapshot" ALTER COLUMN "platform" TYPE VARCHAR(32);
ALTER TABLE "PositionSnapshot" ALTER COLUMN "tokenAddress" TYPE VARCHAR(128);
ALTER TABLE "PositionSnapshot" ALTER COLUMN "tokenSymbol" TYPE VARCHAR(64);
ALTER TABLE "PositionSnapshot" ALTER COLUMN "quantity" TYPE DECIMAL(38,18);
ALTER TABLE "PositionSnapshot" ALTER COLUMN "costBasis" TYPE DECIMAL(38,18);
ALTER TABLE "PositionSnapshot" ALTER COLUMN "markValue" TYPE DECIMAL(38,18);
ALTER TABLE "PositionSnapshot" ALTER COLUMN "realizedPnl" TYPE DECIMAL(38,18);
ALTER TABLE "PositionSnapshot" ALTER COLUMN "unrealizedPnl" TYPE DECIMAL(38,18);
ALTER TABLE "PositionSnapshot" ADD COLUMN "walletId" UUID;
ALTER TABLE "PositionSnapshot" ADD COLUMN "traderProfileId" UUID;
UPDATE "PositionSnapshot" position SET "walletId" = wallet."id", "traderProfileId" = wallet."profileId", "walletAddress" = wallet."normalizedAddress"
FROM "Wallet" wallet WHERE position."walletAddress" = wallet."address";
CREATE INDEX "PositionSnapshot_walletId_observedAt_idx" ON "PositionSnapshot"("walletId", "observedAt");
CREATE INDEX "PositionSnapshot_traderProfileId_observedAt_idx" ON "PositionSnapshot"("traderProfileId", "observedAt");
CREATE INDEX "PositionSnapshot_platform_tokenAddress_observedAt_idx" ON "PositionSnapshot"("platform", "tokenAddress", "observedAt");
ALTER TABLE "PositionSnapshot" ADD CONSTRAINT "PositionSnapshot_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "Wallet"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PositionSnapshot" ADD CONSTRAINT "PositionSnapshot_traderProfileId_fkey" FOREIGN KEY ("traderProfileId") REFERENCES "TraderProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "WatchlistEntry" DROP CONSTRAINT "WatchlistEntry_pkey";
ALTER TABLE "WatchlistEntry" ALTER COLUMN "id" TYPE UUID USING gen_random_uuid();
ALTER TABLE "WatchlistEntry" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "WatchlistEntry" ADD CONSTRAINT "WatchlistEntry_pkey" PRIMARY KEY ("id");
ALTER TABLE "WatchlistEntry" ALTER COLUMN "subject" TYPE VARCHAR(191);
ALTER TABLE "WatchlistEntry" ALTER COLUMN "kind" TYPE VARCHAR(32);
DROP INDEX "WatchlistEntry_subject_kind_key";
ALTER TABLE "WatchlistEntry" ADD COLUMN "userId" UUID;
CREATE UNIQUE INDEX "WatchlistEntry_userId_subject_kind_key" ON "WatchlistEntry"("userId", "subject", "kind");
CREATE INDEX "WatchlistEntry_userId_createdAt_idx" ON "WatchlistEntry"("userId", "createdAt");
CREATE INDEX "WatchlistEntry_kind_subject_idx" ON "WatchlistEntry"("kind", "subject");

CREATE TABLE "User" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "email" VARCHAR(320) NOT NULL,
  "passwordHash" VARCHAR(255) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
CREATE TABLE "UserSession" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "userId" UUID NOT NULL,
  "tokenHash" CHAR(64) NOT NULL,
  "csrfToken" CHAR(64) NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UserSession_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "UserSession_tokenHash_key" ON "UserSession"("tokenHash");
CREATE INDEX "UserSession_userId_expiresAt_idx" ON "UserSession"("userId", "expiresAt");
CREATE INDEX "UserSession_expiresAt_idx" ON "UserSession"("expiresAt");
ALTER TABLE "UserSession" ADD CONSTRAINT "UserSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "IdentityEvidence" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "profileId" UUID NOT NULL,
  "xProfileId" UUID,
  "xHandle" VARCHAR(64) NOT NULL,
  "normalizedXHandle" VARCHAR(64) NOT NULL,
  "source" VARCHAR(64) NOT NULL,
  "evidenceType" VARCHAR(64) NOT NULL,
  "sourceRecordId" VARCHAR(191),
  "confidence" DECIMAL(5,4),
  "evidenceUrl" TEXT,
  "observedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "IdentityEvidence_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "IdentityEvidence_source_sourceRecordId_key" ON "IdentityEvidence"("source", "sourceRecordId");
CREATE INDEX "IdentityEvidence_normalizedXHandle_idx" ON "IdentityEvidence"("normalizedXHandle");
CREATE INDEX "IdentityEvidence_profileId_observedAt_idx" ON "IdentityEvidence"("profileId", "observedAt");
CREATE INDEX "IdentityEvidence_xProfileId_idx" ON "IdentityEvidence"("xProfileId");
ALTER TABLE "IdentityEvidence" ADD CONSTRAINT "IdentityEvidence_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "TraderProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "IdentityEvidence" ADD CONSTRAINT "IdentityEvidence_xProfileId_fkey" FOREIGN KEY ("xProfileId") REFERENCES "TraderProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "AlertPreference" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "userId" UUID NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "platforms" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "minimumUsdValue" DECIMAL(38,18),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AlertPreference_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AlertPreference_userId_key" ON "AlertPreference"("userId");
ALTER TABLE "AlertPreference" ADD CONSTRAINT "AlertPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "Alert" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "userId" UUID NOT NULL,
  "externalId" VARCHAR(255) NOT NULL,
  "platform" VARCHAR(32) NOT NULL,
  "walletAddress" VARCHAR(128),
  "tokenAddress" VARCHAR(128) NOT NULL,
  "side" VARCHAR(24) NOT NULL,
  "occurredAt" TIMESTAMP(3) NOT NULL,
  "readAt" TIMESTAMP(3),
  "payload" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Alert_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Alert_userId_externalId_key" ON "Alert"("userId", "externalId");
CREATE INDEX "Alert_userId_readAt_occurredAt_idx" ON "Alert"("userId", "readAt", "occurredAt");
CREATE INDEX "Alert_platform_occurredAt_idx" ON "Alert"("platform", "occurredAt");
ALTER TABLE "Alert" ADD CONSTRAINT "Alert_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ProviderSyncRun" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "provider" VARCHAR(64) NOT NULL,
  "status" VARCHAR(24) NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  "cursor" TEXT,
  "recordsRead" INTEGER NOT NULL DEFAULT 0,
  "recordsWritten" INTEGER NOT NULL DEFAULT 0,
  "errorCode" VARCHAR(64),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProviderSyncRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ProviderSyncRun_provider_startedAt_idx" ON "ProviderSyncRun"("provider", "startedAt");
CREATE INDEX "ProviderSyncRun_status_startedAt_idx" ON "ProviderSyncRun"("status", "startedAt");

CREATE TABLE "IngestionEvent" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "provider" VARCHAR(64) NOT NULL,
  "externalId" VARCHAR(255) NOT NULL,
  "eventType" VARCHAR(64) NOT NULL,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processedAt" TIMESTAMP(3),
  "payload" JSONB,
  "errorCode" VARCHAR(64),
  CONSTRAINT "IngestionEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "IngestionEvent_provider_externalId_key" ON "IngestionEvent"("provider", "externalId");
CREATE INDEX "IngestionEvent_provider_receivedAt_idx" ON "IngestionEvent"("provider", "receivedAt");
CREATE INDEX "IngestionEvent_processedAt_receivedAt_idx" ON "IngestionEvent"("processedAt", "receivedAt");

CREATE TABLE "PriceSnapshot" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "chain" VARCHAR(32) NOT NULL,
  "tokenAddress" VARCHAR(128) NOT NULL,
  "price" DECIMAL(38,18) NOT NULL,
  "quoteAsset" VARCHAR(128) NOT NULL,
  "source" VARCHAR(64) NOT NULL,
  "capturedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PriceSnapshot_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PriceSnapshot_chain_tokenAddress_source_capturedAt_key" ON "PriceSnapshot"("chain", "tokenAddress", "source", "capturedAt");
CREATE INDEX "PriceSnapshot_chain_tokenAddress_capturedAt_idx" ON "PriceSnapshot"("chain", "tokenAddress", "capturedAt");

ALTER TABLE "WatchlistEntry" ADD CONSTRAINT "WatchlistEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
