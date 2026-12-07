### Requirement: Stash operations

The Source Control menu's **Stash** submenu SHALL offer **Stash**, **Stash
(Include Untracked)**, **Stash Staged**, **Apply Latest Stash**, **Apply
Stash...**, **Pop Latest Stash**, **Pop Stash...**, **Drop Stash...**, **Drop
All Stashes...** and **View Stash...**. Stash SHALL store tracked working-tree
and index changes and restore a clean working tree; Stash (Include Untracked)
SHALL include untracked files; Stash Staged SHALL store only the staged
changes and leave the rest in the working tree. Apply SHALL restore a stash
and keep it; Pop SHALL restore it and remove it. The apply, pop, drop and view
entries SHALL list the current stash entries (`stash@{n}` newest first and
their subjects), SHALL be unavailable when there is no stash, and SHALL show
loading and retryable failure notes.

Drop Stash... and Drop All Stashes... SHALL ask for confirmation before
removing anything. View Stash... SHALL open the chosen stash's changes in the
commit-details card, using its commit and first parent, without altering the
stash. Every successful stash command SHALL refresh the status and graph and
report one success Toast; a failure SHALL report Git's message and change
nothing.

#### Scenario: Stash restores a clean workspace

- **GIVEN** a modified tracked file
- **WHEN** the user chooses Stash
- **THEN** the file is restored, the change list becomes clean and the stash
  list gains one entry

#### Scenario: Stash Staged keeps unstaged changes

- **GIVEN** one staged and one unstaged file
- **WHEN** the user chooses Stash Staged
- **THEN** only the staged change is stashed and the unstaged change remains

#### Scenario: Apply keeps the entry

- **WHEN** the user chooses Apply Latest Stash
- **THEN** the stored changes return and the stash entry remains in the list

#### Scenario: Pop removes the entry

- **WHEN** the user chooses Pop Latest Stash
- **THEN** the stored changes return and the newest stash entry is removed

#### Scenario: Drop needs confirmation

- **WHEN** the user chooses Drop Stash..., picks an entry and confirms
- **THEN** that entry is removed and no other entry changes

#### Scenario: View opens the stored changes

- **WHEN** the user chooses View Stash... and picks an entry
- **THEN** the details card lists the files that stash changed and each file's
  diff compares the stash with its first parent
