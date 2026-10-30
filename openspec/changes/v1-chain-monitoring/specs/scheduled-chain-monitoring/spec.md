# Scheduled chain monitoring specification

## ADDED Requirements

### Requirement: Monitor saved holder/coin pairs on a schedule

The system MUST periodically observe current holdings and new buy/sell activity for relevant saved wallets and coins, targeting a five-minute cadence. The system MUST expose actual freshness and MUST NOT promise a cadence a provider cannot meet.

#### Scenario: Scheduled observation succeeds

- WHEN an active watched wallet/coin pair is due for a check
- THEN the worker requests supported holdings and buy/sell data
- AND persists normalized observations with network, source, event/observation time, and provenance

#### Scenario: A check is delayed

- WHEN provider limits, latency, or failures prevent a check from meeting the target cadence
- THEN the system marks the affected network/data as delayed or degraded
- AND displays the last successful observation time

### Requirement: Monitoring preserves network-aware holder identity

The system MUST schedule a wallet only against saved coins on the same network and MUST persist observations per wallet address. Person-to-wallet assignments remain available to the downstream combo evaluator, which MUST count a person at most once per coin.

#### Scenario: Person has wallets on different networks

- WHEN evaluating a Solana coin for a person with Solana and Robinhood Chain wallets
- THEN only the Solana wallet is queried for that coin
- AND the Robinhood Chain wallet has no observation for that Solana coin

#### Scenario: Multiple same-network wallets match

- WHEN two of a person's Solana wallets hold the same Solana coin
- THEN both wallet observations remain address-scoped
- AND downstream combo evaluation can count the person once rather than count two holders

### Requirement: Provider coverage and failures are explicit

The system MUST distinguish no holdings/activity from unavailable, stale, unsupported, and partial provider data. Missing or failed provider data MUST NOT be treated as an empty result.

#### Scenario: Provider request fails

- WHEN a chain provider request fails or is rate limited
- THEN the observation is recorded as failed/degraded with a safe error status
- AND prior valid observations are not erased

#### Scenario: Provider capability is partial

- WHEN a provider supplies holdings but not buy/sell history, or the reverse
- THEN each capability is reported separately
- AND the UI does not imply complete monitoring

### Requirement: Monitoring is idempotent and resumable

The system MUST deduplicate repeated provider events and resume scheduled work from persisted progress after worker interruption.

#### Scenario: Provider replays an event

- WHEN an already-ingested chain event is returned again
- THEN it MUST NOT create a duplicate event or downstream alert candidate

#### Scenario: Worker restarts during a run

- WHEN the worker restarts after partial synchronization
- THEN it resumes safely without losing persisted observations or duplicating them

### Requirement: V1 network rollout is bounded

V1 MUST support Solana first and Robinhood Chain before V1 completion. Base and Ethereum MUST remain outside V1 scope.

#### Scenario: Robinhood Chain is not verified

- WHEN production data coverage or provider access for Robinhood Chain has not been verified
- THEN the product MUST show that network as unavailable/unconfigured rather than claim it is monitored
