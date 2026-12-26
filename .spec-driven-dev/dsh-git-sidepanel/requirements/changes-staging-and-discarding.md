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

When several repositories are selected, the Workspace SHALL present one block
per selected repository in repository-list order. Each block SHALL show that
repository's own merge, staged and unstaged groups, untracked-collapsed note,
and loading failure with retry, with at most one active write running across
the panel. When more than one repository is selected, each
block SHALL show a header with the repository name and its branch, detached or
unborn label, and activating that header SHALL collapse or expand that block's
commit box, change groups and notes without affecting other blocks; a single
selected repository SHALL keep the unlabeled block. Change view, sort and
folder expansion are shared presentation choices, while each repository's
header, groups, section collapse state and actions stay independent:
staging, unstaging, discarding, discarding all and opening a diff from a block
SHALL target only that block's repository, and a write running for one
repository SHALL disable change actions in the other blocks until it finishes.
The Workspace SHALL indent each nesting level to the right by the same 10-pixel
step, with no separate or smaller step for file rows or folders. A single
selected repository nests its change groups directly below the Workspace
title, with file rows one step below their group; several selected repositories
add each repository header as a level between the Workspace title and that
repository's groups. When several repositories share the Workspace, each
repository's commit message, commit button and following body blocks SHALL also
show the repository-level guide line, so the guide begins alongside the commit
area and continues through the change groups.
Nested rows and change-group headers SHALL show vertical indentation guide
lines only while the mouse pointer is within the Workspace section; entering
that section SHALL reveal every guide line inside every repository block,
marking every enclosing level and running continuously through the rows that
share that level. Moving between repository blocks SHALL keep the guide lines
visible, and leaving the Workspace section SHALL hide them. Connected guide
segments SHALL meet without overlapping paint, keeping one weight across row
boundaries. The layer directly below the Workspace title SHALL remain unmarked,
and
only the current nesting level of the row under the pointer SHALL be
highlighted more strongly than the other displayed lines. That highlight SHALL
stay within the current level's own scope — the row's parent folder, change
group or repository — rather than repeating on sibling scopes at the same
column. The guide lines SHALL not intercept pointer input.

Every file row SHALL show the application's file-type icon for its path, the
file name with its dimmed directory in the flat list, and a status letter for
added, modified, deleted, renamed, untracked or conflicted state pinned to the
row's trailing edge. Within a change group, the status letter SHALL occupy the
same trailing column as the group header's menu trigger, and the row's inline
actions SHALL sit in the columns of the group header's actions; when the
application has no icon set, the plugin's document icon is used.
Each file row SHALL expose one selection control carrying the row's
status-and-path accessible name and opening the diff. File rows in the staged
and changes groups SHALL also offer inline unstage or stage and discard
controls as separate sibling controls that keep their own accessible names and
disabled busy state; merge-conflict rows SHALL NOT offer generic stage,
unstage or discard controls, and the merge group SHALL NOT offer a generic
stage-all action. A merge-conflict row SHALL offer an inline control that marks
its current working copy resolved and context-menu actions that take the ours
version, take the theirs version, or mark the current working copy resolved.
While a merge is in progress, the merge group header SHALL offer an
abort-merge action that asks for confirmation before discarding the merge and
its conflict resolutions. Pressing Enter or Space on the
selection control SHALL open the diff; pressing Enter or Space on an inline
action SHALL run only that action without opening the diff, and activating an
inline action by pointer SHALL likewise leave the diff closed. The rest of the
row surface SHALL remain a pointer target that opens the diff, while a busy
operation SHALL disable the inline actions without disabling the selection
control.
Renamed files SHALL keep their original name visible. A partially staged file
SHALL appear in both staged and unstaged groups, and a conflicted file SHALL
stay under merge conflicts until resolved. A folder tree SHALL group each
path once, join unbranched folder chains with `/`, place subfolders before
files, and start every folder expanded. Toggling a folder SHALL affect only
its subtree by pointer, Enter or Space, expose its state to assistive
technology, run no Git and open no diff; folder states survive refreshes and
switching to the flat list and back.

When a repository has so many untracked files that the complete untracked
listing would exceed the Host's output bound, the panel SHALL show Git's
collapsed untracked folder rows instead of failing the whole change list and
SHALL explain that the untracked folders are collapsed. Staging such a folder
SHALL stage its files, opening it SHALL not attempt a single-file diff, and
discarding it SHALL delete only its untracked non-ignored files while ignored
files inside it remain. If even the collapsed view exceeds the bound, the
panel SHALL report the bounded output-limit failure.

Staging or unstaging a file or a whole group SHALL refresh grouping, counts
and empty states; a failure SHALL be reported and never presented as a
repository change. Staging, unstaging and discarding SHALL act on both the
current path and a renamed file's original path, so unstaging a staged rename
does not leave a staged deletion beside an untracked new path, staging an
unstaged rename stages both paths, and a staged rename that was also modified
keeps its staged state when only its unstaged changes are discarded.
Staging, unstaging or discarding a path that is still an unresolved conflict
SHALL be refused without changing the index or working tree, and a failure
SHALL be reported; other non-conflicted changes in the same repository MAY
still be staged. A commit SHALL also be refused while any conflict remains
unresolved, including a commit that stages every change first, without
staging, committing or losing the draft.
Resolving a conflict SHALL replace the working copy with the chosen side or
stage the current working copy as resolved; marking the working copy resolved
SHALL be refused without changing the index when the file still contains
conflict markers. The resolved path leaves the merge group, choosing a side
that deleted the file stages that deletion, and other conflicts stay
unresolved until they are resolved or the merge is aborted.
Aborting a merge SHALL clear the merge state, conflict markers and conflict
resolutions, restore the pre-merge branch state and report success; it SHALL
be refused when no merge is in progress.

Discarding unstaged changes SHALL require explicit confirmation; on
confirmation, tracked working files return to their staged content when one
exists and otherwise their committed content, staged content and newly staged
files stay staged, and untracked files are deleted. Discarding a staged change
SHALL remove it from the staged state without deleting or changing the working
file, and never happens implicitly when an unstaged row is discarded. Discarding
all SHALL apply each confirmed item's own semantics, continue past an item that
fails, report the failure, refresh the change list, and keep completed items
completed; cancelling runs nothing. A clean repository SHALL show no empty
change groups and no clean-workspace reminder inside the expanded Workspace
section.

The context command for a working-change file SHALL add one root-anchored
literal rule to the repository's `.gitignore`, avoid duplicate rules, make an
untracked file leave the next refresh without deleting or staging it, explain
that a tracked file remains tracked, and refuse symbolic-link or non-regular
targets without following them. It SHALL not be offered for past-commit files;
failures SHALL be reported without claiming the file was ignored.

Why: users need to review exactly what belongs in the next commit and undo or
discard work deliberately, while the chosen view stays stable between
refreshes and repositories and several selected repositories can be reviewed
and staged independently without mixing their changes.

Boundary: the view, sort order and folder state are presentation preferences;
staging, discarding and ignore rules remain the repository's state. File
actions use literal repository-relative paths and each renamed file's original
path, never glob patterns or paths outside the repository.

#### Scenario: Group and sort changes

- **WHEN** the user switches between the flat list and folder tree or chooses
  another sort order
- **THEN** all groups update together without running Git or opening a diff,
  and the choice is restored when the panel reopens

#### Scenario: Row activation stays with the focused control

- **WHEN** the user activates a changed-file row's selection control or an
  inline stage, unstage or discard control by pointer or by pressing Enter or
  Space
- **THEN** the selection control opens the diff, an inline action runs only its
  own action without opening the diff, and disabled inline actions run nothing

#### Scenario: Unresolved conflict refuses generic changes

- **WHEN** the user tries to stage, unstage or discard a conflicted path, or
  stage everything and commit, while the conflict is unresolved
- **THEN** the request fails with a reported conflict error, the index, working
  tree and HEAD remain unchanged, and only non-conflicted changes can still be
  staged

#### Scenario: Resolve a conflict explicitly

- **WHEN** the user takes the ours or theirs version of a conflicted file or
  marks its current working copy resolved
- **THEN** that file is staged as resolved and leaves the merge group, while
  other unresolved conflicts remain until resolved or the merge is aborted;
  marking a file that still contains conflict markers is refused without
  changing the index

#### Scenario: Abort a merge

- **WHEN** the user chooses Abort Merge and confirms
- **THEN** the merge state, conflict markers and resolutions are cleared, the
  current branch stays checked out, and checkout is no longer blocked; cancelling
  runs no Git

#### Scenario: Discard asks first

- **WHEN** the user discards a tracked or untracked file, or all unstaged
  changes, and cancels
- **THEN** no Git command runs and the change list is unchanged; confirming
  restores each tracked working file to its staged or committed content while
  keeping staged content, or removes the untracked file

#### Scenario: Discard unstaged changes of a partially staged file

- **WHEN** a file has staged content and separate unstaged edits and the user
  discards its unstaged changes
- **THEN** the working file returns to its staged content, the staged content
  remains staged, and a newly staged file keeps its staged version and working
  copy; removing its staged change instead leaves the working file untouched

#### Scenario: Unstage or discard a renamed file

- **WHEN** a staged rename is unstaged or its staged content is discarded
- **THEN** the original path is no longer staged as a deletion and the working
  file stays at its current path with its content preserved, including when it
  was modified after the rename was staged

#### Scenario: Discard all with a failing item

- **WHEN** discarding all unstaged changes and one item fails
- **THEN** the remaining items complete with their own semantics, the failure
  is reported, the change list refreshes, and completed items stay completed

#### Scenario: Very large untracked list

- **WHEN** a repository's complete untracked listing exceeds the Host's output
  bound
- **THEN** the change list shows collapsed untracked folder rows with an
  explanation, staging or discarding a folder acts safely on its files, and a
  collapsed view that still exceeds the bound reports the output-limit failure

#### Scenario: Ignore a nested working-change file

- **WHEN** the user adds a working-change file to `.gitignore`
- **THEN** one root-anchored literal rule is added without duplicates or
  following links, and the file's listed state reflects the next refresh

#### Scenario: Act on one of several Workspace repositories

- **GIVEN** two repositories are selected in the Workspace and both have
  unstaged changes
- **WHEN** the user stages or discards a file in the second repository's block
- **THEN** only the second repository receives that write, its confirmation
  names the second repository's change, its groups and status refresh, and the
  first repository's changes, draft and status stay unchanged

#### Scenario: Other repository blocks remain visible while a write runs

- **GIVEN** two repositories are selected and a write is running for the first
- **WHEN** the user views the second repository's block
- **THEN** its workspace content stays rendered, while its commit and change
  actions are unavailable until the write finishes

#### Scenario: Collapse one repository block

- **GIVEN** two repositories are selected in the Workspace and both blocks are
  expanded
- **WHEN** the user activates the first repository's header
- **THEN** only the first block's commit box, change groups and notes hide, its
  header remains with the collapsed state exposed, and activating it again
  restores the block without changing the second repository

#### Scenario: Nested Workspace levels indent progressively

- **GIVEN** a Workspace showing one repository, and then two selected
  repositories
- **WHEN** the Workspace renders its title, headers, change groups and file rows
- **THEN** the single-repository tree nests Workspace title, change groups and
  file rows, the multi-repository tree nests Workspace title, repository header,
  change groups and file rows, and each deeper level starts further right with
  the same 10-pixel step for every level, including file rows

#### Scenario: Hovering the Workspace reveals every repository's guides

- **GIVEN** a Workspace showing two selected repositories with expanded blocks
- **WHEN** the mouse pointer enters the Workspace section and moves across its
  title, repository gaps and both repository blocks
- **THEN** the guide lines of both repository blocks stay visible, only the
  current level of the hovered row is highlighted within that row's own scope,
  and the guide lines all hide after the pointer leaves the Workspace section
