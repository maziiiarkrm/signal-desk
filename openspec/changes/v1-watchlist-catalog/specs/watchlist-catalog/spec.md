# Watchlist catalog specification

## ADDED Requirements

### Requirement: Private people are user-defined groupings

The system MUST let an authenticated user create and manage private people to group watched wallets. A person MUST NOT be represented as a verified real-world identity or as proof of wallet ownership.

#### Scenario: Create a private person

- WHEN an authenticated user creates a person with a name
- THEN the person is visible only to that user
- AND the UI identifies it as the user's own grouping

#### Scenario: Protect another user's person

- WHEN a user requests or mutates a person owned by another user
- THEN the system MUST deny the request without revealing that person's data

### Requirement: Wallets are network-specific and user-owned

The system MUST identify each watched wallet by its owner, supported network, and normalized address. The system MUST reject invalid addresses for the selected network and MUST NOT conflate addresses from different networks.

#### Scenario: Add a wallet on a selected network

- WHEN a user adds a valid address and selects Solana or Robinhood Chain
- THEN the saved wallet records that exact network and its normalized address

#### Scenario: Same address on a different network

- WHEN the same textual address is added on a different supported network
- THEN it MUST be treated as a different network-specific wallet

### Requirement: Standalone wallet labels and person assignment are mutually exclusive

The system MUST require a user-provided label for a standalone watched wallet. A wallet MAY be assigned to at most one person in a user's watchlist. An assigned wallet MUST display the person's name rather than a wallet-specific label. Assigning a wallet MUST remove its standalone label; detaching it MUST require a new label.

#### Scenario: Attach a labeled wallet to a person

- WHEN a user assigns a standalone wallet to one of their people
- THEN the wallet becomes a member of that person
- AND its prior standalone label is removed
- AND the person name is the displayed label

#### Scenario: Detach a wallet

- WHEN a user detaches a wallet from a person
- THEN the wallet returns to standalone state
- AND the user must provide a new label before the standalone wallet is saved

#### Scenario: Delete a person with attached wallets

- WHEN a user deletes a person that has attached wallets
- THEN the system requires a new standalone label for every attached wallet
- AND either detaches all wallets and deletes the person atomically or leaves all data unchanged

### Requirement: People may group wallets across networks

The system MUST allow a person to group multiple wallets, including wallets on different supported networks.

#### Scenario: Group Solana and Robinhood Chain wallets

- WHEN a user assigns one Solana wallet and one Robinhood Chain wallet to the same person
- THEN both wallets appear under that private person
- AND each wallet retains its own network identity

### Requirement: Saved coins use network and contract address as identity

The system MUST let users save coins by supported network and valid contract/mint address. Provider-resolved name and symbol MUST be distinguished from an optional user alias. The system MUST show unresolved metadata explicitly and MUST NOT fabricate token metadata.

#### Scenario: Resolve coin metadata

- WHEN metadata is available for a saved coin
- THEN the system shows provider name/symbol with source information
- AND shows any user alias as a separate private display value

#### Scenario: Metadata lookup fails

- WHEN metadata cannot be resolved
- THEN the coin is still saved using its network/address identity
- AND the system shows an explicit unresolved state without inventing a name

#### Scenario: Convert a legacy wallet entry

- WHEN a user converts a legacy wallet entry whose network was not persisted
- THEN the user must explicitly select its network and provide a new label
- AND the legacy entry is removed only after the new wallet is saved successfully

### Requirement: Existing watchlist ownership remains enforced

The system MUST scope all new people, wallet assignments, and saved coins to their owning user and MUST preserve existing authentication and watchlist authorization boundaries.

#### Scenario: List catalog resources

- WHEN a user lists people, wallets, or coins
- THEN only that user's resources are returned
