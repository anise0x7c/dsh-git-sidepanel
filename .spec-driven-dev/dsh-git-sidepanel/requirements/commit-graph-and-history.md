### Requirement: Commit graph and history actions

The Commit graph SHALL list the newest commits reachable from local branches,
tags and remote-tracking branches in topological order, showing each commit
after its children. It SHALL draw lanes following Code OSS's Source Control
Graph: branch and merge lines connect commits to their parents, lines join a
node from either side, a commit without parents ends only its own lines, and a
line heading for a commit that is not loaded yet continues to the edge and
connects when that commit arrives. A commit SHALL be a filled node, a merge a
ring, and the checked-out commit a hollow ring; node gaps close on hover.
Colors SHALL rotate through a readable hue-family palette and give the
checked-out branch, its upstream and its base branch distinct colors, with
light/dark variants where the host theme switches. Each row SHALL show the
commit subject and dimmed author, then reference badges ordered checked-out
branch, upstream, base branch, local branches, remote branches and tags, with
the first badge named and the remaining references grouped by color and kind;
the row tooltip SHALL list every reference and the commit metadata. Both
SHA-1 and SHA-256 repositories SHALL work.

Paging SHALL show the newest page first and append earlier commits on demand
without replacing, reordering or scrolling away from the loaded rows; lines
connect across pages, no further page is offered at the end, a failed page
keeps loaded rows and offers retry, and refresh starts over. The graph header
SHALL be collapsible, offer a **More actions...** menu containing the remote
actions and **Refresh history**, show no commit count and open no context menu.
History loading SHALL be bounded to a maximum total number of commits across
pages: when that bound is reached the panel SHALL offer no further page, SHALL
state that older history is not loaded, and a later or repeated page request
SHALL add nothing and report no further page; refresh SHALL start over within
the bound and duplicate rows from overlapping pages SHALL not appear.

Activating a commit row SHALL expand or collapse its changed files inline
below the row with file icons, names, directories, status letters pinned to
each row's trailing edge, loading, empty, failure/retry and capped-list states;
several commits may stay expanded, activating a file opens that commit's diff,
and toggling changes neither the repository nor the change list nor the graph.
Expanded rows SHALL continue lanes through the inserted rows without moving
other nodes, curves or colors.

A commit row's context menu SHALL offer, in order, View Details, checkout of a
local branch head, detached checkout, branch creation, deletion of a
non-current local branch head, tag creation, full-hash copy and message copy;
submenus list only local branch heads in name order, and View Details stays
available while another operation runs. Checkout SHALL refresh summary and
graph on success and keep the current branch on failure. Creating a branch or
tag SHALL ask for a name first, use no Git on cancel or whitespace, create and
check out a branch, create a lightweight or annotated tag, and keep invalid
or duplicate input in the open dialog. Deletion SHALL require confirmation,
never force an unmerged branch, and refresh or report Git's failure.

Why: history is where users understand branch topology and act on past
commits; it must stay legible while new pages and expanded change lists load.

Boundary: graph geometry, palette values and curve algorithms are visual
implementation details kept in code and architecture documentation, not
fixed constants in this requirement. The requirement is the observable
topology, continuity, legibility, paging and action safety.

#### Scenario: Topology and paging

- **WHEN** the user scrolls to the end of the graph or activates load earlier
- **THEN** earlier commits append below the loaded rows without moving them,
  their lines connect, and the end of history offers no further page

#### Scenario: History bound reached

- **WHEN** the loaded history reaches the maximum number of commits the panel
  will load across pages
- **THEN** no further page is offered or loaded, the panel explains that older
  history is not loaded, and a refresh starts over from the newest commit

#### Scenario: Act on a past commit

- **WHEN** the user creates a branch at an older commit or checks out a local
  branch head from the commit menu
- **THEN** only that Git action runs, the dialog or confirmation preserves
  input on failure, and success refreshes the summary and graph

#### Scenario: Expand changes inline

- **WHEN** the user activates a commit row
- **THEN** its files appear below it with their icons, directories and status
  letters, and activating a file opens that commit's diff without moving or
  replacing the rest of the graph
