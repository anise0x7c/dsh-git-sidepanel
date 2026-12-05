# git-sidebar delta

## ADDED Requirements

### Requirement: Host route admission

Both local routes SHALL require an owner credential before they answer. On a
0.2.3-or-newer Host, the Host SHALL admit that credential and hand the resulting
Peer to the route handler, which SHALL run after the plugin's local trust fence.
On a 0.2.2 Host, which ignores the routes' `auth: 'required'` field and hands no
Peer to the handler, the Host half SHALL apply the Host Connection admission
step itself before any method check, body read or Git work. A refused request
SHALL receive the Host's rejection status in the plugin's JSON failure envelope
and SHALL NOT run Git. If the Host provides no Connection service, the local
trust fence SHALL remain the gate, as before.

#### Scenario: A newer Host admits before the handler

- **WHEN** a 0.2.3-or-newer Host dispatches an owner-admitted request to either route
- **THEN** the handler runs without asking Connection to admit the request a
  second time

#### Scenario: The 0.2.2 Host refusal reaches the caller

- **WHEN** a 0.2.2 Host dispatches a request that Connection refuses
- **THEN** the route answers the rejection status with `ok: false` and no Git
  command or body read runs

#### Scenario: The 0.2.2 Host admits the request

- **WHEN** a 0.2.2 Host dispatches a request that Connection admits
- **THEN** the route continues through its usual method, body and Git handling

#### Scenario: An admit-only 0.2.2 Host

- **WHEN** a 0.2.2 Host's Connection service exposes `admit` but not
  `requestRejection`
- **THEN** the route uses `admit` and refuses the request it rejects

#### Scenario: No Connection service

- **WHEN** the Host provides no Connection service
- **THEN** the existing loopback, bundle-header and same-origin trust fence
  remains the gate and the routes keep working
