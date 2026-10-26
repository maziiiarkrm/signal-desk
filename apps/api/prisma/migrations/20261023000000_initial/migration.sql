CREATE TABLE "Trader" (
  "id" TEXT NOT NULL,
  "handle" TEXT NOT NULL,
  "displayName" TEXT,
  "bio" TEXT,
  "avatarUrl" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Trader_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Trader_handle_key" ON "Trader"("handle");

CREATE TABLE "Wallet" (
  "id" TEXT NOT NULL,
  "address" TEXT NOT NULL,
  "chain" TEXT NOT NULL DEFAULT 'solana',
  "platform" TEXT NOT NULL,
  "traderId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Wallet_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Wallet_address_key" ON "Wallet"("address");
ALTER TABLE "Wallet" ADD CONSTRAINT "Wallet_traderId_fkey" FOREIGN KEY ("traderId") REFERENCES "Trader"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "Trade" (
  "id" TEXT NOT NULL,
  "externalId" TEXT NOT NULL,
  "walletAddress" TEXT NOT NULL,
  "platform" TEXT NOT NULL,
  "tokenAddress" TEXT NOT NULL,
  "side" TEXT NOT NULL,
  "amount" DECIMAL(30,12) NOT NULL,
  "price" DECIMAL(30,12),
  "tradedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Trade_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Trade_externalId_key" ON "Trade"("externalId");
CREATE INDEX "Trade_walletAddress_tradedAt_idx" ON "Trade"("walletAddress", "tradedAt");

CREATE TABLE "PositionSnapshot" (
  "id" TEXT NOT NULL,
  "walletAddress" TEXT NOT NULL,
  "platform" TEXT NOT NULL,
  "tokenAddress" TEXT NOT NULL,
  "tokenSymbol" TEXT,
  "quantity" DECIMAL(30,12) NOT NULL,
  "costBasis" DECIMAL(30,12),
  "markValue" DECIMAL(30,12),
  "realizedPnl" DECIMAL(30,12),
  "unrealizedPnl" DECIMAL(30,12),
  "observedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PositionSnapshot_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PositionSnapshot_walletAddress_observedAt_idx" ON "PositionSnapshot"("walletAddress", "observedAt");

CREATE TABLE "PnlSnapshot" (
  "id" TEXT NOT NULL,
  "walletAddress" TEXT NOT NULL,
  "tokenAddress" TEXT,
  "platform" TEXT NOT NULL,
  "period" TEXT NOT NULL,
  "realizedPnl" DECIMAL(30,12),
  "unrealizedPnl" DECIMAL(30,12),
  "reportedPnl" DECIMAL(30,12),
  "pnlBasis" TEXT,
  "observedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PnlSnapshot_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PnlSnapshot_period_observedAt_idx" ON "PnlSnapshot"("period", "observedAt");
CREATE INDEX "PnlSnapshot_walletAddress_observedAt_idx" ON "PnlSnapshot"("walletAddress", "observedAt");

CREATE TABLE "TradeAlert" (
  "id" TEXT NOT NULL,
  "externalId" TEXT NOT NULL,
  "walletAddress" TEXT,
  "platform" TEXT NOT NULL,
  "tokenAddress" TEXT NOT NULL,
  "side" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "occurredAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TradeAlert_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "TradeAlert_externalId_key" ON "TradeAlert"("externalId");
CREATE INDEX "TradeAlert_occurredAt_idx" ON "TradeAlert"("occurredAt");

CREATE TABLE "SyncCheckpoint" (
  "provider" TEXT NOT NULL,
  "cursor" TEXT,
  "lastRunAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SyncCheckpoint_pkey" PRIMARY KEY ("provider")
);

CREATE TABLE "WatchlistEntry" (
  "id" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WatchlistEntry_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WatchlistEntry_subject_kind_key" ON "WatchlistEntry"("subject", "kind");
