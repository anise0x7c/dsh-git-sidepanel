# git-sidebar delta

## MODIFIED Requirements

### Requirement: Workspace view menu

The Workspace section header SHALL carry its own file-view menu: a button in the
header's action area that drops a small menu below itself, drawn the same way as
the commit graph header's remote overflow menu, and reachable by pointer and by
keyboard focus and activation. The button SHALL be labelled **More actions...**,
so both top-level section headers name their overflow menu the same way. The
button SHALL report whether its menu is currently open, and the menu SHALL list
the two file views the change groups can render — the flat list and the folder
tree — as one choice of two, with the view in effect marked both visually and as
the checked choice, and the other view offered for selection. Choosing either
view SHALL close the menu and SHALL return focus to the button that opened it.
The menu SHALL close on `Escape`, without consuming that key, and SHALL then
leave focus on the same button; a pointer press outside the menu SHALL close it
without moving focus. It SHALL list both views
whether the working tree has changes or is clean, and both views SHALL stay
selectable while a Git operation runs, because they change no repository state.
The menu SHALL NOT depend on the host's context-menu facility, and the Workspace
section header SHALL offer no context menu of its own.

#### Scenario: Opening the menu

- **WHEN** the user activates the view button in the Workspace header
- **THEN** a menu opens below it listing the list and tree views, with the view
  in effect marked as the checked choice, and the button reports that it is open

#### Scenario: Opening the menu by keyboard

- **GIVEN** the view button has keyboard focus
- **WHEN** the user activates it with `Enter` or `Space`
- **THEN** the menu opens without running a Git operation

#### Scenario: Closing the menu

- **WHEN** the user presses `Escape`, presses the pointer outside the menu, or
  chooses a view
- **THEN** the menu closes, and choosing a view or pressing `Escape` also leaves
  focus on the view button

#### Scenario: A clean workspace keeps the menu

- **GIVEN** the working tree is clean so the Workspace section lists no group
- **WHEN** the user opens the view menu and chooses a view
- **THEN** both views are listed and the repository is left untouched

#### Scenario: A running operation does not block the view commands

- **GIVEN** a Git operation is running so the row and group actions are
  unavailable
- **WHEN** the user opens the view menu
- **THEN** both views stay selectable and choosing one switches the file view

#### Scenario: The host offers no context menus

- **GIVEN** the host provides no context-menu facility
- **WHEN** the panel renders its Workspace section
- **THEN** the view menu still opens, lists both views and switches between them

#### Scenario: The button names more actions

- **WHEN** the Workspace section header is shown
- **THEN** its ellipsis button is labelled **More actions...** and reports that
  activation opens a menu

### Requirement: Commit graph header

The commit graph SHALL sit under a collapsible header that shows the graph
title, its toggle, its context menu and a **More actions...** overflow menu, and
that header SHALL NOT show a count of the commits loaded so far. The overflow
menu SHALL keep the remote actions and SHALL also list **Refresh history**, the
same command the header's context menu offers, so that command is reachable
without a right-click. Choosing Refresh history SHALL re-read the repository
summary and the commit history, and SHALL close the menu. The change-group
headers SHALL keep showing their file counts.

#### Scenario: Loaded commits are not counted in the header

- **GIVEN** the graph has loaded one or more commits
- **WHEN** the graph section header is shown
- **THEN** the header shows the graph title without a count chip

#### Scenario: Change-group headers keep their counts

- **GIVEN** the staged and unstaged groups list files
- **WHEN** the panel is shown
- **THEN** each change-group header still shows the number of files in its group

#### Scenario: The overflow menu refreshes the history

- **WHEN** the user opens the commit graph header's **More actions...** menu and
  chooses Refresh history
- **THEN** the repository summary and the commit history are read again, the
  menu closes, and Fetch, Pull and Push remain in the header

### Requirement: Remote synchronization actions

The panel SHALL offer Fetch, Pull, Pull (Rebase), Push, and Sync for the
current branch, and SHALL run only the action the user chooses. The commit
graph section header SHALL present Fetch, Pull and Push as icon controls, and
that header's overflow menu SHALL present Pull (Rebase), Sync, Publish Branch
when the branch has no upstream, the Remote configuration group, and Refresh
history. Fetch SHALL
be labelled as fetching from every configured remote and SHALL use a dashed
twin-tail arrow, so it stays distinguishable from Pull's solid arrow. Fetch
SHALL remain available when HEAD is detached or the branch has no commits. Pull
and Push SHALL be unavailable when the current branch has no upstream. The
overflow menu SHALL NOT repeat Fetch, Pull or Push. Fetch SHALL update
remote-tracking branches from every configured remote and SHALL prune
remote-tracking branches whose remote ref no longer exists. Pull SHALL
integrate the upstream into the current branch by merging, and Pull (Rebase)
SHALL integrate it by rebasing. Push SHALL send the current branch's commits to
its upstream. Sync SHALL pull by merging and then push, and when the pull fails
it SHALL NOT push.

#### Scenario: Fetch updates remote-tracking state

- **GIVEN** a remote has new commits that the local repository has not fetched
- **WHEN** the user chooses Fetch
- **THEN** the fetched remote-tracking branches update and the refreshed header
  shows the new ahead or behind counts

#### Scenario: Fetch is distinguishable from Pull

- **WHEN** the commit graph section header is shown
- **THEN** the Fetch control names every configured remote and draws a dashed
  twin-tail arrow, while the Pull control draws a solid arrow

#### Scenario: Pull merges the upstream

- **GIVEN** the current branch has an upstream with commits not yet local
- **WHEN** the user chooses Pull
- **THEN** the upstream is merged into the current branch and the change list,
  branch summary and graph refresh

#### Scenario: Pull with rebase replays local commits

- **GIVEN** the current branch has an upstream and local commits
- **WHEN** the user chooses Pull (Rebase)
- **THEN** Git rebases the local commits onto the upstream and the refreshed
  graph shows the replayed commits

#### Scenario: Push sends local commits

- **GIVEN** the current branch tracks an upstream and is ahead of it
- **WHEN** the user chooses Push
- **THEN** the local commits reach the upstream and the refreshed header no
  longer reports them as ahead

#### Scenario: Sync pulls before it pushes

- **WHEN** the user chooses Sync on a branch whose upstream can be merged
- **THEN** the panel pulls first and pushes only after the pull succeeds

#### Scenario: A failed pull stops Sync

- **GIVEN** a pull from the upstream fails
- **WHEN** the user chooses Sync
- **THEN** the panel reports the pull failure and does not push

#### Scenario: Commit graph header runs one action

- **GIVEN** the current branch tracks an upstream
- **WHEN** the user activates the Fetch, Pull or Push control in the commit
  graph section header
- **THEN** only that action runs, and on success the repository summary and
  commit graph refresh

#### Scenario: No upstream disables Pull and Push

- **GIVEN** the current branch has no upstream
- **WHEN** the commit graph section header is shown
- **THEN** Pull and Push are unavailable, and Publish Branch is offered in the
  header's overflow menu

#### Scenario: Detached HEAD can still fetch

- **GIVEN** HEAD is detached or the branch has no commits
- **WHEN** the user activates Fetch in the commit graph section header
- **THEN** the remote-tracking branches update

#### Scenario: Overflow menu does not duplicate header actions

- **WHEN** the commit graph section header's overflow menu is open
- **THEN** it lists Pull (Rebase), Sync, Refresh history and the Remote group,
  and does not list Fetch, Pull or Push
