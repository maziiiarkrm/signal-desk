ALTER TABLE "EmailVerificationChallenge"
  ADD COLUMN "attemptCount" INTEGER NOT NULL DEFAULT 0;
