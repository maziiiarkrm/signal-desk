CREATE TYPE "DeliveryChannel" AS ENUM ('email', 'telegram');
CREATE TYPE "DeliverySourceType" AS ENUM ('holder_activity', 'combo_event', 'email_verification');
CREATE TYPE "DeliveryStatus" AS ENUM ('pending', 'processing', 'delivered', 'blocked', 'failed');
CREATE TYPE "DeliveryAttemptStatus" AS ENUM ('processing', 'delivered', 'retryable_failure', 'permanent_failure', 'blocked');

ALTER TABLE "ComboWatchlist"
  ADD COLUMN "emailEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "telegramEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "User" ADD COLUMN "emailVerifiedAt" TIMESTAMP(3);

CREATE TABLE "PersonDeliveryPreference" (
  "userId" UUID NOT NULL,
  "personId" UUID NOT NULL,
  "emailEnabled" BOOLEAN NOT NULL DEFAULT false,
  "telegramEnabled" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PersonDeliveryPreference_pkey" PRIMARY KEY ("userId", "personId")
);
CREATE TABLE "WalletDeliveryPreference" (
  "userId" UUID NOT NULL,
  "walletId" UUID NOT NULL,
  "emailEnabled" BOOLEAN NOT NULL DEFAULT false,
  "telegramEnabled" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WalletDeliveryPreference_pkey" PRIMARY KEY ("userId", "walletId")
);
CREATE TABLE "EmailVerificationChallenge" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "email" VARCHAR(320) NOT NULL,
  "tokenHash" CHAR(64) NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EmailVerificationChallenge_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "TelegramAccount" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "telegramUserId" VARCHAR(64) NOT NULL,
  "chatId" VARCHAR(64) NOT NULL,
  "username" VARCHAR(64),
  "linkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "TelegramAccount_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "TelegramLinkChallenge" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "tokenHash" CHAR(64) NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TelegramLinkChallenge_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "DeliveryOutbox" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "channel" "DeliveryChannel" NOT NULL,
  "sourceType" "DeliverySourceType" NOT NULL,
  "sourceId" VARCHAR(191),
  "eventKey" VARCHAR(191) NOT NULL,
  "payload" JSONB NOT NULL,
  "status" "DeliveryStatus" NOT NULL DEFAULT 'pending',
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leaseExpiresAt" TIMESTAMP(3),
  "lastAttemptAt" TIMESTAMP(3),
  "deliveredAt" TIMESTAMP(3),
  "lastErrorCode" VARCHAR(64),
  "providerMessageId" VARCHAR(191),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DeliveryOutbox_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "DeliveryAttempt" (
  "id" UUID NOT NULL,
  "outboxId" UUID NOT NULL,
  "attemptNumber" INTEGER NOT NULL,
  "status" "DeliveryAttemptStatus" NOT NULL,
  "errorCode" VARCHAR(64),
  "providerMessageId" VARCHAR(191),
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  CONSTRAINT "DeliveryAttempt_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EmailVerificationChallenge_tokenHash_key" ON "EmailVerificationChallenge"("tokenHash");
CREATE INDEX "EmailVerificationChallenge_userId_email_expiresAt_idx" ON "EmailVerificationChallenge"("userId", "email", "expiresAt");
CREATE UNIQUE INDEX "TelegramAccount_userId_key" ON "TelegramAccount"("userId");
CREATE UNIQUE INDEX "TelegramAccount_telegramUserId_key" ON "TelegramAccount"("telegramUserId");
CREATE UNIQUE INDEX "TelegramAccount_chatId_key" ON "TelegramAccount"("chatId");
CREATE UNIQUE INDEX "TelegramLinkChallenge_tokenHash_key" ON "TelegramLinkChallenge"("tokenHash");
CREATE INDEX "TelegramLinkChallenge_userId_expiresAt_idx" ON "TelegramLinkChallenge"("userId", "expiresAt");
CREATE INDEX "DeliveryOutbox_status_nextAttemptAt_createdAt_idx" ON "DeliveryOutbox"("status", "nextAttemptAt", "createdAt");
CREATE INDEX "DeliveryOutbox_userId_createdAt_idx" ON "DeliveryOutbox"("userId", "createdAt");
CREATE UNIQUE INDEX "DeliveryOutbox_userId_channel_eventKey_key" ON "DeliveryOutbox"("userId", "channel", "eventKey");
CREATE INDEX "DeliveryAttempt_outboxId_startedAt_idx" ON "DeliveryAttempt"("outboxId", "startedAt");
CREATE UNIQUE INDEX "DeliveryAttempt_outboxId_attemptNumber_key" ON "DeliveryAttempt"("outboxId", "attemptNumber");

ALTER TABLE "PersonDeliveryPreference" ADD CONSTRAINT "PersonDeliveryPreference_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PersonDeliveryPreference" ADD CONSTRAINT "PersonDeliveryPreference_personId_userId_fkey"
  FOREIGN KEY ("personId", "userId") REFERENCES "WatchlistPerson"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WalletDeliveryPreference" ADD CONSTRAINT "WalletDeliveryPreference_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WalletDeliveryPreference" ADD CONSTRAINT "WalletDeliveryPreference_walletId_userId_fkey"
  FOREIGN KEY ("walletId", "userId") REFERENCES "WatchlistWallet"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EmailVerificationChallenge" ADD CONSTRAINT "EmailVerificationChallenge_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TelegramAccount" ADD CONSTRAINT "TelegramAccount_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TelegramLinkChallenge" ADD CONSTRAINT "TelegramLinkChallenge_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DeliveryOutbox" ADD CONSTRAINT "DeliveryOutbox_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DeliveryAttempt" ADD CONSTRAINT "DeliveryAttempt_outboxId_fkey"
  FOREIGN KEY ("outboxId") REFERENCES "DeliveryOutbox"("id") ON DELETE CASCADE ON UPDATE CASCADE;
