### Requirement: Repository summary

The panel SHALL summarize the selected repository, including the current branch,
whether HEAD is detached or has no commits yet, the upstream branch name when
one exists, and how many commits the branch is ahead of or behind its upstream.
When no repository is discovered for the Session's working directory, the panel
SHALL explain that and offer **New Repository...**, **Clone...** and **Refresh**
instead of offering change actions. When the Session directory is not itself a
repository but repositories below it are found while the Repositories view is
shown, the panel SHALL select the default repository and show the found count
instead of the no-repository explanation; only zero repositories show that empty
state.

#### Scenario: Branch with upstream divergence

- **WHEN** the checked-out branch tracks an upstream and is two commits ahead and one behind
- **THEN** the header shows the branch name with ahead and behind counts

#### Scenario: No repository

- **WHEN** the Session's working directory is not inside a Git repository and
  discovery finds no repositories for the active scope
- **THEN** the panel shows a no-repository explanation naming the directory and
  offers **New Repository...**, **Clone...** and **Refresh**, with no stage,
  commit, or discard controls

#### Scenario: Repositories below the Session directory

- **WHEN** the Session directory is not a repository and the shown Repositories
  view discovers N > 0 repositories below it
- **THEN** the default repository is selected and the panel shows its summary
  and changes with the found-count hint instead of the no-repository error
