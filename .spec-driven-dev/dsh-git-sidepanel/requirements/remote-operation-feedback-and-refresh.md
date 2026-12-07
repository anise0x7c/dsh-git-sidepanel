### Requirement: Remote operation feedback and refresh

A successful remote operation SHALL show a localized success message and SHALL
refresh the repository summary and commit graph. A failed remote operation
SHALL be reported through the shared notification with the warning icon, SHALL
NOT show a success message, and SHALL also refresh the repository summary so
conflicts or partially fetched refs become visible. The panel SHALL run only
one remote operation at a time, SHALL keep an open publish form's entered
remote and values after a failure, and SHALL close the form after success.

#### Scenario: Successful sync is reported

- **WHEN** a Sync succeeds
- **THEN** a localized success message is shown and the header, change list and
  graph reflect the synchronized state

#### Scenario: Failed pull keeps the repository readable

- **GIVEN** a pull stops with a merge conflict
- **WHEN** the failure is reported
- **THEN** the change list refreshes and lists the conflicted files, and no
  success message is shown

#### Scenario: Failed publish keeps the form usable

- **WHEN** publishing the current branch fails
- **THEN** the failure appears as a non-success Toast, the open form keeps its
  entered remote and stays open for correction, and no success message is shown

#### Scenario: One remote operation at a time

- **WHEN** a remote operation is running
- **THEN** remote actions and other repository writes are unavailable until it
  finishes
