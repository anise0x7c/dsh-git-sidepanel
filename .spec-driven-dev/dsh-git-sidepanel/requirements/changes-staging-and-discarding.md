### Requirement: Changes, staging and discarding

The panel SHALL list changes as three groups in Code OSS's order: merge
conflicts, staged changes, and changes not yet staged. Each group SHALL render
as the flat list or folder tree chosen in the Workspace menu's **View &
Sort** choices, applying one view to all groups and remembering the view and
sort order in the active profile. The flat list starts as the default; a
profile that refuses the write keeps the choice for the mounted panel, an
unusable record falls back to the flat list in path order, and the first
opening after an upgrade imports an earlier release's browser-stored choices
once and drops the old keys. Sorting SHALL support Name, Path and Status,
affect every group and file sibling, and leave tree folders name-ordered.

Every file row SHALL show the application's file-type icon for its path, the
file name with its dimmed directory in the flat list, and a status letter for
added, modified, deleted, renamed, untracked or conflicted state at the row's
end; when the application has no icon set, the plugin's document icon is used.
Renamed files SHALL keep their original name visible. A partially staged file
SHALL appear in both staged and unstaged groups, and a conflicted file SHALL
stay under merge conflicts until resolved. A folder tree SHALL group each
path once, join unbranched folder chains with `/`, place subfolders before
files, and start every folder expanded. Toggling a folder SHALL affect only
its subtree by pointer, Enter or Space, expose its state to assistive
technology, run no Git and open no diff; folder states survive refreshes and
switching to the flat list and back.

Staging or unstaging a file or a whole group SHALL refresh grouping, counts
and empty states; a failure SHALL be reported and never presented as a
repository change. Discarding SHALL require explicit confirmation, restore
tracked files and delete untracked files on confirmation, and run nothing on
cancel. A clean repository SHALL show localized clean-workspace text inside
the expanded Workspace section, with no icon and no empty groups.

The context command for a working-change file SHALL add one root-anchored
literal rule to the repository's `.gitignore`, avoid duplicate rules, make an
untracked file leave the next refresh without deleting or staging it, explain
that a tracked file remains tracked, and refuse symbolic-link or non-regular
targets without following them. It SHALL not be offered for past-commit files;
failures SHALL be reported without claiming the file was ignored.

Why: users need to review exactly what belongs in the next commit and undo or
discard work deliberately, while the chosen view stays stable between
refreshes and repositories.

Boundary: the view, sort order and folder state are presentation preferences;
staging, discarding and ignore rules remain the repository's state. File
actions use literal repository-relative paths, never glob patterns or paths
outside the repository.

#### Scenario: Group and sort changes

- **WHEN** the user switches between the flat list and folder tree or chooses
  another sort order
- **THEN** all groups update together without running Git or opening a diff,
  and the choice is restored when the panel reopens

#### Scenario: Discard asks first

- **WHEN** the user discards a tracked or untracked file and cancels
- **THEN** no Git command runs and the change list is unchanged; confirming
  restores tracked content or removes the untracked file

#### Scenario: Ignore a nested working-change file

- **WHEN** the user adds a working-change file to `.gitignore`
- **THEN** one root-anchored literal rule is added without duplicates or
  following links, and the file's listed state reflects the next refresh
