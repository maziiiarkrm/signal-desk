## Why

The current watchlist is a flat `WatchlistEntry` collection. It cannot express a user-created person with multiple chain-specific wallets, cannot enforce the rule that an attached wallet is named by its person rather than by a second label, and has no saved-coin catalog. These are the data and UX foundations for the requested holder/coin monitoring workflow.

## What Changes

- Add private, user-owned **people** as organizational groupings, explicitly distinct from platform trader profiles and identity evidence.
- Make watched wallets explicit network + normalized-address records, with standalone labels and one-person-only assignment per user.
- Add a private saved-coin catalog keyed by network + contract/mint address, with provider-resolved metadata and optional user alias.
- Keep existing authentication and user ownership boundaries; preserve unrelated existing watchlist capabilities.
- Represent Solana and Robinhood Chain as distinct supported networks. Solana is the first network delivery target; Robinhood Chain is required before V1 completion.

## Capabilities

### New Capabilities

- `watchlist-catalog`: private people, chain-specific watched wallets, and saved coins.

### Modified Capabilities

None. There are no existing OpenSpec capability specs in this repository yet.

## Impact

- API: watchlist routes and validation; new user-scoped people, wallet assignment, and coin operations.
- Database: additive migrations and careful handling of legacy flat wallet entries.
- Web: watchlist management UI for people, wallets, and coins.
- Shared/provider layer: chain-aware address/asset contracts and coin metadata lookup capability.
- No scheduler, combo evaluation, or external notification delivery in this phase.
