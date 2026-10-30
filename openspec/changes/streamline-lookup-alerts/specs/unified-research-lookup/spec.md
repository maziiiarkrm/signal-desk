## ADDED Requirements

### Requirement: Trader and wallet lookup share one page

The system MUST provide a single Lookup page with a `Search by` selector for `Trader profile` or `Wallet address`. The selected mode MUST determine which existing provider/network selector and validation rules are shown. Lookup MUST preserve the existing trader/wallet result and detail workflows.

#### Scenario: Search for a trader

- **WHEN** a user selects `Trader profile`
- **THEN** the page offers the existing FOMO and Pump.fun provider choices
- **AND** a search submits through the existing trader lookup API

#### Scenario: Search for a wallet

- **WHEN** a user selects `Wallet address`
- **THEN** the page offers Solana or Robinhood Chain
- **AND** it validates the address for the selected network before opening the existing wallet detail route

#### Scenario: Change lookup mode

- **WHEN** a user changes between trader and wallet lookup
- **THEN** the page clears stale query errors/results and shows only the active mode's controls

### Requirement: Retired research pages redirect without deleting APIs

The system MUST remove standalone Trade History, Positions & PnL, and Wallets lookup pages from primary navigation. Existing `/trades`, `/positions`, and `/wallets` page URLs MUST redirect to the canonical Lookup page. Backend trade/position APIs MUST remain unchanged.

#### Scenario: Open a retired route

- **WHEN** a user opens `/trades`, `/positions`, or `/wallets`
- **THEN** the browser is redirected to `/discover`
- **AND** the wallet list route redirects with wallet lookup selected

#### Scenario: Existing APIs remain available

- **WHEN** backend or profile workflows request existing trade/position API endpoints
- **THEN** those endpoints continue to return their existing responses

### Requirement: Existing application sections remain available

The system MUST preserve the Overview, Lookup, Watchlist, Leaderboard, Alerts, and Settings destinations and MUST retain trader and wallet detail routes. The change MUST NOT add, remove, or rename other product sections beyond the explicitly requested consolidation/removal.

#### Scenario: Open a direct detail URL

- **WHEN** a user opens an existing trader or wallet detail URL
- **THEN** that detail route continues to render its existing research workflow
