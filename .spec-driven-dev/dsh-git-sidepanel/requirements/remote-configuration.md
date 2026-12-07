### Requirement: Remote configuration

The panel SHALL list the repository's configured remotes and SHALL offer Add
Remote and Remove Remote. Add Remote SHALL require a name and a URL, SHALL
reject an empty, malformed, or duplicate name and an empty or malformed URL
without changing the repository, and SHALL configure the remote on success.
Remove Remote SHALL require confirmation, SHALL remove only the chosen
configured remote, and SHALL report a failure without pretending the remote was
removed. Cancelling either form SHALL run no Git command.

#### Scenario: Add a remote

- **WHEN** the user enters a valid name and URL and submits Add Remote
- **THEN** the remote is configured, the remotes list refreshes, and a localized
  success message names it

#### Scenario: Invalid remote input

- **WHEN** the name or URL is empty, starts with a dash, or is not valid for Git
- **THEN** the form reports the problem, keeps the entered text, and the
  repository configuration is unchanged

#### Scenario: Remove a remote

- **GIVEN** the repository has a configured remote
- **WHEN** the user chooses it in Remove Remote and confirms
- **THEN** the remote and its remote-tracking branches are removed and the
  branch summary refreshes

#### Scenario: Removing a remote fails

- **WHEN** Git refuses to remove the chosen remote
- **THEN** the panel reports Git's message and the remote list refreshes from the
  repository

#### Scenario: Cancel a remote form

- **WHEN** the user cancels Add Remote or Remove Remote
- **THEN** no Git command runs and the repository is unchanged
