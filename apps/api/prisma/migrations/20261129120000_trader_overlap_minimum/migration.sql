-- Existing Trader alerts must not match a single Trader.
UPDATE "TraderOverlapAlert" AS alert
SET "mode" = 'k_of_n',
    "k" = 2,
    "scanStatus" = 'scanning',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE (
    alert."mode" = 'any'
    OR (alert."mode" = 'k_of_n' AND COALESCE(alert."k", 0) < 2)
)
AND (
    SELECT COUNT(*)
    FROM "TraderOverlapAlertTrader" AS member
    WHERE member."alertId" = alert."id"
) >= 2;

UPDATE "TraderOverlapAlert" AS alert
SET "enabled" = false,
    "scanStatus" = 'ready',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE (
    SELECT COUNT(*)
    FROM "TraderOverlapAlertTrader" AS member
    WHERE member."alertId" = alert."id"
) < 2;
