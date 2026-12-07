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
