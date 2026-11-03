BEGIN;

CREATE TABLE "Workspace" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "ownerUserId" UUID NOT NULL,
  "name" VARCHAR(80) NOT NULL DEFAULT 'My workspace',
  "notificationEmail" VARCHAR(320),
  "notificationEmailVerifiedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Workspace_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Workspace_ownerUserId_key" ON "Workspace"("ownerUserId");
CREATE UNIQUE INDEX "Workspace_id_ownerUserId_key" ON "Workspace"("id", "ownerUserId");
ALTER TABLE "Workspace"
  ADD CONSTRAINT "Workspace_ownerUserId_fkey"
  FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "Workspace" ("id", "ownerUserId", "name", "notificationEmail", "notificationEmailVerifiedAt", "createdAt", "updatedAt")
SELECT
  gen_random_uuid(),
  "User"."id",
  'My workspace',
  CASE WHEN "User"."email" LIKE '%@accounts.signaldesk.invalid' THEN NULL ELSE "User"."email" END,
  CASE WHEN "User"."email" LIKE '%@accounts.signaldesk.invalid' THEN NULL ELSE "User"."emailVerifiedAt" END,
  "User"."createdAt",
  CURRENT_TIMESTAMP
FROM "User";

ALTER TABLE "WatchlistEntry" ADD COLUMN "workspaceId" UUID;
ALTER TABLE "WatchlistPerson" ADD COLUMN "workspaceId" UUID;
ALTER TABLE "WatchlistWallet" ADD COLUMN "workspaceId" UUID;
ALTER TABLE "WatchedCoin" ADD COLUMN "workspaceId" UUID;
ALTER TABLE "ComboWatchlist" ADD COLUMN "workspaceId" UUID;
ALTER TABLE "ComboPersonMember" ADD COLUMN "workspaceId" UUID;
ALTER TABLE "ComboWalletMember" ADD COLUMN "workspaceId" UUID;
ALTER TABLE "ComboCoinMember" ADD COLUMN "workspaceId" UUID;
ALTER TABLE "ComboEvent" ADD COLUMN "workspaceId" UUID;
ALTER TABLE "ComboSourceReceipt" ADD COLUMN "workspaceId" UUID;
ALTER TABLE "PersonDeliveryPreference" ADD COLUMN "workspaceId" UUID;
ALTER TABLE "WalletDeliveryPreference" ADD COLUMN "workspaceId" UUID;
ALTER TABLE "EmailVerificationChallenge" ADD COLUMN "workspaceId" UUID;
ALTER TABLE "TelegramAccount" ADD COLUMN "workspaceId" UUID;
ALTER TABLE "TelegramLinkChallenge" ADD COLUMN "workspaceId" UUID;
ALTER TABLE "DeliveryOutbox" ADD COLUMN "workspaceId" UUID;
ALTER TABLE "AlertPreference" ADD COLUMN "workspaceId" UUID;
ALTER TABLE "Alert" ADD COLUMN "workspaceId" UUID;

UPDATE "WatchlistEntry" AS target SET "workspaceId" = workspace."id"
FROM "Workspace" AS workspace WHERE target."userId" = workspace."ownerUserId";
UPDATE "WatchlistPerson" AS target SET "workspaceId" = workspace."id"
FROM "Workspace" AS workspace WHERE target."userId" = workspace."ownerUserId";
UPDATE "WatchlistWallet" AS target SET "workspaceId" = workspace."id"
FROM "Workspace" AS workspace WHERE target."userId" = workspace."ownerUserId";
UPDATE "WatchedCoin" AS target SET "workspaceId" = workspace."id"
FROM "Workspace" AS workspace WHERE target."userId" = workspace."ownerUserId";
UPDATE "ComboWatchlist" AS target SET "workspaceId" = workspace."id"
FROM "Workspace" AS workspace WHERE target."userId" = workspace."ownerUserId";
UPDATE "ComboPersonMember" AS target SET "workspaceId" = workspace."id"
FROM "Workspace" AS workspace WHERE target."userId" = workspace."ownerUserId";
UPDATE "ComboWalletMember" AS target SET "workspaceId" = workspace."id"
FROM "Workspace" AS workspace WHERE target."userId" = workspace."ownerUserId";
UPDATE "ComboCoinMember" AS target SET "workspaceId" = workspace."id"
FROM "Workspace" AS workspace WHERE target."userId" = workspace."ownerUserId";
UPDATE "ComboEvent" AS target SET "workspaceId" = workspace."id"
FROM "Workspace" AS workspace WHERE target."userId" = workspace."ownerUserId";
UPDATE "ComboSourceReceipt" AS target SET "workspaceId" = workspace."id"
FROM "Workspace" AS workspace WHERE target."userId" = workspace."ownerUserId";
UPDATE "PersonDeliveryPreference" AS target SET "workspaceId" = workspace."id"
FROM "Workspace" AS workspace WHERE target."userId" = workspace."ownerUserId";
UPDATE "WalletDeliveryPreference" AS target SET "workspaceId" = workspace."id"
FROM "Workspace" AS workspace WHERE target."userId" = workspace."ownerUserId";
UPDATE "EmailVerificationChallenge" AS target SET "workspaceId" = workspace."id"
FROM "Workspace" AS workspace WHERE target."userId" = workspace."ownerUserId";
UPDATE "TelegramAccount" AS target SET "workspaceId" = workspace."id"
FROM "Workspace" AS workspace WHERE target."userId" = workspace."ownerUserId";
UPDATE "TelegramLinkChallenge" AS target SET "workspaceId" = workspace."id"
FROM "Workspace" AS workspace WHERE target."userId" = workspace."ownerUserId";
UPDATE "DeliveryOutbox" AS target SET "workspaceId" = workspace."id"
FROM "Workspace" AS workspace WHERE target."userId" = workspace."ownerUserId";
UPDATE "AlertPreference" AS target SET "workspaceId" = workspace."id"
FROM "Workspace" AS workspace WHERE target."userId" = workspace."ownerUserId";
UPDATE "Alert" AS target SET "workspaceId" = workspace."id"
FROM "Workspace" AS workspace WHERE target."userId" = workspace."ownerUserId";

ALTER TABLE "WatchlistPerson" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "WatchlistWallet" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "WatchedCoin" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "ComboWatchlist" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "ComboPersonMember" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "ComboWalletMember" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "ComboCoinMember" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "ComboEvent" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "ComboSourceReceipt" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "PersonDeliveryPreference" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "WalletDeliveryPreference" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "EmailVerificationChallenge" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "TelegramAccount" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "TelegramLinkChallenge" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "DeliveryOutbox" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "AlertPreference" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "Alert" ALTER COLUMN "workspaceId" SET NOT NULL;

ALTER TABLE "WatchlistEntry" ADD CONSTRAINT "WatchlistEntry_workspaceId_userId_fkey"
  FOREIGN KEY ("workspaceId", "userId") REFERENCES "Workspace"("id", "ownerUserId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WatchlistPerson" ADD CONSTRAINT "WatchlistPerson_workspaceId_userId_fkey"
  FOREIGN KEY ("workspaceId", "userId") REFERENCES "Workspace"("id", "ownerUserId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WatchlistWallet" ADD CONSTRAINT "WatchlistWallet_workspaceId_userId_fkey"
  FOREIGN KEY ("workspaceId", "userId") REFERENCES "Workspace"("id", "ownerUserId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WatchedCoin" ADD CONSTRAINT "WatchedCoin_workspaceId_userId_fkey"
  FOREIGN KEY ("workspaceId", "userId") REFERENCES "Workspace"("id", "ownerUserId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ComboWatchlist" ADD CONSTRAINT "ComboWatchlist_workspaceId_userId_fkey"
  FOREIGN KEY ("workspaceId", "userId") REFERENCES "Workspace"("id", "ownerUserId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ComboPersonMember" ADD CONSTRAINT "ComboPersonMember_workspaceId_userId_fkey"
  FOREIGN KEY ("workspaceId", "userId") REFERENCES "Workspace"("id", "ownerUserId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ComboWalletMember" ADD CONSTRAINT "ComboWalletMember_workspaceId_userId_fkey"
  FOREIGN KEY ("workspaceId", "userId") REFERENCES "Workspace"("id", "ownerUserId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ComboCoinMember" ADD CONSTRAINT "ComboCoinMember_workspaceId_userId_fkey"
  FOREIGN KEY ("workspaceId", "userId") REFERENCES "Workspace"("id", "ownerUserId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ComboEvent" ADD CONSTRAINT "ComboEvent_workspaceId_userId_fkey"
  FOREIGN KEY ("workspaceId", "userId") REFERENCES "Workspace"("id", "ownerUserId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ComboSourceReceipt" ADD CONSTRAINT "ComboSourceReceipt_workspaceId_userId_fkey"
  FOREIGN KEY ("workspaceId", "userId") REFERENCES "Workspace"("id", "ownerUserId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PersonDeliveryPreference" ADD CONSTRAINT "PersonDeliveryPreference_workspaceId_userId_fkey"
  FOREIGN KEY ("workspaceId", "userId") REFERENCES "Workspace"("id", "ownerUserId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WalletDeliveryPreference" ADD CONSTRAINT "WalletDeliveryPreference_workspaceId_userId_fkey"
  FOREIGN KEY ("workspaceId", "userId") REFERENCES "Workspace"("id", "ownerUserId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EmailVerificationChallenge" ADD CONSTRAINT "EmailVerificationChallenge_workspaceId_userId_fkey"
  FOREIGN KEY ("workspaceId", "userId") REFERENCES "Workspace"("id", "ownerUserId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TelegramAccount" ADD CONSTRAINT "TelegramAccount_workspaceId_userId_fkey"
  FOREIGN KEY ("workspaceId", "userId") REFERENCES "Workspace"("id", "ownerUserId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TelegramLinkChallenge" ADD CONSTRAINT "TelegramLinkChallenge_workspaceId_userId_fkey"
  FOREIGN KEY ("workspaceId", "userId") REFERENCES "Workspace"("id", "ownerUserId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DeliveryOutbox" ADD CONSTRAINT "DeliveryOutbox_workspaceId_userId_fkey"
  FOREIGN KEY ("workspaceId", "userId") REFERENCES "Workspace"("id", "ownerUserId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AlertPreference" ADD CONSTRAINT "AlertPreference_workspaceId_userId_fkey"
  FOREIGN KEY ("workspaceId", "userId") REFERENCES "Workspace"("id", "ownerUserId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Alert" ADD CONSTRAINT "Alert_workspaceId_userId_fkey"
  FOREIGN KEY ("workspaceId", "userId") REFERENCES "Workspace"("id", "ownerUserId") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "WatchlistEntry_workspaceId_createdAt_idx" ON "WatchlistEntry"("workspaceId", "createdAt");
CREATE INDEX "WatchlistPerson_workspaceId_createdAt_idx" ON "WatchlistPerson"("workspaceId", "createdAt");
CREATE INDEX "WatchlistWallet_workspaceId_createdAt_idx" ON "WatchlistWallet"("workspaceId", "createdAt");
CREATE INDEX "WatchedCoin_workspaceId_createdAt_idx" ON "WatchedCoin"("workspaceId", "createdAt");
CREATE INDEX "ComboWatchlist_workspaceId_createdAt_idx" ON "ComboWatchlist"("workspaceId", "createdAt");
CREATE INDEX "ComboEvent_workspaceId_createdAt_idx" ON "ComboEvent"("workspaceId", "createdAt");
CREATE INDEX "DeliveryOutbox_workspaceId_createdAt_idx" ON "DeliveryOutbox"("workspaceId", "createdAt");
CREATE INDEX "Alert_workspaceId_readAt_occurredAt_idx" ON "Alert"("workspaceId", "readAt", "occurredAt");
CREATE UNIQUE INDEX "TelegramAccount_workspaceId_key" ON "TelegramAccount"("workspaceId");
CREATE UNIQUE INDEX "AlertPreference_workspaceId_key" ON "AlertPreference"("workspaceId");

COMMIT;
