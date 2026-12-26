### Requirement: Committing and AI commit messages

The commit box SHALL accept a multi-line message and commit only staged
changes. A blank message SHALL disable every commit action. When nothing is
staged, Commit, Commit and Push and Commit and Sync SHALL first ask whether to
stage every change and commit them together; Amend SHALL not stage anything
by itself. While a merge is in progress, those smart commit modes SHALL finish
the merge with the current index without the stage-all question, and SHALL
work even when conflict resolution left no diff against HEAD; the commit box
hint SHALL say that the commit finishes the merge. Success SHALL clear the
message and refresh changes and history; a
failure SHALL keep the message and staged files and report Git's error. When
the workspace is clean, the branch tracks an upstream and is ahead, the primary
action SHALL become a Sync action naming the ahead count; it SHALL run Sync
without a message, offer no commit modes, and return to Commit as soon as a
change appears.
While any conflict remains unresolved, every commit action SHALL be refused
before staging or committing, including a commit that stages every change
first; the failure SHALL keep the message and staged files and report the
conflict.

Each selected repository in the Workspace SHALL have its own commit box with
its own draft, suggestion state and locked/busy presentation. Commit, amend,
push, sync and Undo Last Commit from one box SHALL use that repository's draft
and status only: success SHALL clear that repository's draft and leave other
drafts alone, failure SHALL keep that repository's draft and staged files, and
only an active repository's commit SHALL refresh the commit graph. Opening a
commit mode menu in one repository SHALL be exclusive with the other
repositories' commit menus and outside presses, Escape and choosing a mode
SHALL close the owning menu. A repository whose commit box is locked by another
repository's write SHALL keep its draft visible while its controls are
unavailable.

The primary commit control SHALL offer a menu with Commit, Commit (Amend),
Commit and Push and Commit and Sync; both halves share one disabled state,
combined actions need an upstream and explain why they are unavailable, and
the menu closes on selection, outside press or Escape.

The Workspace **Commit** submenu SHALL offer Commit, Commit Staged, Commit
All, Undo Last Commit, Abort Rebase, Abort Merge, the staged-only, all and
signed-off amend variants, and the signed-off variants. All SHALL use the
current
message and respect an empty message or running operation; amend replaces
HEAD, Commit All stages everything without another confirmation when no
conflict is unresolved, Undo Last
Commit confirms and leaves changes staged, signed-off adds Git's
`Signed-off-by` trailer, Abort Rebase is available only during a rebase, and
Abort Merge is available only during a merge and confirms before clearing it.
Only the chosen variant SHALL run; success refreshes and clears where
appropriate, and failure keeps the message and staged files.

The commit box SHALL offer AI message generation using the configured model
route, language, described scope and extra instructions. With no saved
settings it SHALL use the Session's model route, the recent commit language or
English when there is no history, and all uncommitted changes. Generation
SHALL not mutate the repository, the box SHALL stay editable, and the answer
SHALL fill the box only if it still holds the text present when generation
started. A successful answer SHALL offer an undo Toast while it remains
unchanged; late answers after typing or committing SHALL be discarded.
Credential-looking paths SHALL be left out of the request with a count of
skipped files. A clean workspace, nothing to describe, busy panel, missing
model route, empty or over-limit answer, timeout or failure SHALL be reported
without changing existing text. While generation runs, the control SHALL report
generation to assistive technology and show a stop icon in place of the resting
sparkle, and the panel toolbar SHALL show its indeterminate progress bar as it
does for refresh and sync. The first activation of the stop control SHALL arm
termination and turn the control red; a second activation while armed SHALL
stop the generation without changing the commit message. Generation ending, the
control losing focus or Escape SHALL disarm it and restore its resting
appearance, and reduced motion SHALL hold the toolbar's progress bar still. The
generation deadline SHALL hold even when the model provider ignores
cancellation, and a streamed answer that exceeds the Host's bounded output
size SHALL be stopped and reported as an over-limit failure without changing
existing text.

AI generation is owned by the target repository's commit box: only one
generation runs at a time, other repositories' generation controls SHALL be
unavailable while one runs, its answer SHALL fill only that repository's draft
when the draft is still the text present when generation started, and its undo
Toast SHALL restore that repository's draft. Deselecting the generating
repository SHALL abort the generation and clear its generating state; committing
the same repository SHALL abort its generation and leave other drafts
untouched.

The plugin's settings SHALL appear in the plugin detail page's Settings tab on
DSH's Plugins page, and on a Host whose Plugins page has no Settings tab they
SHALL stay on the component row's configuration page. The form SHALL configure
language, model route, described scope and extra instructions, and SHALL offer
an on/off switch for wrapping diff lines that is off by default. The form SHALL
preview the prompt for the current values one block at a time without repository content, show every
member of short choices, mark unsaved edits and offer each field's default
without moving focus. Only an explicit save SHALL write the profile; a saved
change SHALL apply to the next generation and to open diff tabs without
restarting the plugin or running Git or a model. Incomplete routes and over-limit
values SHALL be refused while keeping edits, defaults SHALL restore only after
confirmation, and a pending restore SHALL be cancellable with Escape or leaving
the form. Save controls SHALL remain reachable while scrolling, Ctrl/Cmd+S SHALL
save, and the action bar SHALL explain why saving is unavailable. A saved model
the Host no longer lists SHALL stay visible and usable, and a Host without a
settings form SHALL leave the panel usable.

Why: committing is the panel's main write path, and AI assistance must be a
reversible draft helper rather than an unreviewed repository mutation.

Boundary: commit variants map to explicit Git operations; AI generation never
stages, commits, discards or locks Git, and only the configured model provider
receives the selected change excerpt.

#### Scenario: Commit staged changes

- **WHEN** the user commits a non-empty message with staged changes
- **THEN** exactly those changes become one commit, the message clears, and
  changes and history refresh

#### Scenario: Failure preserves work

- **WHEN** a commit or amend is rejected by Git
- **THEN** the error is reported, the message remains and staged files stay
  staged, with no success notice

#### Scenario: Unresolved conflict blocks commits

- **WHEN** the user commits, amends or commits all while a conflict is
  unresolved, even with other changes already staged
- **THEN** no Git staging or commit runs, the message and staged files remain,
  and the conflict error is reported

#### Scenario: Finish a merge

- **GIVEN** a merge is in progress and every conflict is resolved, even when
  the resolved tree matches HEAD
- **WHEN** the user commits from a commit box or a smart commit mode
- **THEN** the merge commit is created without the stage-all question, the
  message clears, and changes and history refresh

#### Scenario: Abort a merge from the Commit menu

- **GIVEN** a merge is in progress
- **WHEN** the user chooses Abort Merge and confirms
- **THEN** the merge state and its conflict resolutions are cleared, success is
  reported, and changes and history refresh; cancelling runs no Git

#### Scenario: AI fill is guarded

- **GIVEN** a generation is running with the box empty
- **WHEN** the user types before the answer arrives
- **THEN** the typed message stays, and an answer arriving after a commit is
  discarded instead of refilling the box

#### Scenario: Stalled or oversized generation

- **WHEN** a model provider ignores cancellation or keeps streaming beyond the
  Host's output bound
- **THEN** generation returns promptly as a timeout or over-limit failure,
  leaves the commit message unchanged, and does not buffer the stream without
  limit

#### Scenario: Terminate a running generation

- **WHEN** a generation is running and the user activates its control twice,
  with the second activation while termination is armed
  - **THEN** generation stops, the draft stays as it was, and no failure is
    reported

#### Scenario: Independent commit boxes and drafts

- **GIVEN** two repositories are selected with different drafts and staged
  changes
- **WHEN** the user commits the non-active repository's draft
- **THEN** only that repository receives the commit, its draft clears while the
  active repository's draft and graph stay, and the non-active block's status
  refreshes without changing the active repository's status or history

#### Scenario: AI generation targets one repository

- **GIVEN** two repositories are selected and a generation is running for the
  non-active repository
- **WHEN** the answer arrives after the user edits that repository's draft, or
  after the user deselects that repository
- **THEN** the edited draft stays in the first case; in the second case the
  generation is aborted, its generating state clears and the other selected
  repository's draft is unchanged
