ALTER TYPE "ComboEventType" ADD VALUE 'qualification_reminder';

CREATE TYPE "ComboNotificationFrequency" AS ENUM ('once', 'every_check', 'limited');

ALTER TABLE "ComboWatchlist"
  ADD COLUMN "notificationFrequency" "ComboNotificationFrequency" NOT NULL DEFAULT 'once',
  ADD COLUMN "notificationLimit" INTEGER,
  ADD COLUMN "notificationCount" INTEGER NOT NULL DEFAULT 0;
