## Context

The current navigation has separate Discover, Wallets, Trade History, Positions & PnL, and Live Feed destinations. `/discover` already supports FOMO/Pump.fun trader lookup; `/wallets` presents a separate wallet lookup; the wallet detail route is `/wallets/:address`. The current Live Feed page actually reads the authenticated `/api/v1/alerts` endpoint. Trade and position REST APIs may still be useful to backend/profile workflows even when their standalone pages are removed.

## Goals / Non-Goals

**Goals:**
- Provide one lookup workflow with an explicit Trader/Wallet mode selector and mode-specific provider/network selection.
- Retire the standalone Trade History and Positions & PnL frontend pages while preserving a friendly redirect for existing links.
- Make Alerts a visible destination using the existing authenticated alert list/read behavior.

**Non-Goals:**
- Delete trade/position backend APIs, database models, or stored data.
- Add coin search, new alert delivery channels, or new alert semantics.
- Change trader/wallet result data or remove wallet detail pages.

## Decisions

- **Use `/discover` as the canonical Lookup route.** Rename its visible navigation label to `Lookup`; `/wallets` redirects to `/discover?mode=wallet`. This avoids creating a second search implementation. `/wallets/:address` remains the wallet detail route.
- **Make search mode explicit.** `Search by` offers `Trader profile` and `Wallet address`. Trader mode retains FOMO/Pump.fun selection and current lookup behavior. Wallet mode selects Solana or Robinhood Chain and validates the address for that network before opening the existing detail route.
- **Remove obsolete UI destinations, not APIs.** Remove Trade History and Positions & PnL from navigation and retire their standalone pages. `/trades` and `/positions` redirect to Lookup so bookmarks do not dead-end; their backend endpoints remain unchanged.
- **Promote existing in-app alerts.** Add `/alerts` as the canonical Alerts page/nav item using the current `/api/v1/alerts` list/read API. `/feed` redirects to `/alerts`; do not create a separate Live Feed section because that page currently renders alerts rather than a distinct stream.
- **Keep other existing app sections untouched.** Overview, Watchlist, Leaderboard, Settings, trader details, and wallet details retain their current content and route contracts.

## Risks / Trade-offs

- [Users may have bookmarked retired frontend pages] → Keep redirects at `/trades`, `/positions`, `/wallets`, and `/feed`.
- [Trader and wallet modes have different inputs and validation] → Reset stale search results/errors on mode changes and keep provider/network selectors visible for the active mode.
- [The current Alerts page is generic] → Reuse its data and read-state behavior in this change; alert content/delivery improvements stay in the separate alert-delivery OpenSpec change.

## Migration Plan

- Add `/alerts` and update navigation/search mode behavior before changing redirects.
- Redirect old page routes after their existing destinations have migrated to the canonical Lookup or Alerts route.
- Leave backend endpoints and data models in place; rollback by restoring old frontend links/pages, with no database migration required.

## Open Questions

- None for the selected scope. Existing user decision: Alerts replaces Live Feed; retired page URLs redirect to Lookup.
