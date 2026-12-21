### Requirement: Remote synchronization

The panel SHALL offer Fetch, Pull, Pull (Rebase), Push and Sync for the
current branch. The graph header SHALL present Fetch, Pull and Push as icon
controls and its overflow menu SHALL offer Sync, Publish Branch when the branch
has no upstream, and Refresh history; Fetch SHALL be labeled as covering every
configured remote and visibly distinguishable from Pull. Fetch SHALL work with
a detached or unborn HEAD; Pull, Pull (Rebase), Push and Sync SHALL require an
upstream, while Fetch and Pull from... remain available without one. Fetch
updates every remote and prunes stale remote-tracking branches; Pull merges
the upstream, Pull (Rebase) rebases onto it, Push sends local commits, and
Sync merges the upstream and pushes only if the pull succeeds. The Source
Control **Pull, Push** submenu SHALL add Pull from..., Push to..., plain Fetch,
Fetch (Prune) and Fetch from All Remotes, with each variant running only that
command; Push to... sets the chosen remote branch as upstream.

Every Sync action SHALL share one double-arrow sync icon, while Refresh
controls SHALL use a single-arrow refresh icon.

**Publish Branch** SHALL be offered when a branch has commits and no upstream.
It SHALL push to a configured remote, set the upstream, prefer `origin` when
present, otherwise the first remote, ask which remote to use when several
exist, and report when none is configured without changing the repository.
Detached and unborn branches SHALL not offer publishing.

The panel SHALL list configured remotes and offer Add Remote and Remove
Remote. Add requires a valid non-empty name and URL, rejects empty, malformed,
duplicate or option-like input without changing the repository, and succeeds
only after configuring the remote. Remove asks for confirmation, removes only
the chosen remote, and reports a failure without pretending it was removed.
Cancelling either form SHALL run no Git.

The remote list SHALL show display-redacted URLs: userinfo and sensitive query
parameters are removed and local absolute paths are hidden. Redaction SHALL NOT
change stored remote configuration or the URLs Git uses for fetch, pull, push
and publish; the panel never writes a displayed redacted URL back over the
stored remote.

The branch column of the toolbar picker panel SHALL list local branches and
remote-tracking branches separately, showing remote-tracking branches as
`remote/branch` under their own heading and excluding symbolic remote `HEAD`
pointers, with the current local branch marked and unavailable and loading,
failure and empty states for the branch list. Choosing a remote branch SHALL
apply at once while the panel stays open, checking out a same-named local
branch, creating it with that remote branch as upstream when missing and
leaving an existing local branch's upstream unchanged; failure keeps the
current branch and reports Git's message, and the branch column refreshes in
place.

Only one remote operation SHALL run at a time. Success SHALL show a localized
success notice and refresh summary and graph; failure SHALL use the warning
presentation, never success, keep an open form's values, and still refresh
the summary so partial or conflicting state is visible. Remote commands run
non-interactively with bounded time (see Host trust and execution boundaries),
and a timeout is reported rather than left pending.

Why: synchronization should be predictable and reversible in the UI; a failed
pull or publish must leave the user able to see the actual repository state.

Boundary: upstream-dependent commands are unavailable rather than silently
choosing a remote, and a failed step stops the remaining steps of a combined
action.

#### Scenario: Sync and variants

- **WHEN** the user chooses Sync on a branch with an upstream
- **THEN** the panel pulls by merging and pushes only after the pull succeeds,
  refreshing summary and graph

#### Scenario: Publish a new branch

- **GIVEN** the branch has commits and no upstream
- **WHEN** the user publishes it and several remotes exist
- **THEN** the panel asks which remote to use before pushing, and success
  sets and shows the tracking branch

#### Scenario: Failure reports the real state

- **WHEN** a pull stops with a conflict or a remote command times out
- **THEN** a warning notice names the failure, no success appears, and the
  refreshed change list shows conflicted files or leaves the repository
  unchanged

#### Scenario: Redacted remote list

- **GIVEN** a configured remote URL contains userinfo, a sensitive query
  parameter or a local absolute path
- **WHEN** the panel reads the remote list and then fetch or push runs
- **THEN** the browser sees a redacted URL, the stored configuration keeps the
  original URL and the Git operation still uses it
