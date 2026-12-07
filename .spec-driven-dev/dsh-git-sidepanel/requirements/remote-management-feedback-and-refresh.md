### Requirement: Remote management feedback and refresh

A successful remote configuration change or remote-branch checkout SHALL show
localized success feedback and SHALL refresh the remotes list, repository
summary and commit graph as applicable. A failure SHALL be reported through the
shared notification with the warning icon, SHALL keep the form's entered
values, and SHALL NOT show success feedback. Remote management SHALL run only
one Git operation at a time and SHALL be unavailable while another operation
runs.

#### Scenario: Success refreshes the panel

- **WHEN** adding a remote, removing a remote, or checking out a remote branch
  succeeds
- **THEN** the affected lists, branch summary and graph reflect the new state
  and a localized success message is shown

#### Scenario: Failure keeps the form usable

- **WHEN** adding a remote fails
- **THEN** the failure appears as a non-success Toast, the entered name and URL
  stay editable, and no success message is shown

#### Scenario: Busy panel

- **WHEN** another Git operation is running
- **THEN** remote management and remote-branch checkout are unavailable
