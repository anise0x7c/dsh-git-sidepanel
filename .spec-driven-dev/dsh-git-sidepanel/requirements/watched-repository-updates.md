### Requirement: Watched repository updates

The Host SHALL watch the working tree and the Git metadata of the repository a
panel currently has selected, addressed by that repository's `repoId`, covering
tracked and untracked files, the index, `HEAD`, and local, remote-tracking and
tag references including packed ones. It SHALL coalesce a burst of related
changes into one update. It SHALL start watching when the first panel subscribes
to that repository, replace the panel's subscription when the panel switches
repositories, and stop watching when the last panel using that repository
closes, the Session moves away, the subscription lapses or the plugin unloads.
Repositories that are only listed in the Repositories partition SHALL NOT be
watched in the background. When watching cannot start, the panel SHALL keep
using its periodic status check for the selected repository.

#### Scenario: External file edit

- **WHEN** a file is edited in a terminal while the panel is visible
- **THEN** the changed row appears without any user action within two seconds

#### Scenario: External staging

- **WHEN** a file is staged in a terminal
- **THEN** it moves from the unstaged group to the staged group without any
  user action

#### Scenario: External branch switch

- **WHEN** a terminal switches the repository to another local branch
- **THEN** the branch header and its ahead/behind counts show the new branch,
  and the graph's checked-out and upstream references follow it

#### Scenario: Burst of changes

- **WHEN** a checkout rewrites many working-tree files at once
- **THEN** the panel performs one refresh after the burst settles and shows no
  error for the intermediate states

#### Scenario: Switching repository replaces the subscription

- **WHEN** a panel switches its selected repository
- **THEN** it stops refreshing from the old repository's counters and watches
  the newly selected identity instead

#### Scenario: Last panel closes

- **WHEN** the last panel showing a repository closes
- **THEN** the Host stops watching that repository and performs no further
  watch-driven reads for it
