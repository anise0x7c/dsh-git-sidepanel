### Requirement: Cancelled watch setup stays cancelled

The Host MUST prevent asynchronous watch setup from acquiring or replacing repository watchers after its panel subscription is cancelled, a newer subscription supersedes it or the plugin's watch registry is disposed. Disposal SHALL be idempotent and permanent for that registry.

#### Scenario: Unload during repository discovery

- **GIVEN** a watch request is still resolving its repository or metadata directory
- **WHEN** the plugin unloads before resolution finishes
- **THEN** the request finishes without opening watchers or retaining a subscription

#### Scenario: Close before subscription is ready

- **WHEN** a panel cancels its subscription before asynchronous watch setup finishes
- **THEN** the obsolete request does not reopen watchers after cancellation

#### Scenario: Newer repository wins

- **GIVEN** two watch requests for the same panel resolve different repository directories
- **WHEN** the newer request finishes before the older one
- **THEN** the older result cannot replace or detach the newer subscription

#### Scenario: Repeated disposal and subsequent requests

- **WHEN** an already disposed registry is disposed again or receives a watch request
- **THEN** it remains idle without opening watchers or timers
