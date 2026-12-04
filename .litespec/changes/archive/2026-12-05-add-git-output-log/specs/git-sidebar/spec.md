# git-sidebar delta

## MODIFIED Requirements

### Requirement: Toolbar overflow menu

The branch toolbar SHALL carry its own **More actions...** menu beside the
refresh control, opened by a trigger that reports whether the menu is currently
open. The menu SHALL offer **Refresh**, which re-reads the repository summary
and commit history and then closes the menu, and **Show Log Output**, which
opens the Git output card and then closes the menu. The trigger SHALL stay
available when no repository is resolved, so the output stays reachable while
repository discovery is failing; **Refresh** SHALL be unavailable while no
repository is resolved or another Git operation runs, and **Show Log Output**
SHALL stay available in both states because it only reads the Host's log. The
menu SHALL close on `Escape`, without consuming that key and leaving focus on
the trigger, and on a pointer press outside it. Opening the toolbar menu SHALL
close the branch picker, the commit action menu and the commit graph's overflow
menu, and opening any of those SHALL close the toolbar menu. While the menu is
open, `Escape` SHALL close only the menu, leaving an open commit-details or
output card in place.

#### Scenario: Opening the toolbar menu

- **WHEN** the user activates the toolbar's More actions trigger
- **THEN** a menu opens below it listing Refresh and Show Log Output, and the
  trigger reports that the menu is open

#### Scenario: Refreshing from the menu

- **WHEN** the user chooses Refresh
- **THEN** the panel re-reads the repository summary and commit history and the
  menu closes

#### Scenario: Dismissing the toolbar menu

- **WHEN** the user presses `Escape` or presses the pointer outside the menu
- **THEN** the menu closes, `Escape` leaves focus on the trigger, and neither
  press moves an open card or runs a Git command

#### Scenario: Unavailable commands

- **GIVEN** no repository is resolved
- **WHEN** the user opens the toolbar menu
- **THEN** the trigger is available, Refresh is unavailable and dimmed, and
  Show Log Output can still open the output card

- **GIVEN** another Git operation is running
- **WHEN** the user opens the toolbar menu
- **THEN** the menu opens with Refresh unavailable and dimmed like the other
  disabled menu rows, while Show Log Output stays available

#### Scenario: Menus exclude each other

- **GIVEN** the branch picker or another panel menu is open
- **WHEN** the user activates the toolbar's More actions trigger
- **THEN** the other menu closes and the toolbar menu opens

- **GIVEN** the toolbar menu is open
- **WHEN** the user opens the branch picker or another panel menu
- **THEN** the toolbar menu closes

## ADDED Requirements

### Requirement: Git output log

The Host SHALL keep one bounded in-memory output channel per Session for the Git
work the panel performs. Every Git invocation SHALL add one entry carrying the
time it finished, a level, a scope and a message; the message SHALL name the
command, its duration and, when it fails, its exit code and the first line of
Git's error text. Repository discovery SHALL add a scan-start note, an
opened-repository note and a scan-completed note. The channel SHALL keep at most
1,000 entries, SHALL NOT record command stdout, and SHALL NOT require a
repository path from the browser: the guarded RPC reads entries after a cursor
for the calling Session and clears only that Session's entries.

Choosing **Show Log Output** SHALL open an overlay card in the same shape as the
commit details card, without running a Git command, and SHALL close an open
commit details card. The card SHALL show one row per entry with its timestamp,
level, scope and message, SHALL poll for newer entries while it is open and
visible, SHALL scroll to the newest entry as entries arrive, and SHALL offer
Refresh and Clear controls. It SHALL show loading, empty and failure states, and
a note when the bounded channel dropped entries the card had not read. The back
control, `Escape` after any open menu or prompt has had the key, and opening
commit details SHALL close the card.

#### Scenario: Inspecting the Git output

- **GIVEN** the panel has resolved the repository and read its status
- **WHEN** the user chooses Show Log Output
- **THEN** the card lists timestamped rows for the scan and Git commands, each
  with its level, scope, command and duration, and the toolbar menu closes

#### Scenario: A new command appears while the card is open

- **GIVEN** the output card is open
- **WHEN** another panel action runs a Git command
- **THEN** a later poll adds that command's row without closing the card

#### Scenario: Clearing the output

- **WHEN** the user activates Clear
- **THEN** the Host removes the Session's entries, and the card shows its empty
  state while remaining open

#### Scenario: Dismissing the output card

- **WHEN** the user presses `Escape` with no menu or prompt open, or activates
  the back control
- **THEN** the card slides away and the panel returns to the change list

#### Scenario: Opening commit details replaces the output

- **GIVEN** the output card is open
- **WHEN** the user opens a commit's details
- **THEN** the output card closes and the commit details card shows

#### Scenario: No repository still exposes the log

- **GIVEN** the Session's directory is not a Git repository
- **WHEN** the user opens the toolbar menu and chooses Show Log Output
- **THEN** the card opens and lists the failed discovery commands instead of
  being unavailable

#### Scenario: Dropped entries are reported

- **GIVEN** the channel filled and discarded entries the card had not read
- **WHEN** the card next polls
- **THEN** it keeps the entries it already shows and notes that earlier output
  was dropped
