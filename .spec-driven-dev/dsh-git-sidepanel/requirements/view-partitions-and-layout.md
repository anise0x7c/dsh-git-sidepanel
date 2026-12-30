### Requirement: View partitions and panel layout

The panel SHALL present its content in the fixed order **Repositories →
Workspace → Commit graph**, and the branch toolbar's **More actions...** menu
SHALL start with checked toggles for those three views in that order, followed
by **Show Output**. Repositories SHALL start hidden and Workspace and Commit
graph shown. Toggling a view SHALL keep the menu open, expose its checked state
and take effect immediately; choices SHALL persist in the active profile,
survive profile reloads, and still work for the mounted panel when the profile
refuses the write or has no settings domain. A refused write SHALL show a
notice without presenting the toggle as a Git failure.

Hiding a partition and collapsing it SHALL be independent. A hidden partition
SHALL take no height while keeping its loaded data, scroll position and
collapse state; re-showing a collapsed section SHALL keep it collapsed.
Hiding Workspace SHALL close prompts and the commit box it owns, and hiding
Commit graph SHALL close its commit-details overlay. When one content
partition remains it SHALL fill the available height without a divider; when
all views are hidden the toolbar remains and the rest of the panel is blank.
The Repositories partition sits above the two content panes and outside their
split, with no divider between it and the content panes below.

Workspace and Commit graph SHALL stack in two independently scrolling panes
with a draggable and keyboard-adjustable divider and usable minimum pane
heights. Collapsing the Workspace section or the Commit graph section SHALL
fold that pane to its header while freeing its space for the other pane;
collapsing the change groups or a repository block inside Workspace SHALL
only fold their rows and SHALL leave both panes' sizes, the commit boxes and
the other repository blocks in place. The divider stays visible but inert
while a pane is folded, and the previous split and scroll positions return
when it expands.
Hovering, dragging or keyboard-focusing the divider SHALL highlight it without
moving either pane, and the full highlight SHALL remain visible above the
pinned section headers' masking strip. Opening commit details SHALL overlay the
split without resizing or unmounting either pane. Section headers SHALL stay pinned while
their section scrolls. In a multi-repository Workspace the repository name
header SHALL stay pinned directly beneath the Workspace header while its block
scrolls, and an open change group's header SHALL stay pinned beneath that
repository header; in a single-repository Workspace the change-group header
SHALL stay pinned directly beneath the Workspace header. Pinned headers SHALL
paint opaquely over rows, keep their controls usable, and layer in that same
order, so a change-group header or its open menu never covers the repository or
Workspace header above it, and a repository header never covers the Workspace
header. Hovering a row or section header SHALL highlight the whole surface,
and controls inside it SHALL add a nested highlight; disabled controls and
non-interactive status rows stay flat.

Any scrollable panel surface SHALL keep its content width when a vertical
scrollbar appears or disappears, including the Workspace and Commit graph
panes, repository and branch lists, the commit message input, cards, prompts,
menus and the diff tab.

The commit message input SHALL grow with its wrapped content up to a bounded
height and then scroll, follow width changes, and offer no manual resize
handle. While loading, refreshing, paging or running Git, the toolbar SHALL
show an indeterminate progress indicator without changing its layout height or
taking pointer input; brief work SHALL be held long enough not to flash and
recent work SHALL bridge continuously. Reduced-motion preferences SHALL be
honored by motion and progress indicators.

The Workspace pane SHALL stack one repository block per selected repository in
repository-list order without a separator line between blocks, without hiding
the single-repository block's branch summary or commit box. Each block's commit
message input grows and scrolls independently, and each repository's
change-group sections keep their own collapse state while a multi-repository
header can fold its whole block and the pane itself folds to its header when
the Workspace section collapses; the pinned group-header rule applies to the
scrolling Workspace content. A repository block whose write is locked by
another repository's running write SHALL stay in place with its draft visible
and its controls unavailable.

Why: the sidebar is narrow and users compare changes with history side by
side; layouts must preserve context instead of rebuilding it on every action.

Boundary: the split is a user preference held for the mounted panel, while
view visibility and change-list preferences survive in the active profile.
Exact sizes, radii, timings and motion curves are style implementation, not
behavior commitments.

#### Scenario: Hide, show and collapse independently

- **GIVEN** Workspace is collapsed and the graph has loaded rows
- **WHEN** the user hides and then shows each view
- **THEN** Workspace is still collapsed, the graph still has its rows and
  scroll position, and while hidden each view took no height

#### Scenario: Commit details keep the split

- **WHEN** the user opens a commit's details and then returns
- **THEN** the card covers the split without moving either pane, and returning
  restores the same ratio and scroll positions

#### Scenario: Pinned headers and folded panes

- **WHEN** the user scrolls a long change group and collapses or expands the
  Workspace section
  - **THEN** the headers pin and mask rows as they scroll, and a collapsed pane
    folds to its header while the divider becomes inert until expansion

#### Scenario: Collapsing change groups keeps the split

- **GIVEN** Workspace and Commit graph are open with commit boxes and workspace
  rows visible
- **WHEN** the user collapses every change group in Workspace
- **THEN** only those groups' rows fold away, the Workspace pane keeps its
  share of the split and its commit boxes, and Commit graph neither expands
  into nor covers the Workspace content

#### Scenario: Pinned headers follow the repository hierarchy

- **GIVEN** two repositories are selected and both have staged and unstaged
  groups open
- **WHEN** the user scrolls the Workspace past a repository name and a change
  group's rows
- **THEN** the Workspace header stays at the top, that repository's name header
  stays pinned directly beneath it, and the open change group's header stays
  pinned beneath the repository header, with rows masked by the pinned headers
  and no lower header or its open menu covering a header above it

#### Scenario: Stacked repository blocks keep independent boxes

- **GIVEN** two repositories with different commit-message drafts are selected
- **WHEN** the user grows one draft with several lines, collapses one
  repository's staged section or folds one repository's header
- **THEN** only that repository's commit box height or section state changes,
  while the other block and the Workspace pane's own fold state stay as they
  were
