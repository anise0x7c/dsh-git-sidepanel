### Requirement: Diffs and commit details

The panel SHALL open a unified, line-numbered diff tab for any listed file,
showing additions and removals and the file's path with rename information
when applicable. A staged entry compares against the committed version, an
unstaged entry against the index, an untracked entry shows its content as
added lines, an unresolved conflict shows the working copy against HEAD
instead of an empty diff, with each conflict block visually grouped by side:
current-side lines share a green surface with an opening marker in a stronger
green, incoming-side lines share a blue surface with a closing marker in a
stronger blue, common-ancestor lines and a diff3 base marker share a neutral
surface, and the separator line keeps the plain diff background, and a
past-commit entry compares that commit with its first parent or with the empty
tree for a root commit and identifies the commit. A
staged or unstaged renamed file SHALL report its rename source and destination
with zero changes for a pure rename or the real content changes with its
rename information.
Every line inside a hunk SHALL stay in its hunk as context, deletion or
addition with its own text, even when that text begins with `--` or `++`, and
SHALL not replace the compared file's path. Binary files SHALL be identified
rather than rendered, and an over-large diff SHALL be marked truncated and
keep only complete lines that fit within the limit.
Without line wrapping, a diff too wide for the pane SHALL scroll horizontally,
and each changed line SHALL paint its addition or deletion surface across the
full scrollable width of the diff so no part of a line shows an unpainted
background sideways. Line wrapping SHALL be off until enabled in the plugin
settings; when it is on, long diff lines SHALL wrap at the pane width without
horizontal scrolling, each wrapped row SHALL keep the line's addition or
deletion surface, and an already open diff tab SHALL follow a saved change to
the switch without reloading the diff.
The two line-number gutters SHALL size themselves to the widest rendered line
number while staying compact, the old-line gutter SHALL carry a trailing
separator, and hunk headers SHALL stand out with a heavier weight, rounded
corners and a distinct background inset from the diff edges.
A diff tab SHALL offer a control beside the file name that opens the compared
file in the host's file preview without closing or replacing the diff tab,
revealing a preview that is already open instead of duplicating it, and a
preview that cannot open SHALL report a notice.
For an unresolved working-tree conflict, each conflict block SHALL offer
normal-weight rounded action buttons that match the hunk header's surface and
left inset, with a visible hover highlight, to keep the current side, the
incoming side or both sides, with both keeping the current side before the
incoming side. Applying one SHALL replace only that block in the working copy,
leaving the index and unresolved state untouched, and SHALL refresh the diff; a
selection whose block is no longer the one the user saw or whose target is not
an ordinary file SHALL be refused without changing the file. Staged and
committed diffs SHALL NOT offer conflict block actions.
Opening another file SHALL reuse the open diff tab. A diff tab SHALL remain
bound to the repository it was opened from when the selection or view changes,
and SHALL show a retryable failure if that repository becomes unavailable. When
the originating repository still exists under the same canonical root after
the plugin instance reloads so its identity changes, the tab SHALL rediscover
repositories once and retry its request once with the current identity for that
canonical root, keeping the diff visible instead of failing; a failed retry
SHALL show the original retryable failure.

Choosing **View Details** for a commit SHALL show its complete subject, wrapped
instead of truncated when the card is narrow, followed by its full commit
author and relative time, identifier, message body when present, and badges for
every branch and tag that points at the commit, with changed files as a folder
tree with file icons, status letters pinned to each row's trailing edge, rename
origins and folder toggles, with a way back to the change list. The back
control SHALL share the subject's row, and the author/time, identifier, message
body, badges and file list below it SHALL align to the card's left edge without
an extra indent.
Unbranched folder chains join
with `/`, subfolders precede files, and every folder starts expanded whenever
details open. Each folder nesting level SHALL add the same 10-pixel step used
elsewhere in the panel. Nested folder-tree rows SHALL show vertical indentation guide
lines only while the mouse pointer is within the commit-details view; entering
that section SHALL reveal every guide line inside it, marking every enclosing
folder and running continuously through the rows that share that level.
Connected guide segments SHALL meet without overlapping paint, keeping one
weight across row boundaries.
Root-level rows SHALL have no guide lines, only the current nesting level of
the row under the pointer SHALL be highlighted more strongly than the other
displayed lines, and that highlight SHALL stay within the hovered row's
current parent-folder scope rather than repeating on sibling folders at the
same column. The guide lines SHALL not intercept pointer input.
Activating a file row's selection control or its row surface
SHALL open that commit's diff. A commit with no changed files SHALL say so, a
failed read SHALL offer retry, and a stale details request SHALL be reported
instead of opening an empty view. The details card SHALL overlay the
still-mounted change list, graph and commit box without changing their split
or scroll positions, take no input underneath, and close through its back
control or Escape unless a menu or prompt owns Escape first. Its appearance
SHALL follow reduced-motion preferences. Toggling details SHALL not change the
repository, and folder collapse state lasts only while that details view is
open.

Why: reviewing a change must show exactly what Git compares, while inspecting a
commit must not destroy the panel state the user was working in.

Boundary: the diff tab keeps its originating repository, not the current
selection; an identity obtained by rediscovery after a plugin reload is used
only for an entry with the originating repository's canonical root; commit
comparisons always use the first parent or the empty tree, and unavailable
repositories fail with retry rather than falling back to another path or
repository. Conflict block actions rewrite the working copy only; staging the
resolutions and completing the Git operation remain separate actions.

#### Scenario: Compare the right sides

- **WHEN** the user opens a staged, unstaged, untracked or committed file
- **THEN** the diff shows the matching comparison and commit identity, with
  line numbers and added/removed markers

#### Scenario: Conflict diff shows sides and markers

- **WHEN** the user opens the diff of an unresolved conflict row
- **THEN** the diff compares the working copy with HEAD and shows each conflict
  block's current, incoming, common-ancestor and marker lines with distinct
  surfaces, while ordinary lines keep their addition, deletion or context
  rendering

#### Scenario: Resolve one conflict block from its diff

- **GIVEN** an unresolved conflict file diff with one or more conflict blocks
- **WHEN** the user keeps the current side, the incoming side or both sides
  for one block
- **THEN** only that block's markers are removed and replaced with the chosen
  sides in the working copy, the index and unresolved state stay unchanged,
  and the diff refreshes; a changed block or non-regular target is refused
  without changing the file

#### Scenario: Open the diff file in the file preview

- **GIVEN** a diff tab for a changed file
- **WHEN** the user activates the file-preview control
- **THEN** the file opens in the host's file preview, the diff tab stays open,
  an already-open preview is revealed instead of duplicated, and a preview
  that cannot open reports a notice

#### Scenario: Working-tree rename diff names both paths

- **GIVEN** a staged or unstaged file is renamed and its change row names the
  original path
- **WHEN** the user opens its diff
- **THEN** the diff reports the rename source and destination with zero
  additions and deletions for a pure rename or the real changed hunk, and a
  rename source that is option-shaped, malformed, absolute, escaping or
  passes through a symbolic link is refused without reading outside the
  repository

#### Scenario: Header-like changed lines stay in the diff

- **WHEN** a hunk deletes a line beginning with `--` or adds a line beginning
  with `++`
- **THEN** the line stays in its hunk as a deletion or addition with its text
  intact, counts toward the change totals, and the diff still names the
  compared file

#### Scenario: Wrap long diff lines

- **GIVEN** line wrapping is enabled in the plugin settings
- **WHEN** a diff line or hunk header is wider than the pane
- **THEN** it wraps at the pane width with no horizontal scroll, its addition or
  deletion surface covers every wrapped row, and changing the saved switch
  updates an open diff tab without reloading the diff

#### Scenario: Over-large diff keeps complete lines

- **WHEN** a diff exceeds the size limit
- **THEN** it is marked truncated and contains only complete lines and
  characters that fit within the limit

#### Scenario: Reuse and bind the diff tab

- **GIVEN** a diff tab is open from one repository
- **WHEN** the user opens another file or switches repositories
- **THEN** the same tab shows the new file, or still addresses its original
  repository and offers retry when that repository is unavailable

#### Scenario: Diff tab after a plugin instance reload

- **GIVEN** a diff tab is open from a repository
- **WHEN** the plugin instance reloads so the tab's repository identity is no
  longer recognised while the canonical root still exists
- **THEN** the tab rediscovers once, retries once with the current identity
  matching that canonical root, and keeps showing the same file's diff; a
  failed retry shows the original retryable failure, and a removed repository
  still shows the retryable failure

#### Scenario: Details overlay returns the panel

- **WHEN** the user opens commit details and then returns
- **THEN** the change list, graph and commit box are still in place with the
  same split, scroll positions and expanded commits, and no Git command ran

#### Scenario: Complete commit details

- **GIVEN** a commit whose subject or full identifier exceeds the card width
  and that carries branches and tags
- **WHEN** the user opens its details
- **THEN** the subject and full identifier wrap instead of truncating, the
  author/time sits between the subject and identifier, every branch and tag
  badge appears below the message, and the content below the back control
  aligns with the card's left edge
