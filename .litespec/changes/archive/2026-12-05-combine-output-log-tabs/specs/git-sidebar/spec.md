# git-sidebar delta

## MODIFIED Requirements

### Requirement: Toolbar overflow menu

The branch toolbar SHALL carry its own **More actions...** menu beside the
refresh control, opened by a trigger that reports whether the menu is currently
open. The menu SHALL offer **Refresh**, which re-reads the repository summary
and commit history and then closes the menu, and **Show Output**, which opens
the one output card on the last viewed channel tab and then closes the menu. The
trigger SHALL stay available when no repository is resolved, so the log stays
reachable while repository discovery is failing; **Refresh** SHALL be
unavailable while no repository is resolved or another Git operation runs, and
**Show Output** SHALL stay available in both states because it only reads Host
logs. The menu SHALL close on `Escape`, without consuming that key and leaving
focus on the trigger, and on a pointer press outside it. Opening the toolbar
menu SHALL close the branch picker, the commit action menu and the commit
graph's overflow menu, and opening any of those SHALL close the toolbar menu.
While the menu is open, `Escape` SHALL close only the menu, leaving an open
commit-details or output card in place.

#### Scenario: Opening the toolbar menu

- **WHEN** the user activates the toolbar's More actions trigger
- **THEN** a menu opens below it listing Refresh and Show Output, and the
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
  Show Output can still open the output card

- **GIVEN** another Git operation is running
- **WHEN** the user opens the toolbar menu
- **THEN** the menu opens with Refresh unavailable and dimmed like the other
  disabled menu rows, while Show Output stays available

#### Scenario: Menus exclude each other

- **GIVEN** the branch picker or another panel menu is open
- **WHEN** the user activates the toolbar's More actions trigger
- **THEN** the other menu closes and the toolbar menu opens

- **GIVEN** the toolbar menu is open
- **WHEN** the user opens the branch picker or another panel menu
- **THEN** the toolbar menu closes

### Requirement: Git output log

The Host SHALL keep a bounded in-memory Git output channel per Session for the
Git work the panel performs. Every Git invocation SHALL add one entry carrying
the time it finished, a level, a scope and a message; the message SHALL name the
command, its duration and, when it fails, its exit code and the first line of
Git's error text. Repository discovery SHALL add a scan-start note, an
opened-repository note and a scan-completed note. The channel SHALL keep at most
1,000 entries, SHALL NOT record command stdout, and SHALL NOT require a
repository path from the browser: the guarded RPC reads one channel's entries
after a cursor for the calling Session and clears only that Session's entries in
that channel.

Choosing **Show Output** SHALL open one overlay card in the same shape as the
commit details card, without running a Git command, and SHALL close an open
commit details card. The card SHALL offer **Git** and **AI Commit** channel tabs,
the Git tab SHALL show one row per Git entry with its timestamp, level, scope
and message, and the card SHALL open on the last viewed tab, defaulting to Git.
The tab buttons SHALL switch the channel in place without closing the card, and
each channel SHALL keep its rows and cursor while the panel remains mounted.
The card SHALL poll the visible channel while it is open and visible, SHALL
scroll to the newest entry as entries arrive, and SHALL offer Refresh and Clear
controls that affect only the visible tab. It SHALL show loading, empty and
failure states, and a note when the visible channel dropped entries the card had
not read. The back control, `Escape` after any open menu or prompt has had the
key, and opening commit details SHALL close the card.

#### Scenario: Inspecting the Git output

- **GIVEN** the panel has resolved the repository and read its status
- **WHEN** the user chooses Show Output and the Git tab is active
- **THEN** the card lists timestamped rows for the scan and Git commands, each
  with its level, scope, command and duration, and the toolbar menu closes

#### Scenario: A new command appears while the card is open

- **GIVEN** the output card is open on the Git tab
- **WHEN** another panel action runs a Git command
- **THEN** a later poll adds that command's row without closing the card

#### Scenario: Switching to the AI commit tab

- **GIVEN** the output card is open on the Git tab with Git rows
- **WHEN** the user activates the AI Commit tab
- **THEN** the same card stays open, the Git rows are replaced by the AI commit
  rows, the AI Commit tab reports that it is active, and the back control and
  card surface stay in place

#### Scenario: Remembering the last tab

- **GIVEN** the user viewed the AI Commit tab and closed the card
- **WHEN** the user chooses Show Output again
- **THEN** the card opens on the AI Commit tab

#### Scenario: Clearing the output

- **WHEN** the user activates Clear on the Git tab
- **THEN** the Host removes the Session's entries in the Git channel, the card
  shows the Git tab's empty state while remaining open, and the AI commit
  channel keeps its rows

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
- **WHEN** the user opens the toolbar menu and chooses Show Output
- **THEN** the card opens and lists the failed discovery commands instead of
  being unavailable

#### Scenario: Dropped entries are reported

- **GIVEN** the Git channel filled and discarded entries the card had not read
- **WHEN** the card next polls the Git tab
- **THEN** it keeps the entries it already shows and notes that earlier output
  was dropped

### Requirement: AI commit log

The Host SHALL keep a second bounded in-memory output channel per Session for
commit-message generation, separate from the Git output channel, so Git traffic
cannot evict a generation trace. Every generation SHALL add entries for its
request start, the model route, the repository's branch and changed-file count,
the prompt shape (file-excerpt and recent-subject counts, character count,
truncation and skipped credential paths), the model call start, the first text
latency, the stream finish reason, the generated message length and the total
duration. A failed generation SHALL add an error entry naming its stable failure
code and a bounded failure message. The channel SHALL keep at most 1,000 entries,
SHALL NOT record diff text, prompt text or the generated message, and SHALL be
read and cleared independently from the Git channel through the guarded RPC for
the calling Session.

The **AI Commit** tab of the output card SHALL show one row per commit entry
with its timestamp, level, scope and message, without running a Git command or a
generation. The tab SHALL poll the commit channel while it is visible, SHALL
scroll to the newest entry as entries arrive, and SHALL offer Refresh and Clear
controls that affect only the commit channel. It SHALL show loading, a
generation-specific empty state and failure states, and a note when the channel
dropped entries the card had not read. Switching away from the tab SHALL stop
its polling without closing the card or losing its rows and cursor.

#### Scenario: Inspecting a successful generation

- **GIVEN** the user generated a commit message for the working tree
- **WHEN** the user chooses Show Output and activates the AI Commit tab
- **THEN** the card lists timestamped `suggest` rows for the model route, prompt
  shape, first text, finish reason and generated message length

#### Scenario: Inspecting a failed generation

- **GIVEN** a generation failed because no model route is available
- **WHEN** the user opens the AI Commit tab
- **THEN** the newest row is an error naming `model-unavailable` and the failure
  message, and the box still holds its text

#### Scenario: Repository data stays out of the log

- **GIVEN** a generation describes a changed file with a distinctive diff line
- **WHEN** the user opens the AI Commit tab
- **THEN** no row contains that diff line, the prompt text or the generated
  message, and the rows carry counts and durations instead

#### Scenario: Clearing only the AI commit log

- **GIVEN** both channels hold entries
- **WHEN** the user activates Clear on the AI Commit tab
- **THEN** the Host removes only the commit-channel entries, the tab shows its
  empty state, and switching back to Git still lists the Git entries

#### Scenario: The commit channel fills up

- **GIVEN** the commit channel filled and discarded entries the card had not read
- **WHEN** the card next polls the AI Commit tab
- **THEN** it keeps the entries it already shows and notes that earlier output
  was dropped

#### Scenario: No repository still exposes the AI log

- **GIVEN** the Session's directory is not a Git repository
- **WHEN** the user chooses Show Output and activates the AI Commit tab
- **THEN** the tab opens with its empty state instead of being unavailable
