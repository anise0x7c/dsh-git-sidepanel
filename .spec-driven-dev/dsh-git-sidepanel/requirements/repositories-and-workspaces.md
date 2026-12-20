### Requirement: Repositories and workspace switching

The panel SHALL summarize the selected repository with its current branch,
whether HEAD is detached or has no commits yet, its upstream, and its ahead and
behind counts. The toolbar branch selector SHALL show nonzero ahead and behind
counts as up-arrow and down-arrow indicators paired with the counts. The
toolbar SHALL show the selected repository beside its branch selector and let
the user switch to any discovered repository from that control, even while the
Repositories partition is hidden; choosing a repository there SHALL behave
like choosing its row in the partition. When no repository is discovered for
the Session, the panel SHALL explain that and offer **New Repository...**,
**Clone...** and **Refresh** instead of change actions.

The Repositories partition SHALL list the repository containing the Session
directory and repositories below it as a tree indented under their nearest
enclosing repository. Rows SHALL show the repository name and kind, mark and
focus the selected repository, and switch on pointer, Enter or Space;
repositories that enclose others SHALL offer a disclosure that hides or shows
their subtree without selecting it. Top-level repository rows SHALL sit one
nesting step inside the section header's title inset, like the Workspace's
nested groups, so section content never sits to the left of the header; each
nested level adds the shared nesting step. A repository's disclosure control
SHALL offer a square hit area that keeps its twisty in the preceding nesting
  column. A Session directory that is not itself a
  repository SHALL show the found count in the Repositories partition and
  select the default repository when descendants exist; only zero repositories
  show the empty state. Discovery SHALL include the containing repository and
  descendants regardless of whether the Repositories partition is shown, so a
  Session directory outside a repository directly shows the first discovered
  repository. Discovery SHALL read only the filesystem, never run Git, stay bounded, not follow
  symbolic links, skip hidden directories, `.git` and `node_modules`, and report
  a truncated list rather than scanning without limit. It SHALL run when the
  panel opens, on manual refresh and after the panel creates or clones a
  repository; list-only repositories are not watched.

Every repository row SHALL open the Source Control actions for that
repository, and an adaptive row action SHALL be present only when a branch has
a usable remote: it runs Sync when the branch tracks an upstream and Publish
Branch otherwise. A row's Sync action SHALL show the same up-arrow and
down-arrow indicators with that repository's ahead and behind counts, omitting
zero counts; list-only rows use the Host's counts while the selected row
follows its live status. Activating a row action on another repository SHALL
select that repository first. Rows, disclosures and row actions SHALL be
unavailable while a write runs.

Switching the selected repository SHALL close transient surfaces, reload the
selected repository's data, keep commit-message drafts per repository and
prevent a late answer from the previous repository from changing the new one.
A running write SHALL prevent switching. Hiding or showing the Repositories
partition SHALL keep the selected repository, loaded list and collapse state
without rediscovering or blocking on a running write. An open diff tab SHALL
stay bound to the repository it opened from.

**New Repository...** SHALL ask only for the initial branch and object hash
algorithm (SHA-1 by default, SHA-256 offered), write only Git metadata without
starter files or a commit, select the new repository, and leave existing
workspace files untouched and untracked. It SHALL refuse an existing
repository, invalid branch or unknown hash, and keep the form with its values
on failure. **Clone...** SHALL ask for a URL and a folder inside the Session
directory, reject an empty URL, an absolute or escaping destination and an
existing target before running Git, report the destination and new repository,
refresh the list without switching the panel, and keep the form on failure.
Cancelling either form SHALL run no Git.

Why: one Session may contain several work trees, and the selected repository
must remain the single source of truth for every read and write without
mixing their state or dropping the user's work.

Boundary: repository identity is assigned by the Host for the Session; the
panel treats paths as display data and never lets a browser-supplied path
choose a repository. Stale, foreign or removed repositories are refused
without falling back to a path lookup.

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
- **WHEN** the user picks the second repository from the toolbar repository
  picker
- **THEN** the panel switches its status, branch and graph to that repository
  while the partition stays hidden

#### Scenario: Create a repository in place

- **WHEN** the user confirms New Repository... with a branch and hash in a
  folder that is not a repository
- **THEN** only Git metadata is created, existing files stay untouched and
  untracked, the new repository is selected, and the branch is reported

#### Scenario: Sync divergence indicators

- **GIVEN** a branch tracks an upstream with commits ahead and behind
- **WHEN** the toolbar branch selector and the repository rows are shown
- **THEN** the toolbar branch selector shows the ahead and behind counts with
  up and down arrows, and the tracked row's Sync action shows the same arrows
  and counts
