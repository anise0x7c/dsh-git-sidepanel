### Requirement: Multi-repository workspaces and view partitions

The panel SHALL present its content in three top-level partitions in the fixed
order **Repositories → Workspace → Commit graph**, on the interface and in the
toolbar menu. The branch toolbar's **More actions...** menu SHALL start with
three checked view toggles for those partitions, in that order, above **Show
Output**. Toggling a view SHALL NOT close the menu, SHALL update the checked
state immediately, and SHALL expose it to assistive technology; Escape, an
outside press and choosing **Show Output** SHALL keep their existing closing
behavior, and the trigger SHALL remain available without a repository. The
stored `views` defaults SHALL be `{ repositories: false, workspace: true, graph:
true }`. A profile without a settings domain SHALL still allow toggling in the
current panel; a refused profile write SHALL keep the local choice and show a
notice rather than an operation failure. Profile changes SHALL reach mounted
panels through the configuration mirror without a new settings page or restart.

Showing or hiding a view SHALL be independent of collapsing a section. A hidden
partition SHALL take no height; re-showing a section that was collapsed SHALL
keep it collapsed. A partition's scroll position and loaded data SHALL survive
until the panel unmounts. Hiding **Workspace** SHALL close pending
confirmations and the commit box it owns; hiding **Commit graph** SHALL close
its commit-details overlay. When only one content partition remains, it SHALL
take all available height and no split divider SHALL appear. With every
partition hidden, the toolbar SHALL remain and the remaining area SHALL be
blank. Section visibility, section collapse state, split ratio and the global
view and sort preferences SHALL NOT change when the selected repository changes.

When **Repositories** is shown, a collapsible Repositories partition SHALL sit
above the Workspace and Commit graph scroll panes, outside their split ratio.
It SHALL stay mounted beneath the commit-details and output cards, which SHALL
cover it together with the Workspace and Commit graph content.
Its header SHALL show the repository count, and its list SHALL be bounded in
height and scrollable. The selected repository SHALL have a visible marker and
selected semantics for assistive technology; rows SHALL be keyboard-focusable
and switch on Enter or Space. Repository rows SHALL show only the repository
name, without displaying a path; the row's tooltip may still carry the full
root. Repository rows SHALL reuse the panel's
shared compact-row metrics, leading icon slot and name typography
rather than introducing a separate row style. The list SHALL render as a tree:
a repository nested below another discovered repository SHALL follow its
nearest enclosing repository, indented one nesting step per repository level,
while top-level repositories keep the change-group file rows' indentation;
top-level and sibling repositories SHALL keep the discovery order. A repository that encloses
another discovered repository SHALL offer a disclosure control in the
preceding nesting step. Pointer, Enter or Space activation SHALL hide or show
that repository's subtree without selecting it or running a repository
operation, and the control SHALL expose its expanded state and a localized
collapse or expand label to assistive technology. Every repository SHALL start
expanded; the collapse state SHALL remain while the panel stays mounted,
including refreshes, hiding Repositories, collapsing the section and switching
repositories, and a nested repository SHALL keep its own state when an ancestor
collapses and expands. Collapsing a repository SHALL hide its descendants even
when one of them is selected; expanding SHALL restore their rows and
selected-repository icon. The disclosure control SHALL be unavailable while a write runs, like
row switching. Rows SHALL use Code OSS's repository glyph for an ordinary
repository, its archive glyph for a submodule and its worktree glyph for a
linked worktree. An unselected row SHALL use its kind's unselected glyph; the
selected ordinary repository SHALL show Code OSS's selected-repository icon, a
selected submodule or worktree SHALL keep its kind glyph, and every selected
row SHALL tint its glyph with the business-primary color. The glyph SHALL
remain hidden from assistive technology while the row's selected semantics
carry the state. The header SHALL keep the panels' outer
horizontal inset, the list and its notes SHALL align with the Workspace and
Commit graph content, and repository rows SHALL stack without extra gaps. The
section SHALL leave a small gap above its header and a hairline divider below
it that separates it from the Workspace area. Each repository row SHALL expose
the Source Control actions menu for that repository from a trailing overflow
control and from the context-menu gesture. The menu SHALL omit the Workspace-
only View & Sort group and the Show Output row, which stays in the toolbar's
Source Control menu, SHALL be unavailable while a write runs, and SHALL close
on Escape, an outside press, choosing an action, hiding Repositories or
changing repository. Opening a row's menu while another repository is selected
SHALL select that row's repository first and open the menu once its status is
available.

Immediately left of that trailing actions menu, each repository row SHALL offer
one adaptive action button. The button SHALL be hidden when the repository has
no configured remote, when HEAD is detached, or when the current branch has no
commits. It SHALL offer Sync when the checked-out branch tracks an upstream, and
Publish Branch when a remote exists and the branch has no upstream. Activating
it SHALL select that repository first when needed and run Sync or the existing
Publish Branch flow for that repository. The selected row SHALL follow the
repository's live upstream and remote state, so a successful Publish Branch
turns its action into Sync, while list-only rows use a lightweight Host read.
The action SHALL be unavailable while a write runs.

Repository discovery SHALL run on the Host asynchronously by reading only the
filesystem, never by running Git. It SHALL include the repository containing the
Session directory, whose root may be above it, plus work trees up to four levels
below the Session directory; a `.git` directory or file SHALL mark a work tree,
so linked worktrees and submodules are included. It SHALL NOT follow symbolic
links and SHALL prune hidden directories, `.git` directories and
`node_modules`, deduplicating by canonical root and sorting by relative path.
Discovery SHALL stop at 50 repositories and 5000 directories, retaining the
entries already found and reporting the list as incomplete. A `repositories`
request SHALL accept only the `current` or `descendants` scope; only the
descendants scope SHALL be requested when the Repositories view is shown. The
response SHALL carry the Session directory, canonical entries `{ repoId, name,
root, relativePath, containsSession, kind }`, each entry's kind being
`repository`, `submodule` or `worktree` as determined from its `.git` marker,
and whether the list was truncated; root and relative paths SHALL be for
display and copy only.

The default selection SHALL be the repository containing the Session directory,
otherwise the first repository by relative path. When the Session directory is
not a repository and N > 0 repositories are found, the Repositories header and a
"found N repositories" note SHALL replace the no-repository error and select the
default repository; only N = 0 SHALL show the existing New Repository, Clone and
Refresh empty state. Hiding **Repositories** SHALL remove the list, return the
selection to the containing repository (or the no-repository state) and stop
descendant discovery; when a write is running, that scope change SHALL wait for
the write to finish. Discovery SHALL run when the panel opens, when
**Repositories** is shown, on manual refresh and after the panel itself clones or
creates a repository. List members SHALL NOT be watched in the background. On a
refresh, an existing selection SHALL remain when it is still present; a missing
selection SHALL fall back to the default repository and report that once. A
failed discovery SHALL keep the existing list and selection and offer a retry,
never reporting it as zero repositories. An invalid identity answer SHALL
trigger rediscovery and SHALL NOT keep writing to the old repository.

Every repository-level RPC operation, including status, history, references,
commit details, branches, remotes, all change and reference operations, stash,
tags, diffs, commit-message generation and watching, SHALL require a Host-assigned
`repoId`; `status` SHALL only read the already resolved repository and SHALL NOT
carry a no-repository answer. Session-level operations (discovery, output, clone
and creation, plus the batch read of repository row sync actions) SHALL use a
Session-scoped caller; a repository-bound caller SHALL
add the identity automatically. Each Session SHALL keep a bounded directory of
`repoId` values allocated by the Host for the plugin lifetime and bound to the
Session and canonical repository root. Every resolution SHALL confirm the target
is still a repository and still lies in the allowed scope—the repository
containing the Session directory or a repository below it. Unknown, foreign or
stale identities SHALL answer with a dedicated repository-not-found failure
without falling back to a path lookup or revealing another directory. Root paths
supplied by the browser SHALL be ignored; relative file paths SHALL keep their
literal containment checks. A diff tab opened before **Repositories** was hidden
SHALL keep reading its original `repoId` while that repository remains allowed.
A Session-scoped `repository-sync-states` request SHALL carry only Host-assigned
`repoId` values; the Host SHALL resolve each with the same scope checks and
answer each resolvable repository's adaptive action (`sync`, `publish` or
`none`), omitting stale identities and refusing invalid lists.

Switching repository or changing the discovery scope SHALL close menus,
confirmations, floating forms, commit details, expanded commits and old failure
notices, and SHALL reload status, commit-graph pages and references. Commit
message drafts SHALL be kept per `repoId` in the panel lifetime and restored on
returning to a repository; other temporary state SHALL NOT cross repositories.
A running write SHALL forbid switching repositories. Asynchronous reads and
commit-message generations SHALL include the repository identity in their guards
so late status, history, reference, diff or model answers cannot fill another
repository. An open diff tab SHALL stay bound to the `repoId` it was opened with
across selection and view changes; when its repository is unavailable it SHALL
show an explicit failure with retry. Manual refresh SHALL update both the
repository list and the selected repository's data.

#### Scenario: Default panel keeps the single-repository view

- **WHEN** the panel opens with default views
- **THEN** Repositories is hidden, Workspace and Commit graph are shown, and the
  toolbar menu's three view toggles are unchecked, checked, checked in order

#### Scenario: Toggling views without closing the menu

- **WHEN** the user opens the toolbar menu and toggles Repositories, Workspace
  and Commit graph in turn
- **THEN** the menu stays open, each checked state updates immediately, and the
  sections appear, disappear or keep their collapse state without changing the
  order Repositories → Workspace → Commit graph

#### Scenario: Single partition and all hidden

- **WHEN** the user hides one of Workspace or Commit graph
- **THEN** the remaining partition fills the height and no split divider is
  shown; when all three views are hidden, the toolbar stays and the rest of the
  panel is blank

#### Scenario: Repository list and count hint

- **GIVEN** a Session directory that is not a repository and two repositories
  below it
- **WHEN** the user shows Repositories
- **THEN** the header shows two, a "found 2 repositories" note replaces the
  no-repository error, both rows show their names without paths, and the first sorted
  repository is selected

#### Scenario: Nested repositories

- **GIVEN** a repository containing the Session directory and a work tree below
  that repository
- **WHEN** the user shows Repositories
- **THEN** the work tree appears under its nearest enclosing repository at the
  next indentation level with no guide lines, the Code OSS glyph for its kind,
  only its name without a path, and a disclosure control on
  each repository that encloses another

#### Scenario: Selected repository icon

- **GIVEN** two discovered ordinary repositories
- **WHEN** the user views the Repositories list with the first repository
  selected
- **THEN** the first row shows Code OSS's selected-repository icon in the
  business-primary color with selected semantics, the second row shows the
  unselected Code OSS repository icon, and no row draws an indentation guide

#### Scenario: Submodule and worktree icons

- **GIVEN** a Session directory with a submodule and a linked worktree
  discovered below an ordinary repository
- **WHEN** the user shows Repositories and then selects the submodule
- **THEN** the ordinary repository row uses Code OSS's repository glyph, the
  submodule uses its archive glyph, the linked worktree uses its worktree glyph,
  and selecting the submodule tints its archive glyph without replacing it with
  the selected-repository glyph

#### Scenario: Collapsing and expanding repository subtrees

- **GIVEN** a root repository with a child that has its own child, and the
  middle child is selected
- **WHEN** the user collapses the child and then the root, and expands them
  again
- **THEN** collapsing the child hides only its own child, collapsing the root
  hides both nested rows, expanding the root restores the child still
  collapsed, expanding the child restores its child, and the selected
  repository, discovery order and loaded repository data stay unchanged

#### Scenario: Discovery limits

- **GIVEN** more than 50 repositories or more than 5000 directories below the
  Session directory
- **WHEN** the Host discovers descendants
- **THEN** it returns the entries found before the limit and marks the list
  truncated

#### Scenario: Switching repository

- **GIVEN** two discovered repositories and an open menu, expanded commit and
  draft text in the first repository
- **WHEN** the user selects the second repository
- **THEN** the menu and transient surfaces close, status, history and references
  reload for the second identity, its operations carry its `repoId`, and its
  draft is separate; switching back restores the first draft

#### Scenario: Busy repository

- **WHEN** a write is running and the user tries to select another repository
- **THEN** the repository rows are unavailable and the selection does not change;
  hiding Repositories waits to change the discovery scope until the write ends

#### Scenario: Repository row actions

- **GIVEN** two discovered repositories with the first selected
- **WHEN** the user opens the second repository row's actions menu
- **THEN** the panel switches to the second repository, the menu lists the
  Source Control actions without View & Sort or Show Output, and choosing Fetch
  sends it with the second repository's identity and closes the menu

#### Scenario: Adaptive repository row actions

- **GIVEN** two discovered repositories, the first tracking an upstream and the
  second with a configured remote and a born branch without an upstream
- **WHEN** the user shows the Repositories partition
- **THEN** both rows omit their paths and show an adaptive action immediately
  left of the menu: Sync on the first and Publish Branch on the second

#### Scenario: Row action for another repository

- **GIVEN** the first repository is selected and the second is not
- **WHEN** the user activates the second row's adaptive action
- **THEN** the panel selects the second repository and runs Sync or Publish
  Branch for its `repoId`, and the row follows the live result afterward

#### Scenario: Repository without a usable remote action

- **GIVEN** a repository with no configured remote, a detached HEAD or an unborn
  branch
- **WHEN** the user shows the Repositories partition
- **THEN** its row shows no adaptive action button, while the actions menu stays
  available

#### Scenario: Stale identity and foreign identity

- **WHEN** a request names an unknown identity, an identity of another Session
  or a repository that was removed since discovery
- **THEN** the Host answers repository-not-found and no path fallback or write
  to the old directory occurs

#### Scenario: Late answers and diff binding

- **WHEN** a status, history or AI generation answer for a previous repository
  arrives after switching, or a diff tab opened earlier is revisited
- **THEN** the late answer is dropped, and the diff tab still addresses the
  repository it opened from, showing a retryable failure if that repository is
  unavailable

#### Scenario: View configuration and refused writes

- **WHEN** the user toggles a view with a ready profile, a profile that refuses
  the write, or no settings domain
- **THEN** the profile stores the choice when possible; on refusal the current
  panel keeps the choice and shows a notice instead of an operation failure;
  without a settings domain the choice still works for the mounted panel
