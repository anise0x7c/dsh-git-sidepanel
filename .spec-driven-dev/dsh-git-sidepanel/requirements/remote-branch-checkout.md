### Requirement: Remote branch checkout

Selecting a remote-tracking branch SHALL check out a local branch with the same
short name. When that local branch does not exist, the panel SHALL create it
with the selected remote branch as its upstream. When it already exists, the
panel SHALL check out the existing local branch and SHALL leave its upstream
unchanged. A failed checkout SHALL be reported and SHALL leave the previously
checked-out branch in effect. A successful checkout SHALL refresh the branch
summary and graph.

#### Scenario: Create a tracking branch from a remote branch

- **GIVEN** no local branch has the remote branch's short name
- **WHEN** the user picks that remote branch
- **THEN** a local branch is created, checked out, and set to track the selected
  remote branch

#### Scenario: A local branch already exists

- **GIVEN** a local branch with the remote branch's short name exists
- **WHEN** the user picks the remote branch
- **THEN** the existing local branch is checked out and its upstream is
  unchanged

#### Scenario: Checkout is rejected

- **WHEN** Git refuses to check out the selected remote branch
- **THEN** the panel reports Git's message and the previous branch stays checked
  out
