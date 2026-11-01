CREATE TABLE "XOAuthAccount" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "xUserId" VARCHAR(32) NOT NULL,
  "username" VARCHAR(64) NOT NULL,
  "displayName" VARCHAR(191),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "XOAuthAccount_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "XOAuthAccount_userId_key" ON "XOAuthAccount"("userId");
CREATE UNIQUE INDEX "XOAuthAccount_xUserId_key" ON "XOAuthAccount"("xUserId");
CREATE INDEX "XOAuthAccount_username_idx" ON "XOAuthAccount"("username");

ALTER TABLE "XOAuthAccount"
  ADD CONSTRAINT "XOAuthAccount_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
