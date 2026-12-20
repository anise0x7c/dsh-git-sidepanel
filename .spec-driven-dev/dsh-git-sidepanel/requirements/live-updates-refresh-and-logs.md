### Requirement: Live updates, refresh and logs

The panel SHALL load when opened, refresh after every completed operation and
refresh on demand. While visible, it SHALL reflect changes made outside DSH,
coalescing bursts and keeping a periodic check only as a fallback when live
watching is unavailable without showing a watcher failure as a Git error.
Watching SHALL cover the selected repository's working tree and Git metadata,
including tracked and untracked files, the index, HEAD and references; only
repositories a panel uses are watched, list-only repositories are not, and
watching stops when the last panel using a repository closes or unloads.
Switching repositories SHALL replace the subscription, and a cancelled,
superseded or disposed watch setup SHALL never reopen watchers. A watcher
failure SHALL reach only the Sessions currently subscribed to that repository
and SHALL not be exposed when no Session is subscribed.

A refresh SHALL update only the smallest part needed: working-tree or index
changes refresh the summary and change list without resetting loaded graph
paging, scroll or selection; HEAD or reference changes also recolor and
rebadge loaded rows, and reload the newest graph page only when the
checked-out commit is not already loaded. Manual refresh SHALL rediscover
repositories and reload the selected repository's data. Overlapping refresh
requests SHALL coalesce without concurrent status reads, a refresh requested
during an in-flight read SHALL still complete afterward, an operation SHALL
wait for its fresh status before becoming idle, and unmounting SHALL prevent
queued reads from starting.

**Show Output** SHALL open one card with **Git**, **AI Commit** and **Plugin**
tabs, opening on the last viewed tab and defaulting to Git. The Git tab SHALL
show timestamped, leveled, scoped rows for Git commands with duration and
failure code, plus repository-discovery notes; it SHALL omit command stdout,
diffs, prompts, generated messages and other Sessions' rows. The AI Commit tab
SHALL show generation request, route, prompt shape, timing and failure-code
rows without diff text, prompts or generated messages. The Plugin tab SHALL
show plugin-plumbing failures and warnings. Every entry SHALL belong to one
Session: an event with no Session SHALL be discarded rather than stored, and no
Session SHALL read or clear another Session's entries. Logs SHALL omit
absolute repository paths, with a known repository path in failure text
redacted. Each channel SHALL be bounded per Session and clear independently.

The output card SHALL poll only the visible channel while open and visible,
scroll to the newest entry, offer Refresh and Clear for the visible tab, and
show loading, empty, failure and dropped-entry states. Back, Escape after any
open menu or prompt, and opening commit details SHALL close the card; opening
the output card SHALL close commit details. The card SHALL remain reachable
even when no repository is resolved.

Why: repository state changes while the user works elsewhere, and when
something fails the user needs a bounded, private record of what the plugin
ran without exposing repository contents.

Boundary: live updates update existing views without losing history position;
log channels record diagnostics, not command output or model conversation.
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
- **THEN** no Session can read or clear a row for that event, and any recorded
  failure text contains no absolute repository path

#### Scenario: Watch setup is cancelled

- **WHEN** the panel closes or switches repository while watcher setup is
  still resolving
- **THEN** the obsolete setup does not open watchers or replace the newer
  subscription
