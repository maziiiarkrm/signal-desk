# Combo watchlists specification

## ADDED Requirements

### Requirement: Combos contain private holders and saved coins

The system MUST let users create private combos containing selected people and/or standalone wallets as HOLDERS and selected saved coins as COINS. A combo MUST contain at least one holder and one coin, and every referenced resource MUST belong to the same user.

#### Scenario: Create a combo

- WHEN a user selects owned holders and owned coins for a combo
- THEN the system stores the combo and its membership privately for that user

#### Scenario: Reference a resource owned by another user

- WHEN a combo mutation references another user's holder or coin
- THEN the system rejects the mutation without exposing the referenced resource

### Requirement: Holder and coin thresholds are independent

The system MUST allow each combo to configure an independent ANY, ALL, or K-of-N threshold for HOLDERS and for COINS. K MUST be an integer between one and the number of selected members on that side.

#### Scenario: K-of-N holders and all coins

- WHEN a combo is configured for 3 of 5 holders and all 2 selected coins
- THEN each coin qualifies only when at least 3 selected holders match it
- AND the combo qualifies only when both selected coins qualify

#### Scenario: Invalid threshold

- WHEN a user chooses K outside the valid range or removes members making K invalid
- THEN the system rejects or requires correction of the rule
- AND MUST NOT silently change its meaning

### Requirement: Holder/coin matches are chain-aware

The system MUST match a standalone wallet against a coin only on the same network. A person MUST match a coin when at least one of that person's wallets on the coin's network matches, and MUST count no more than once for that coin.

#### Scenario: Person has wallets on multiple networks

- WHEN evaluating a Solana coin for a person with Solana and Robinhood Chain wallets
- THEN only the Solana wallet can contribute to that person's match

#### Scenario: Multiple wallets for one person match

- WHEN multiple same-network wallets attached to one person match the same coin
- THEN the person contributes one holder match for that coin

#### Scenario: Reject a person and their wallet as duplicate holders

- WHEN a combo selects a person and a wallet currently assigned to that person
- THEN the system rejects the combo mutation
- AND WHEN a standalone wallet selected by a combo is assigned to a selected person
- THEN the system rejects the wallet assignment without changing either resource

### Requirement: Combo state follows observed buys and holdings

The system MUST treat an observed qualifying buy or current holding as a holder/coin match. A matching sell MUST update the holder's current match state. The system MUST distinguish stale/unavailable observations from a confirmed non-match.

#### Scenario: Buy reaches the threshold

- WHEN a new buy causes the holder and coin thresholds to be satisfied
- THEN the combo enters active state and emits one qualification event

#### Scenario: Provider data is unavailable

- WHEN required observations are stale, partial, or unavailable
- THEN the combo evaluation is marked indeterminate/degraded
- AND MUST NOT treat missing data as a confirmed non-match

#### Scenario: Required holdings become stale

- WHEN any required same-network wallet/coin holdings observation is unsupported, unavailable, or older than 15 minutes
- THEN the combo is shown as indeterminate and retains its last known active/inactive state
- AND no qualification, activity, or deactivation event is emitted while it remains indeterminate
- AND the combo is reevaluated when fresh supported holdings arrive

### Requirement: Active combo changes produce bounded notifications

The system MUST emit an event when a combo first qualifies, when a new qualifying holder buy or matching sell occurs while active, and once when the combo becomes inactive. It MUST remain quiet while inactive and emit a new qualification event if it later reactivates.

#### Scenario: Additional holder buys while combo remains active

- WHEN a new selected holder buys a selected coin while the combo is active
- THEN one update identifies that holder and coin
- AND unchanged later snapshots do not repeat the update

#### Scenario: A sell leaves the combo active

- WHEN a matching holder sells a selected coin but the combo still meets its thresholds
- THEN one update identifies the holder and sale
- AND the combo remains active

#### Scenario: A sell deactivates the combo

- WHEN a matching sale causes the combo to fall below a threshold
- THEN one final deactivation event explains the unmet threshold and observed counts
- AND later non-qualifying events produce no combo activity notifications

#### Scenario: An inactive combo qualifies again

- WHEN later observations satisfy the configured thresholds again
- THEN the combo reactivates and emits one new qualification event

### Requirement: Combo evaluation is idempotent

The system MUST persist state transitions and deduplicate source events so retries or repeated snapshots do not create duplicate combo events.

#### Scenario: Worker retries evaluation

- WHEN the same provider observation is evaluated more than once
- THEN no duplicate state transition or combo event is created
