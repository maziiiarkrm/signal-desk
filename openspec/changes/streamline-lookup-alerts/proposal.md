## Why

Trader and wallet lookup currently live in separate navigation destinations even though the user wants to choose a lookup type in one workflow. Trade History and Positions/PnL are being retired from the product UI, while Alerts should become a first-class destination instead of being labeled Live Feed.

## What Changes

- Merge trader and wallet search into one Lookup page with a type selector; trader search retains the FOMO/Pump.fun provider selector and wallet search selects Solana or Robinhood Chain.
- Remove Trade History and Positions/PnL from navigation and retire their frontend pages; redirect old URLs to Lookup while leaving backend APIs intact.
- Replace the Live Feed navigation/page with Alerts, using the existing authenticated alerts API; redirect `/feed` to `/alerts`.
- Keep wallet detail routes available from Lookup results and direct links.

## Capabilities

### New Capabilities

- `unified-research-lookup`: one trader/wallet lookup workflow with mode-specific provider/network selection.
- `alerts-inbox`: a first-class Alerts destination backed by the existing per-user alert list/read behavior.

### Modified Capabilities

None. The API, database, and alert delivery model are unchanged; these are frontend navigation and presentation changes.

## Impact

- Frontend navigation and workspace components.
- `/discover` becomes the canonical Lookup route; `/wallets` redirects to wallet mode; `/trades` and `/positions` redirect to Lookup; `/alerts` becomes canonical and `/feed` redirects to it.
- No backend/API endpoint deletion or data migration.
