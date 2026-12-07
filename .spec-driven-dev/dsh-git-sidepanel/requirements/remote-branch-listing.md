### Requirement: Remote branch listing

The branch picker SHALL list remote-tracking branches in a group separate from
local branches, SHALL show each as the remote name and branch name separated by a slash (for example `origin/main`) with its remote and
branch parts, and SHALL exclude symbolic remote `HEAD` pointers. The current
local branch SHALL remain marked, and the local and remote groups SHALL report
loading, failure and empty states without hiding the other group.

#### Scenario: Remote branches appear separately

- **GIVEN** the repository has local branches and remote-tracking branches
- **WHEN** the user opens the branch picker
- **THEN** local branches are listed first and remote-tracking branches follow
  under their own heading, each named the remote name and branch name separated by a slash (for example `origin/main`)

#### Scenario: Remote HEAD pointer is not a branch

- **GIVEN** a remote publishes a symbolic `HEAD` pointer
- **WHEN** the branch picker lists remote-tracking branches
- **THEN** the pointer is not listed as a selectable branch

#### Scenario: Branch list failure

- **WHEN** the branch list cannot be read
- **THEN** the picker reports the failure with a retry and the panel remains
  usable
