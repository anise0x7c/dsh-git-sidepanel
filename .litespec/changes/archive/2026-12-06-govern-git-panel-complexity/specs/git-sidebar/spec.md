## ADDED Requirements

### Requirement: Superseded remote prompt requests

If Remove Remote or Publish Branch is still waiting for a remote list, another operation prompt, a newer remote prompt request, or opening the output card SHALL supersede that pending request. A superseded request SHALL NOT show a prompt, report its own late failure as a Toast, or start a publish operation. Leaving the originating panel or changing its repository SHALL likewise discard the pending intent. This does not cancel a Git operation that has already started.

#### Scenario: Another prompt supersedes a pending Remove Remote

- **GIVEN** Remove Remote is waiting for its list of configured remotes
- **WHEN** the user opens a discard confirmation before the list arrives
- **THEN** the discard confirmation stays visible and cancelling it does not reveal the Remove Remote form

#### Scenario: Output supersedes a pending single-remote publish

- **GIVEN** Publish Branch is waiting for the remote list and has not started a write
- **WHEN** the user chooses Show Output and the remote list then resolves to exactly one remote
- **THEN** the output card stays open and no publish request is sent

#### Scenario: A pending multi-remote choice is superseded

- **GIVEN** Publish Branch is waiting for the remote list
- **WHEN** a newer prompt is opened and the old list resolves to several remotes
- **THEN** the old publish form does not replace the newer prompt

#### Scenario: A superseded read fails

- **WHEN** the old remote-list request fails after the user supersedes it
- **THEN** its failure does not interrupt the current surface with a Toast

#### Scenario: The originating panel or repository changes

- **WHEN** the panel is hidden, unmounted, or changes repository before the pending remote-list request settles
- **THEN** no prompt opens and no publish operation is started from the old request

### Requirement: Escape dismisses one panel surface

When a panel-drawn menu handles Escape, that key SHALL NOT also close a commit-details or output card. The menu SHALL continue to leave the key unconsumed for the host.

#### Scenario: An open Workspace view menu coincides with a details card

- **GIVEN** the Workspace view menu is open when the commit-details card opens
- **WHEN** the user presses Escape
- **THEN** the menu closes and the card remains; a subsequent Escape inside the panel can dismiss the card
