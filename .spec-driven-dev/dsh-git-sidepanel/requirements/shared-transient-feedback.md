### Requirement: Shared transient feedback

The panel SHALL present every success and failure notification through DSH's
native Toast when available, using the user's language and the host's
placement, replacement and dismissal behavior instead of a private inline
notice or banner. Successful operations SHALL use the Toast's native success
presentation and its check icon; failures SHALL use the warning icon so the
message type is distinguishable at a glance. A failure the user can retry
SHALL offer one localized retry action on the Toast, and choosing it SHALL
dismiss the notice before the retry runs. The notification SHALL NOT insert a
notice into the panel layout, move the change list or graph, or resize the
split. Stale-target and busy refusals SHALL NOT be styled as successes.
Unavailable or failing host notifications SHALL NOT prevent repository
operations, message clearing, confirmation handling or refreshes, and SHALL NOT
be reported as Git failures.

#### Scenario: Commit staged changes

- **WHEN** a commit of staged changes succeeds
- **THEN** one native success Toast confirms the commit with its returned short
  identifier, the message clears and the changes and graph refresh without
  inserting a notice into the panel layout

#### Scenario: Stage all and commit

- **WHEN** the user confirms staging all changes and the commit succeeds
- **THEN** one native success Toast confirms the commit and the normal
  confirmation, message clearing and refresh behavior is preserved

#### Scenario: Ignore tracked and untracked files

- **WHEN** adding a working-change path to the repository's ignore rules succeeds
- **THEN** one native success Toast confirms the action, still explaining when
  the file remains tracked, and the change list refreshes without an inline
  notice

#### Scenario: Reference operation succeeds

- **WHEN** detached checkout, branch creation or deletion, or tag creation succeeds
- **THEN** its existing localized confirmation appears once as a native success
  Toast, the existing refresh and form-closing behavior is preserved and no
  private notice is inserted

#### Scenario: Stale menu target

- **WHEN** a selected menu action refers to a change that no longer exists
- **THEN** a non-success Toast with the warning icon explains that the target is
  stale and no repository write runs

#### Scenario: Busy menu command

- **WHEN** a mutating menu command reaches a panel already running a repository operation
- **THEN** a non-success Toast with the warning icon explains that the panel is
  busy and no second operation runs

#### Scenario: Failed repository operation

- **WHEN** a commit, ignore, reference or remote operation fails
- **THEN** one non-success Toast with the warning icon and Git's message appears,
  no success Toast is emitted, and a failed commit keeps its message and staged
  files

#### Scenario: Retryable read failure

- **WHEN** a status, history, commit-details or diff read fails
- **THEN** one non-success Toast with the warning icon and the failure text
  appears with a localized retry action, the panel keeps its current layout and
  scroll positions, and choosing retry dismisses the notice and runs the read
  again

#### Scenario: Failure remains reachable after the Toast fades

- **WHEN** the graph, commit-details or diff pane fails to load
- **THEN** the pane keeps a compact failed state with a retry control while the
  Toast supplies the failure text, and the retry control runs the read again

#### Scenario: A later notice replaces the earlier one

- **GIVEN** one notification is showing
- **WHEN** another success or failure notification is delivered
- **THEN** the new notice replaces the earlier one with the host's own
  transition instead of stacking or duplicating it

#### Scenario: Open form keeps its values on failure

- **WHEN** a remote or reference operation submitted from an open form fails
- **THEN** the failure appears as a non-success Toast and the form stays open
  with its entered values and logical focus

#### Scenario: Host notifications unavailable

- **WHEN** the host's native Toast component and the shared notification
  service are both absent or cannot deliver feedback and the user completes an
  otherwise valid inline commit
- **THEN** the commit still clears its message and refreshes changes and history
  without recreating a private notice or showing a notification failure as a
  Git error
