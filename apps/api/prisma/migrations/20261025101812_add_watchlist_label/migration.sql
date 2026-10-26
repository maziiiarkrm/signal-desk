-- AlterTable
ALTER TABLE "Alert" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "AlertPreference" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "IdentityEvidence" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "IngestionEvent" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "PositionSnapshot" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "PriceSnapshot" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "ProviderSyncRun" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "Trade" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "TraderProfile" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "User" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "UserSession" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "Wallet" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "WatchlistEntry" ADD COLUMN     "label" VARCHAR(64),
ALTER COLUMN "id" DROP DEFAULT;
