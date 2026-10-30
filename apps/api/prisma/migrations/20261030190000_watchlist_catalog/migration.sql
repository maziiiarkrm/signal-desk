CREATE TYPE "WatchlistNetwork" AS ENUM ('solana', 'robinhood');
CREATE TYPE "TokenMetadataStatus" AS ENUM ('resolved', 'unresolved', 'unconfigured', 'provider_error');

CREATE TABLE "WatchlistPerson" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "name" VARCHAR(64) NOT NULL,
    "normalizedName" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WatchlistPerson_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "WatchlistWallet" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "network" "WatchlistNetwork" NOT NULL,
    "address" VARCHAR(128) NOT NULL,
    "normalizedAddress" VARCHAR(128) NOT NULL,
    "label" VARCHAR(64),
    "personId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WatchlistWallet_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "WatchedCoin" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "network" "WatchlistNetwork" NOT NULL,
    "address" VARCHAR(128) NOT NULL,
    "normalizedAddress" VARCHAR(128) NOT NULL,
    "alias" VARCHAR(64),
    "metadataName" VARCHAR(191),
    "metadataSymbol" VARCHAR(64),
    "metadataSource" VARCHAR(64),
    "metadataStatus" "TokenMetadataStatus" NOT NULL DEFAULT 'unresolved',
    "metadataFetchedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WatchedCoin_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WatchlistPerson_id_userId_key" ON "WatchlistPerson"("id", "userId");
CREATE UNIQUE INDEX "WatchlistPerson_userId_normalizedName_key" ON "WatchlistPerson"("userId", "normalizedName");
CREATE INDEX "WatchlistPerson_userId_createdAt_idx" ON "WatchlistPerson"("userId", "createdAt");

CREATE UNIQUE INDEX "WatchlistWallet_userId_network_normalizedAddress_key" ON "WatchlistWallet"("userId", "network", "normalizedAddress");
CREATE INDEX "WatchlistWallet_userId_personId_createdAt_idx" ON "WatchlistWallet"("userId", "personId", "createdAt");
CREATE INDEX "WatchlistWallet_network_normalizedAddress_idx" ON "WatchlistWallet"("network", "normalizedAddress");

CREATE UNIQUE INDEX "WatchedCoin_userId_network_normalizedAddress_key" ON "WatchedCoin"("userId", "network", "normalizedAddress");
CREATE INDEX "WatchedCoin_userId_createdAt_idx" ON "WatchedCoin"("userId", "createdAt");
CREATE INDEX "WatchedCoin_network_normalizedAddress_idx" ON "WatchedCoin"("network", "normalizedAddress");

ALTER TABLE "WatchlistPerson" ADD CONSTRAINT "WatchlistPerson_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "WatchlistWallet" ADD CONSTRAINT "WatchlistWallet_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WatchlistWallet" ADD CONSTRAINT "WatchlistWallet_personId_userId_fkey"
    FOREIGN KEY ("personId", "userId") REFERENCES "WatchlistPerson"("id", "userId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WatchlistWallet" ADD CONSTRAINT "WatchlistWallet_person_label_check"
    CHECK (("personId" IS NULL AND "label" IS NOT NULL) OR ("personId" IS NOT NULL AND "label" IS NULL));

ALTER TABLE "WatchedCoin" ADD CONSTRAINT "WatchedCoin_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
