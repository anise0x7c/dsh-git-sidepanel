### Requirement: Pull, push and fetch variants

The Source Control menu's **Pull, Push** submenu SHALL list **Sync**,
**Pull**, **Pull (Rebase)**, **Pull from...**, **Push**, **Push to...**,
**Fetch**, **Fetch (Prune)** and **Fetch from All Remotes**. Sync SHALL pull by
merging and then push; Pull and Pull (Rebase) SHALL use the current upstream;
Pull from... SHALL list remote-tracking branches and pull only the chosen
remote branch; Push SHALL use the current upstream; Push to... SHALL list the
configured remotes and push the current branch to the chosen remote while
setting that branch as its upstream. Pull, Pull (Rebase), Push and Sync SHALL
be unavailable without an upstream. Pull from... SHALL remain available
without an upstream.

Fetch SHALL run a plain fetch, Fetch (Prune) SHALL fetch and prune stale
remote-tracking refs, and Fetch from All Remotes SHALL fetch every configured
remote. The commit graph header's existing Fetch control SHALL keep fetching
from every remote and pruning. These actions SHALL use the same timeout,
single-operation lock, failure Toast and refresh rules as the existing remote
operations.

#### Scenario: Pull from a chosen remote branch

- **GIVEN** a remote branch `origin/release` with new commits
- **WHEN** the user chooses Pull from... and `origin/release`
- **THEN** only that remote branch is merged into the current branch

#### Scenario: Push to a chosen remote

- **GIVEN** two configured remotes and a current branch with commits
- **WHEN** the user chooses Push to... and one remote
- **THEN** the branch is pushed there and that remote branch becomes its
  upstream

#### Scenario: Fetch variants differ

- **WHEN** the user chooses Fetch, Fetch (Prune) or Fetch from All Remotes
- **THEN** exactly that fetch command runs, and only the prune variant removes
  stale remote-tracking refs

#### Scenario: No upstream still allows Pull from

- **GIVEN** the current branch has no upstream
- **WHEN** the Pull, Push submenu is open
- **THEN** Pull, Pull (Rebase), Push and Sync are unavailable, while Pull
  from..., Fetch, Fetch (Prune) and Fetch from All Remotes remain usable
