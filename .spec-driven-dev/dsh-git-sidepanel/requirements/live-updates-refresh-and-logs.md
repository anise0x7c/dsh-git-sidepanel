### Requirement: Live updates, refresh and logs

The panel SHALL load when opened, refresh after every completed operation and
refresh on demand. While visible, it SHALL reflect changes made outside DSH,
coalescing bursts and keeping a periodic check only as a fallback when live
watching is unavailable without showing a watcher failure as a Git error.
Watching SHALL cover the selected repository's working tree and Git metadata,
including tracked and untracked files, the index, HEAD and references; for a
linked worktree it SHALL also cover the metadata and references shared through
its common Git directory. Working-tree watching SHALL choose skipped
directories from the repository's Git ignore rules when it is set up and when
a directory first appears: it SHALL skip `.git`, common generated or dependency
directory names, and directories whose untracked contents Git ignores when they
contain no tracked files, while other directories containing tracked files
remain watched even when an ignore pattern matches them. It SHALL bound how
many directories it watches; when a repository exceeds that bound, live
watching SHALL become unavailable and the periodic check SHALL continue without
presenting the fallback as a Git failure. A directory created under a watched
directory for the first time SHALL be watched when the current skip rules and
the budget allow, while skipped directories stay unwatched. Only repositories a panel uses are watched,
list-only repositories are not, and watching stops when the last panel using a
repository closes or unloads. Subscriptions SHALL be keyed by Session label and
panel identity, so releasing one SHALL not affect another Session label's
subscription or a newer subscription, and a stale, unknown or foreign release
SHALL do nothing.
Once live watching is unavailable for a repository, the periodic check SHALL
continue without repeating watcher setup, repository discovery or the same
fallback warning on every check, and only a later subscription may attempt
live watching again.
Switching repositories SHALL replace the subscription without a stale release
removing the new one, and a cancelled, superseded or disposed watch setup SHALL
never reopen watchers. Polling the watch counters SHALL keep at most one read
(including its resulting refresh) in flight, so a stalled Host does not stack
requests; hiding the tab, switching repositories or closing the panel SHALL stop
and cancel the pending poll without reporting the cancellation as a Git failure.
A repository identity change after a plugin instance reload for the
still-existing selected repository, once the panel has rediscovered and
retried with the current identity, SHALL NOT appear as a Git failure or a
repository switch: live polling and subscription refreshes SHALL use the
current identity, and closing the panel SHALL release the current subscription
target.

The Host watch subscription and live polling SHALL cover the active repository
only. Non-active repositories selected in the Workspace SHALL read their own
status independently and, while the tab is visible and no write or confirmation
is running or queued, SHALL be polled at the same fallback interval without
starting another status read while one is already in flight for that
repository. Hiding the tab or unmounting SHALL stop these workspace polls and
their in-flight reads; deselecting a repository SHALL cancel its outstanding
Workspace status read without cancelling other selected repositories or the
active repository's watch. A non-active repository's identity recovery SHALL
retry its own status read with the current identity and keep the active watch
subscription unchanged.
A watcher failure SHALL reach only the Sessions currently
subscribed to that repository and SHALL not be exposed when no Session is
subscribed.

A refresh SHALL update only the smallest part needed: working-tree or index
changes refresh the summary and change list without resetting loaded graph
paging, scroll or selection; HEAD or reference changes also recolor and
rebadge loaded rows, and reload the newest graph page only when the
checked-out commit is not already loaded. Manual refresh SHALL rediscover
repositories and reload the active repository's data and every non-active
selected repository's own status. Overlapping refresh requests SHALL coalesce
without concurrent status reads per repository, a refresh requested during an
in-flight read SHALL still complete afterward, an operation SHALL wait for its
target repository's fresh status before becoming idle, and unmounting SHALL
prevent queued reads from starting. Completing a write for a non-active
repository SHALL refresh only that repository's Workspace status and SHALL NOT
reload the active repository's graph, references or status; completing a write
for the active repository SHALL keep refreshing the active status and, when the
write changes history, the graph.

**Show Output** SHALL open one card with **Git**, **AI Commit** and **Plugin**
tabs, opening on the last viewed tab and defaulting to Git. The Git tab SHALL
show timestamped, leveled, scoped rows for Git commands with duration and
failure code, plus repository-discovery notes; it SHALL omit command stdout,
diffs, prompts, generated messages and other Sessions' rows. The AI Commit tab
SHALL show generation request, route, prompt shape, timing and failure-code
rows without diff text, prompts or generated messages. The Plugin tab SHALL
show plugin-plumbing failures and warnings, starting with one Session-scoped
lifecycle row per plugin instance. Every entry SHALL carry one Session
label: an event with no Session SHALL be discarded rather than stored, and a
read or clear naming one Session SHALL select only entries carrying that label.
This label scoping is a namespace, not caller authentication: a trusted local
caller that names another Session label reaches that Session's entries. Logs SHALL omit
absolute repository paths, with a known repository path in failure text
redacted; failure text SHALL also be bounded and redact URL userinfo,
credential-like query parameters and other absolute paths. Each channel SHALL
be bounded per Session and clear independently.
Each log row SHALL put its timestamp, level and scope on one line and its
message on the next line across the full content width, so narrow cards wrap
long messages less.

The output card SHALL poll only the visible channel while open and visible,
scroll to the newest entry, offer Refresh and Clear for the visible tab, and
show loading, empty, failure and dropped-entry states. Back, Escape after any
open menu or prompt, and opening commit details SHALL close the card; opening
the output card SHALL close commit details. The card SHALL remain reachable
even when no repository is resolved.

Why: repository state changes while the user works elsewhere, and when
something fails the user needs a bounded, Session-keyed record of what the
plugin ran without exposing repository contents.

Boundary: live updates update existing views without losing history position;
log channels record diagnostics, not command output or model conversation.
Session and panel labels keep subscriptions and log entries from being
misrouted or accidentally cleared across panels; they are not caller
authentication behind the route fence.
Retention limits and watch internals belong to implementation, not this
requirement.

#### Scenario: External edit and branch switch

- **WHEN** a file is edited or a branch is switched in a terminal while the
  panel is visible
- **THEN** the changes appear without a manual refresh, bursts coalesce into
  one update and the loaded graph keeps its position unless a new commit must
  be shown

#### Scenario: Inspect output

- **WHEN** the user opens Show Output and switches tabs or clears a channel
- **THEN** the card stays open, the active channel refreshes and clears
  independently, and the other channel keeps its rows

#### Scenario: No Session, no output row

- **WHEN** an event is recorded without a Session, or a watcher fails for a
  repository no Session is subscribed to
- **THEN** the event is dropped so a read naming any Session label returns no
  row for it, and any recorded failure text contains no absolute repository path

#### Scenario: Watch setup is cancelled

- **WHEN** the panel closes or switches repository while watcher setup is
  still resolving
- **THEN** the obsolete setup does not open watchers or replace the newer
  subscription

#### Scenario: Competing panels, Sessions and releases

- **WHEN** two panels or Sessions watch repositories and one closes, switches
  repositories, or sends a late release for a repository it already left
- **THEN** the other panel's subscription and the newer subscription stay
  active, and only the last panel using a repository stops its watchers

#### Scenario: Stalled watch poll

- **WHEN** a watch poll is still waiting for its answer and another poll tick
  arrives
  - **THEN** the tick is skipped instead of starting another watch request, and
    polling resumes once the stalled answer lands or the panel leaves the view

#### Scenario: Poll and refresh selected non-active repositories

- **GIVEN** two repositories are selected in the Workspace and the second is
  not active while the tab is visible
- **WHEN** the fallback interval elapses or the user refreshes the panel
- **THEN** the second repository's status is read using its own repository
  identity, at most one read is in flight for it, the active repository's watch
  subscription and graph stay unchanged, and hiding the tab or deselecting the
  second repository stops or cancels its read

#### Scenario: Non-active write refresh stays scoped

- **GIVEN** two repositories are selected and the second is not active
- **WHEN** a stage or commit of the second repository succeeds
- **THEN** only the second repository's Workspace status refreshes, while the
  active repository's status, references and graph are not reloaded
