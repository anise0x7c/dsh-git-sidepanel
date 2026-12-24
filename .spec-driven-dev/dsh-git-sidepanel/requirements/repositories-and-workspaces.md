### Requirement: Repositories and workspace switching

The panel SHALL summarize the selected repository with its current branch,
whether HEAD is detached or has no commits yet, its upstream, and its ahead and
behind counts. The toolbar SHALL show the selected repository and branch in one
picker, showing nonzero ahead and behind counts as up-arrow and down-arrow
indicators paired with the counts. Opening that picker SHALL present the
discovered repository choices and the applied repository's branches in one
bottom-anchored floating panel like the operation prompts, laid out in two
independently scrolling side-by-side columns at every panel width, with
overflowing text in headings, groups, rows and notes truncated by an ellipsis
instead of wrapping. A filter field SHALL narrow both columns at once, each
column SHALL show its row count, and the applied repository and checked-out branch
SHALL be marked; a repository row SHALL show its kind glyph and, for a nested
repository, its parent path. Choosing a repository or branch there SHALL apply
at once: a repository row switches the panel to that repository and a branch
row checks out that local or remote-tracking branch. The checked-out branch
row SHALL remain marked with its check glyph but SHALL be unavailable to
pointer and keyboard activation, so it cannot be triggered into a no-op; the
applied repository row SHALL stay selectable. The panel SHALL stay open after
a choice and its branch list SHALL refresh in place; it SHALL have no confirm
action, and **Close** or Escape SHALL only close it and return focus to the
picker trigger. The user SHALL be able to switch to any discovered repository,
even while the Repositories partition is hidden, and a repository switch there
SHALL behave like choosing its row in the partition. Opening the picker SHALL
focus its filter field, each column SHALL be one keyboard stop whose available
rows the arrow keys, Home and End move through while skipping unavailable
rows, ArrowDown from the filter SHALL enter the first available row or stay in
the filter when none is available, and rows SHALL be unavailable while a write
runs. When no repository is discovered for the Session, the panel SHALL
explain that and offer **New Repository...**, **Clone...** and **Refresh**
instead of change actions.

The Repositories partition SHALL list the repository containing the Session
directory and repositories below it as a tree indented under their nearest
enclosing repository. The list SHALL use list semantics with a native selection
control for each row; rows SHALL show the repository name and kind, mark the
selected repository as the current item, and switch on pointer, Enter or
Space. A plain row activation SHALL replace the Workspace selection with that
repository and make it active; Ctrl/Cmd activation SHALL toggle one repository
in or out of the selection without clearing the others, and Shift activation
SHALL select the inclusive range from the current anchor to the activated row
in visible list order, making the activated repository active. Toggling an
unselected repository SHALL add it and make it active; toggling the last
selected repository SHALL keep it selected, and removing the active repository
SHALL make an adjacent remaining selected repository active. Every selected
row SHALL keep its repository glyph with the selected icon treatment instead
of replacing it with a checkbox and SHALL expose its checked state to assistive
technology, and the selected set SHALL never be empty while discovered
repositories exist.
Deselecting a repository SHALL remove its Workspace block and cancel its
outstanding status read without affecting other selected repositories. The
list SHALL have one roving tab stop: the arrow keys move between
rows, Left and Right collapse and expand or move to the parent or first child,
Home and End move to the first and last row, and the context-menu key opens
that row's Source Control actions. Repositories that enclose others SHALL offer
a disclosure that hides or shows their subtree without selecting it, and the
selected repository's ancestors SHALL stay expanded so the selected row
remains visible. Repository rows SHALL start one nesting level below the
Repositories title at the same header level as a Workspace change-group header,
with status notes under the section following that first level. A repository's
disclosure chevron SHALL occupy the leading flow slot from the start of the
row's indent rather than sitting inside the indentation gap, and SHALL keep a
22-pixel square hit area. A repository row without children SHALL omit that
slot entirely so its icon and name start at the row's leading inset without
extra space. Every repository nesting level SHALL add the same 10-pixel step
used by the Workspace, so direct child repositories sit one step below their
parent repository and deeper descendants add one step per level.
Nested repository rows SHALL show
vertical indentation guide lines only while the mouse pointer is within the
Repositories section; entering that section SHALL reveal every guide line
inside it, aligning each ancestor guide with that repository's disclosure
chevron and running continuously through the rows that share that level.
Connected guide segments SHALL meet
without overlapping paint, keeping one weight across row boundaries. Rows
directly under the Repositories title
SHALL have no guide lines, only the current nesting level of the row under
the pointer SHALL be highlighted more strongly than the other displayed lines,
and that highlight SHALL stay within the current level's own repository scope
rather than repeating on every repository at the same column. The guide lines
SHALL not intercept pointer input. A Session directory that is not itself a
repository SHALL show a warning icon immediately to the right of the Repositories title and count
while descendants exist, with the found count and the missing-workspace note in
the icon's hover tooltip instead of an inline note, and SHALL select the
  default repository when descendants exist; only zero repositories show the
  empty state. Discovery SHALL include the containing repository and
  descendants regardless of whether the Repositories partition is shown, so a
  Session directory outside a repository directly shows the first discovered
  repository. Discovery SHALL enumerate candidates from the filesystem, stay
  bounded, not follow symbolic links, skip hidden directories, `.git` and
  `node_modules`, and report a truncated list rather than scanning without
  limit. It SHALL resolve the containing repository and each candidate's
  repository root and kind through Git on the Host: a candidate counts only
  when Git reports it as a work tree, a directory whose Git metadata Git cannot
  resolve SHALL NOT be listed, and an ordinary repository, a linked worktree
  and a submodule SHALL be distinguished as Git's metadata identifies them.
  A descendant working tree whose Git directory lies in another discovered
  repository's submodule storage SHALL NOT be listed when Git reports no
  active superproject for it or the superproject's current `.gitmodules` does
  not list its path, while a genuine submodule or an ordinary nested
  repository SHALL remain listed.
  Git that cannot run SHALL fail discovery as unavailable Git rather than
  report an empty repository list. Discovery SHALL run when the panel opens, on
  manual refresh and after the panel creates or clones a repository; list-only
  repositories are not watched.

Every repository row SHALL open the Source Control actions for that
repository, and an adaptive row action SHALL be present only when a branch has
a usable remote: it runs Sync when the branch tracks an upstream and Publish
Branch otherwise. A row's Sync action SHALL show the same up-arrow and
down-arrow indicators with that repository's ahead and behind counts, omitting
zero counts; list-only rows use the Host's counts while the selected row
follows its live status. Activating a row action on another repository SHALL
select that repository first. A repository row's trailing actions SHALL align
with the action controls of the pane-level section headers. While a write
runs, row selection controls and row actions SHALL be unavailable, while each
disclosure SHALL stay available and keyboard-reachable so collapsing or
expanding a subtree runs no Git and changes no selection.
A row's adaptive action and divergence SHALL reflect branch, upstream and
remote configuration changes made in the panel or by Git, while opening or
refreshing the Repositories partition SHALL keep those row actions current
without scanning each listed repository's working tree.

Switching the selected repository SHALL close transient surfaces, reload the
selected repository's data, hide the previous repository's commit graph and
references immediately, cancel superseded in-flight reads without reporting the
cancellation as a failure, keep commit-message drafts per repository and
prevent a late answer from the previous repository from changing the new one.
Switching the active repository within a multi-repository Workspace selection
SHALL keep the other selected repositories and their drafts and Workspace
blocks, seed the previous active repository's Workspace block from its last
status while cancelling its active read, and reset the toolbar and commit graph
to the new active repository. Choosing a repository already in the selection
from the toolbar picker SHALL make it active without clearing the selection;
choosing any other repository SHALL replace the selection with it.
A running write SHALL prevent switching. Hiding or showing the Repositories
partition SHALL keep the selected repository, loaded list and collapse state
without rediscovering or blocking on a running write. An open diff tab SHALL
stay bound to the repository it opened from.

A repository's identity SHALL stay the same for as long as the plugin instance
is loaded. When the plugin instance reloads and a request for the selected
repository fails because its identity is no longer recognised, the panel SHALL
rediscover repositories once and retry that request once with the repository's
current identity; it SHALL keep the same repository selected and preserve its
draft, open surfaces and repository disclosure state, reporting no unavailable
repository. If the retried request also fails, the panel SHALL report the
original failure. A late failure from a repository the user has already
switched away from SHALL NOT trigger rediscovery or change the current
selection or reported state. The same one-time rediscovery and retry SHALL
keep a selected non-active repository in the Workspace selection, update its
Workspace block with the current identity and leave the active repository and
other selected repositories unchanged. When the selected repository is removed,
leaves the allowed repository scope or is no longer in the Host's discovery
list, the panel SHALL report that it is unavailable at most once per selection
and fall back to the default repository or the no-repository state; a selected
non-active repository that disappears from discovery SHALL be pruned from the
selection and its Workspace block removed.

**New Repository...** SHALL ask only for the initial branch and object hash
algorithm (SHA-1 by default, SHA-256 offered), write only Git metadata without
starter files or a commit, select the new repository, and leave existing
workspace files untouched and untracked. It SHALL refuse an existing
repository or any existing `.git` metadata, including an unusable `.git` file
or directory, with a repository-exists failure and without writing anything;
it SHALL refuse an invalid branch or unknown hash as a bad request, and keep
the form with its values on failure. **Clone...** SHALL ask for a URL and a folder inside the Session
directory, reject an empty URL, an absolute or escaping destination, a
destination whose existing path passes through a symbolic link or is itself a
symbolic link, a destination that resolves outside the real Session directory,
and an ordinary existing target before running Git, report the destination and
new repository, refresh the list without switching the panel, and keep the
form on failure. Cancelling either form SHALL run no Git.

Why: one Session may contain several work trees, users compare and act on
several of them at once, and the active repository must remain the single
source of truth for the toolbar and commit graph while every selected
repository keeps its own reads, drafts and writes without mixing state or
dropping the user's work.

Boundary: repository identity is assigned by the Host within the named
Session's directory namespace. Identities are opaque, bound to their Session
and unusable from another Session or plugin instance; the panel treats paths
as display data and never lets a browser-supplied path choose a repository.
Unknown, foreign, removed or out-of-scope repositories are refused without
falling back to a path lookup. A Session identity is addressing rather than
caller authentication, so a trusted local caller that names another Session
reaches that Session's directory and identities; each repository identity is
still bound to the Session it was issued for, so it does not resolve under
another Session label. Host-assigned identities change only when the plugin
instance reloads; the panel may match an entry from Host discovery or status by
its canonical root to keep local state and open tabs attached to the same
repository, but every repository operation still addresses a current
Host-assigned identity and the Host still rechecks it.

#### Scenario: Default selection and no-repository state

- **GIVEN** the Session directory is not a repository and no repository is
  found
- **WHEN** the panel opens
- **THEN** it explains the missing repository and offers New Repository...,
  Clone... and Refresh, with no stage, commit or discard controls

#### Scenario: Switch repositories without leaking state

- **GIVEN** two discovered repositories and a draft in the first
- **WHEN** the user selects the second repository
  - **THEN** transient surfaces close, the second repository's summary, changes
    and graph load, and returning restores the first repository's draft while
    late answers from either repository are ignored

#### Scenario: Select several repositories together

- **GIVEN** three repositories are listed in the Repositories partition and the
  first is active
- **WHEN** the user toggles the second repository with Ctrl/Cmd and selects the
  inclusive range through the third with Shift
- **THEN** every selected row keeps its repository glyph with the selected icon
  treatment, the Workspace shows one block per selected repository in list
  order, the last activated repository is active and owns the toolbar and
  commit graph, and plain activation of one row again replaces the selection
  with only that repository

#### Scenario: Keep at least one selected repository

- **GIVEN** one repository is selected and active
- **WHEN** the user toggles it with Ctrl/Cmd
- **THEN** it stays selected and active

#### Scenario: Deselect a non-active repository

- **GIVEN** two repositories are selected in the Workspace
- **WHEN** the user toggles the non-active repository out of the selection
- **THEN** its Workspace block disappears, its in-flight Workspace status read
  is cancelled and the active repository, its draft and its graph stay unchanged

#### Scenario: Renewed identity of a selected non-active repository

- **GIVEN** a repository is selected in the Workspace but is not active
- **WHEN** a read for it fails because the plugin instance reloaded and its
  identity changed
- **THEN** the panel rediscovers once, retries once with the current identity,
  updates that repository's Workspace block and keeps the active repository
  unchanged

#### Scenario: Repository identity changes after a plugin reload

- **GIVEN** a repository is selected with a draft, open surfaces and disclosure
  state, and the plugin instance reloads so the repository's identity changes
- **WHEN** a request carrying the old identity fails as unavailable
- **THEN** the panel rediscovers repositories once, retries that request once
  with the current identity, keeps the same repository selected with its draft,
  open surfaces and disclosure state, and reports no unavailable repository;
  if the retry also fails, it reports the original failure, while a late
  failure from a repository the user already switched away from neither
  rediscovers nor changes the current selection

#### Scenario: Selected repository is really unavailable

- **GIVEN** a repository is selected
- **WHEN** it is deleted, leaves the allowed scope or disappears from the
  Host's discovery list
- **THEN** the panel reports it as unavailable once for that selection and
  falls back to the default repository or the no-repository state

#### Scenario: New status arrives before history

- **WHEN** the selected repository switches and the new repository's status
  arrives before its commit history
- **THEN** the previous repository's graph and reference colors are already
  gone, the graph pane shows loading, and a late answer from the old history
  request does not replace it

#### Scenario: Descendant discovery without the Repositories partition

- **GIVEN** the Session directory is not a repository and a descendant
  repository exists, with the Repositories partition hidden
- **WHEN** the panel opens and later shows the Repositories partition
- **THEN** the first discovered repository is selected and shown without
  offering repository creation, and showing the partition neither rediscovers
  nor changes the selection

#### Scenario: Switch repositories from the toolbar

- **GIVEN** the Repositories partition is hidden and two repositories are
  discovered
- **WHEN** the user picks the second repository from the repository column of
  the single toolbar picker
- **THEN** the panel switches its status, branch and graph to that repository
  at once while the partition stays hidden and the picker stays open

#### Scenario: Repository and branch choices share one picker

- **GIVEN** a repository is selected and the toolbar picker is closed
- **WHEN** the user opens the toolbar picker
- **THEN** one floating panel shows the discovered repositories and the applied
  repository's local and remote-tracking branches in independently scrolling
  columns, with a filter field and a single Close action

#### Scenario: Keyboard repository list

- **GIVEN** a repository tree with nested repositories and one selected
  repository under a collapsed ancestor, while no write is running
- **WHEN** the user moves through the list with arrow keys, Home or End and
  activates a row with Enter, Space or the context-menu key
- **THEN** focus stays within one roving tab stop, the selected row remains
  visible under expanded ancestors, and collapsing a selected repository's
  ancestor leaves it expanded

#### Scenario: Repository disclosures while a write runs

- **GIVEN** a repository tree with a collapsible ancestor and a running write
- **WHEN** the user collapses or expands a repository's subtree with its
  disclosure by pointer or keyboard
- **THEN** the disclosure stays available and keyboard-reachable while row
  selection and row actions are unavailable, the subtree hides or shows
  without running Git or changing the selection, and the selected repository's
  ancestors stay expanded

#### Scenario: Choices apply at once and the panel stays open

- **GIVEN** the toolbar picker panel is open with its applied repository and
  branch
- **WHEN** the user chooses another repository or branch
- **THEN** the repository switch or branch checkout runs at once, the row is
  marked applied, the panel stays open and the branch column refreshes
- **AND** the checked-out branch row is marked current with its check glyph and
  is unavailable to pointer and keyboard activation, so it runs no Git

#### Scenario: Keyboard navigation skips the checked-out branch

- **GIVEN** the toolbar picker lists the checked-out branch beside another
  branch and no write is running
- **WHEN** the user enters the list with ArrowDown from the filter or moves
  through it with arrow keys, Home or End
- **THEN** the checked-out branch is disabled and marked current, focus moves
  only between available rows, and when the filter leaves only the checked-out
  branch available, focus stays in the filter with Close and Escape still usable

#### Scenario: Close the toolbar picker

- **GIVEN** the toolbar picker panel is open
- **WHEN** the user presses Escape or activates Close
- **THEN** the panel closes without running Git and focus returns to the toolbar
  picker trigger

#### Scenario: Create a repository in place

- **WHEN** the user confirms New Repository... with a branch and hash in a
  folder that is not a repository
- **THEN** only Git metadata is created, existing files stay untouched and
  untracked, the new repository is selected, and the branch is reported

#### Scenario: Refuse existing Git metadata

- **WHEN** the user confirms New Repository... in a folder that already
  contains a `.git` directory or file, even when that metadata is broken or
  unusable
- **THEN** the request fails as repository-exists and writes nothing, while an
  invalid branch or object format for a plain folder still fails as a bad
  request

#### Scenario: Sync divergence indicators

- **GIVEN** a branch tracks an upstream with commits ahead and behind
- **WHEN** the toolbar picker and the repository rows are shown
- **THEN** the toolbar picker shows the ahead and behind counts with
  up and down arrows, and the tracked row's Sync action shows the same arrows
  and counts
