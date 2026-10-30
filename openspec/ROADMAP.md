# Wallet, Person, Coin Monitoring — V1 Roadmap

## V1 outcome

Users can organize chain-specific wallets under private people, save coins by chain and contract, monitor matching wallet activity and holdings on a scheduler, create holder/coin combo watchlists, and receive the configured email and/or Telegram notifications. This is a single V1 outcome delivered through the dependent phases below; a phase is not a substitute for the complete V1 workflow.

## Phases

| Order | OpenSpec change | Outcome | Depends on |
|---|---|---|---|
| 1 | [`v1-watchlist-catalog`](./changes/v1-watchlist-catalog/proposal.md) | Private people, named standalone wallets, and saved coins; Solana and Robinhood Chain represented as distinct networks | — |
| 2 | [`v1-chain-monitoring`](./changes/v1-chain-monitoring/proposal.md) | Five-minute scheduled holdings and buy/sell observations; Solana first, Robinhood Chain before V1 completion | Phase 1 |
| 3 | [`v1-combo-watchlists`](./changes/v1-combo-watchlists/proposal.md) | Holder/coin combos with independent ANY, ALL, and K-of-N thresholds and explicit activation/deactivation state | Phases 1–2 |
| 4 | [`v1-alert-delivery`](./changes/v1-alert-delivery/proposal.md) | Per-combo email and app-managed Telegram delivery, with idempotent episode/event notifications | Phase 3 |

## Confirmed product decisions

- A **person** is a private user-created grouping, not a claim of real-world identity or wallet ownership.
- A wallet belongs to at most one person within a user's watchlist. People can have wallets on different chains.
- A standalone wallet has a user-provided name. Attaching it to a person removes that name; detaching it requires a new name.
- A person counts once for a coin if any of that person's wallets on the coin's chain matches. A wallet on another chain is not checked for that coin.
- A coin is identified by network + contract/mint address. Resolve provider name/symbol and allow a private user alias.
- The initial V1 networks are Solana and Robinhood Chain. Solana is implemented/verified first; Robinhood Chain must be included before V1 is complete. Base and Ethereum are later-version scope.
- Scheduled checks target a five-minute cadence and observe current holdings plus buys and sells.
- A combo has two sides: **HOLDERS** (people and standalone wallets) and **COINS**. Each side has its own ANY, ALL, or K-of-N threshold. For each coin, count matching holders; then count coins that meet the holder threshold against the coin threshold.
- Matching changes generate useful updates while a combo is active. When a combo stops meeting its thresholds, send one deactivation notification; remain quiet while inactive and reactivate when the rule qualifies again.
- V1 delivery includes email and optional Telegram through an app-managed bot. Users select delivery channels per combo; users never provide a Telegram bot token.

## Verification boundary

The repository currently has FOMO, Bitquery, and PumpPortal adapters oriented to existing product capabilities; their documented coverage must not be assumed to satisfy this feature. Before committing to a provider or promising complete chain coverage, verify production network/RPC or indexer access, holdings and swap coverage, pagination/cursors, rate limits, costs, and commercial terms for Solana and Robinhood Chain. The monitoring phase records explicit unavailable/degraded/partial coverage rather than treating provider gaps as “no holdings.”

## Not in V1

- Base and Ethereum network support.
- Public or verified person identities, social identity resolution, or claims of wallet ownership.
- Trading, custody, signing, or private-key collection.
- User-supplied Telegram bot credentials.
