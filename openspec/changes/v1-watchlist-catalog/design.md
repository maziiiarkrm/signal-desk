## Context

The current `WatchlistEntry` is a flat user-scoped record with a generic `kind`, subject, and optional label. It does not represent a person's wallet group, a network-specific user-owned wallet, or a saved coin. The Prisma `Wallet` model is provider/trader-oriented and globally unique by chain/address, so it is not a substitute for a private watchlist association.

## Goals / Non-Goals

**Goals:**

- Add private user-authored people, chain-specific watched wallets, and saved coins.
- Preserve current owner checks and avoid implying wallet ownership or identity verification.
- Make wallet labels mutually exclusive with person assignment and keep provider metadata distinct from aliases.

**Non-Goals:**

- Public or verified person identities, identity resolution, or ownership proof.
- Scheduled polling, combo evaluation, or alert delivery; those are later changes.
- Base or Ethereum support in V1.

## Decisions

- **Keep watchlist resources user-scoped.** Model the relationship separately from global provider/trader records so private group names and assignments cannot leak across accounts. Reusing global `Wallet` and `TraderProfile` relations was rejected because they have different identity and sharing semantics.
- **Use explicit network identity.** A wallet/coin identity includes its network and normalized address. Do not use generic `evm` as an asset identity. Confirm Robinhood Chain's canonical identifier/chain ID from authoritative network/provider data instead of guessing.
- **Treat people as private groupings.** A person can contain wallets on multiple networks but is not a verified identity. This preserves the product's evidence/trust rules.
- **Clear standalone wallet labels on assignment.** A standalone wallet requires a user label; attaching it to a person removes that label, and detaching requires a new label. Keeping a hidden old label was rejected because the user asked that assigned wallets not retain a separate name.
- **Separate provider metadata from aliases.** Contract/mint address + network is stable identity; name/symbol comes from a provider and a user alias remains private and visibly distinct.
- **Save coins even when metadata is unresolved.** The stable address is sufficient to create a saved coin; display an explicit unresolved state and optional alias instead of blocking the user or inventing a token name.
- **Resolve metadata through configured chain RPC.** Use Solana's Metaplex metadata account where present and EVM `name()`/`symbol()` calls on Robinhood Chain. Both standards allow missing metadata, so unresolved is a normal result. Keep RPC URLs configurable (`SOLANA_RPC_URL`, `ROBINHOOD_RPC_URL`); Robinhood's public RPC is rate-limited and not recommended for production, and production should use a configured provider endpoint.
- **Require explicit legacy-wallet conversion.** Existing `WatchlistEntry` wallet rows do not persist the selected chain. Leave them intact until the user chooses a network and a new standalone label; convert transactionally and remove the legacy row only after the new resource is saved.
- **Require labels when deleting a person with wallets.** Deletion detaches the wallets only when the request supplies a new non-empty label for every attached wallet; otherwise reject without changing data.

## Risks / Trade-offs

- [Legacy flat wallet rows may not contain reliable network data] → Preserve the row and ask the user to confirm ambiguous entries instead of guessing.
- [Robinhood Chain metadata/network support may differ across providers] → Verify production identifiers, address rules, metadata coverage, costs, and terms before enabling it.
- [Provider metadata can be absent or stale] → Show source/freshness and an unresolved state; never fabricate a name.
- [Public RPC endpoints are rate-limited and may not meet production availability] → Permit configurable server-side endpoints and show unresolved metadata when not configured or unavailable; do not call rate-limited public endpoints in production by default.

## Migration Plan

- Add new user-owned resources and relations through additive database migrations.
- Keep existing flat watchlist records readable during rollout. Convert wallet records only after the user explicitly selects the network and provides a label.
- Deploy API compatibility before switching the web UI; remove compatibility only after existing clients no longer depend on the flat shape.
- Roll back by reverting the UI/API deployment while retaining additive data; do not delete newly collected resources during rollback.

## Open Questions

- Which production RPC provider/plan should be configured for each network? The implementation remains provider-independent and accepts configured endpoint URLs.
- Should Solana Token-2022 metadata extensions be decoded in this phase, in addition to Metaplex metadata accounts?

## Research references

- Robinhood Chain official network configuration: https://docs.robinhood.com/chain/connecting/ (mainnet chain ID `4663`; public RPC is rate-limited/not recommended for production; Alchemy is the recommended infrastructure provider).
- ERC-20 metadata methods: https://eips.ethereum.org/EIPS/eip-20 (`name` and `symbol` are optional, so RPC absence is not an error that can be interpreted as a fabricated value).
- Solana Metaplex token metadata: https://solana.com/docs/tokens/metaplex (metadata is stored in a metadata account associated with the mint; not every token necessarily has it).
