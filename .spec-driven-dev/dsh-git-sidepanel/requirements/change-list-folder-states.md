### Requirement: Change list folder states

Every folder row of a change group's tree SHALL start expanded. Toggling a folder
SHALL hide or show only that folder's subtree, SHALL leave every other folder and
the other groups' trees unchanged, SHALL open no diff and SHALL run no Git. A
folder row SHALL toggle by pointer, Enter or Space without opening its own
context menu, and SHALL expose its expanded state to assistive technology. Folder
states SHALL survive repository status refreshes while the panel remains mounted
and SHALL be restored when the user returns to the tree after viewing the flat
list.

#### Scenario: A group's folder collapses alone

- **GIVEN** the same folder path appears in two groups' trees because a file under
  it is both staged and modified again
- **WHEN** the user collapses that folder in the staged group
- **THEN** only the staged group hides the folder's files while the other group
  keeps its rows

#### Scenario: Toggling back restores the tree

- **GIVEN** a change-group folder is collapsed
- **WHEN** the user switches to the flat list and back to the tree
- **THEN** that folder is still collapsed and its subtree stays hidden

#### Scenario: Keyboard toggles a change-group folder

- **GIVEN** a folder row of a change group has keyboard focus
- **WHEN** the user presses Enter or Space
- **THEN** the folder collapses or expands as a pointer activation would, the row
  keeps focus, and no diff opens

#### Scenario: New folders start expanded

- **WHEN** the tree first renders a folder the user has not toggled
- **THEN** that folder is expanded and its contents are listed
