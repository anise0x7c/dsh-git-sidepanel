### Requirement: Publish branch

When the current branch has commits and no upstream, the panel SHALL offer
Publish Branch. Publishing SHALL push the branch to a configured remote and
SHALL set that remote branch as its upstream. The panel SHALL prefer `origin`
when it exists, otherwise the first configured remote, SHALL ask the user to
choose when several remotes are configured, and SHALL report when no remote is
configured without changing the repository.

#### Scenario: Publish to the only remote

- **GIVEN** the current branch has no upstream and exactly one remote is configured
- **WHEN** the user chooses Publish Branch
- **THEN** the branch is pushed to that remote, its upstream is set, and the
  refreshed header shows the tracking branch

#### Scenario: Choose among several remotes

- **GIVEN** the current branch has no upstream and several remotes are configured
- **WHEN** the user chooses Publish Branch
- **THEN** the panel asks which remote to publish to before running Git

#### Scenario: No remotes configured

- **GIVEN** the current branch has no upstream and no remote is configured
- **WHEN** the user chooses Publish Branch
- **THEN** the panel reports that a remote must be added and does not run a
  network operation

#### Scenario: Detached or unborn branch

- **WHEN** HEAD is detached or the branch has no commits
- **THEN** Publish Branch is unavailable and no network operation runs
