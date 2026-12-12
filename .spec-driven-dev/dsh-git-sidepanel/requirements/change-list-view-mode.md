### Requirement: Change list view mode

The Workspace header's Source Control menu SHALL offer the flat list and the
folder tree in its View & Sort choices as the change groups' file views, with
the view in effect marked as the checked choice and the other one offered for
selection. The flat list SHALL be in effect
the first time the panel opens, and the panel SHALL reopen in the view the
user chose last. The chosen view SHALL be stored in the plugin's configuration
in the active profile, so closing and reopening the panel, reloading the Web
application or opening the profile in another browser keeps the choice, and a
profile that refuses the write or has no record SHALL fall back to the flat
list. A refused write SHALL keep the choice for the mounted panel only.
Switching views SHALL
apply to all three groups at once, SHALL NOT change which group lists a file or
a section's file count, SHALL NOT run Git, and SHALL NOT open a diff. The
selected view SHALL stay in effect while the panel remains mounted, including
across repository status refreshes, section collapsing and a commit's details
opening and closing.

The same **View & Sort** group SHALL also list the three display orders from
[Change sorting](change-sorting.md), after the two views, marking the active
order. The view and the order SHALL be stored together in the profile and SHALL
share the same fallback: a profile that refuses access or has no usable record
reopens the flat list in path order. The first opening after an upgrade SHALL
import the view and the order an earlier release kept in browser storage into a
profile that records neither, and SHALL then drop those browser keys; a profile
that already records the section SHALL drop the keys without importing.

#### Scenario: Switching to the tree

- **GIVEN** the change groups show their flat file lists
- **WHEN** the user chooses the tree view
- **THEN** every group renders its changed files as a folder tree, the tree view
  is the marked mode, and each group keeps its files and count

#### Scenario: Switching back to the flat list

- **GIVEN** the change groups show folder trees
- **WHEN** the user chooses the list view
- **THEN** every group renders its changed files as one flat list in the active order
  again and no folder row remains

#### Scenario: The view survives a status refresh

- **GIVEN** the tree view is selected and a folder is collapsed
- **WHEN** the working tree changes and the panel refreshes its status
- **THEN** the tree view stays selected and the collapsed folder stays collapsed

#### Scenario: The chosen view survives reopening the panel

- **GIVEN** the user chose the tree view
- **WHEN** the tab is closed and the panel is opened again, or the Web
  application is reloaded
- **THEN** the change groups render the tree view again, because the active
  profile records it

#### Scenario: The chosen order survives reopening the panel

- **GIVEN** the user chose the tree view and the name order
- **WHEN** the tab is closed and the panel is opened again, or the Web
  application is reloaded
- **THEN** the change groups render the tree view in the name order

#### Scenario: The first opening starts from the flat list

- **GIVEN** no view was chosen before
- **WHEN** the panel opens
- **THEN** the change groups render the flat list

#### Scenario: An unusable record falls back to the flat list

- **GIVEN** the stored view reads as an unknown value, or the profile cannot be
  read
- **WHEN** the panel opens
- **THEN** the change groups render the flat list in path order and the panel
  still works

#### Scenario: A refused write keeps the choice for the mounted panel

- **GIVEN** the profile refuses the write
- **WHEN** the user chooses the tree view
- **THEN** the mounted panel renders the tree, no error surface appears, and the
  next opening shows the flat list again

#### Scenario: An earlier release's browser record is imported once

- **GIVEN** browser storage holds a view and an order an earlier release wrote
  and the profile records neither
- **WHEN** the panel opens
- **THEN** the profile stores both choices, the two browser keys are dropped
  and the change groups render the imported view and order

#### Scenario: A recorded profile drops the stale browser keys

- **GIVEN** the profile already records the section and browser storage still
  holds an earlier release's keys
- **WHEN** the panel opens
- **THEN** the profile keeps its own choices and the browser keys are dropped
  without a write

#### Scenario: No Git operation from the view control

- **WHEN** the user switches between the flat list and the tree
- **THEN** no Git operation runs and no diff tab opens
