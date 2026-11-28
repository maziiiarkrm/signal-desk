-- Check membership references after a cascading account/workspace deletion,
-- while still rejecting deletion of a Trader selected by an existing rule.
ALTER TABLE "TraderOverlapAlertTrader" DROP CONSTRAINT "TraderOverlapAlertTrader_personId_userId_fkey";
ALTER TABLE "TraderOverlapAlertTrader" ADD CONSTRAINT "TraderOverlapAlertTrader_personId_userId_fkey"
  FOREIGN KEY ("personId", "userId") REFERENCES "WatchlistPerson"("id", "userId") ON DELETE NO ACTION ON UPDATE CASCADE;
