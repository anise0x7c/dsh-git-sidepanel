### Requirement: Clone repository

**Clone...** SHALL ask for a repository URL and a destination folder inside
the Session's working directory, suggesting a folder name derived from the
URL. It SHALL reject an empty URL, an absolute or escaping destination and an
existing target without running Git. Cloning SHALL run on the Host with the
remote timeout and SHALL report success with the destination path and a note
that the folder must be opened as a workspace to work in it; the panel SHALL
keep showing the current repository. A failure SHALL keep the form open with
its values and report Git's message. When no repository is resolved, the
empty state SHALL offer **Clone...** beside **New Repository...** and
**Refresh**, so cloning stays reachable without opening the Source Control
menu.

#### Scenario: Clone into a new folder

- **GIVEN** a reachable repository URL and a new folder name
- **WHEN** the user submits Clone...
- **THEN** the repository is cloned into that folder inside the Session working
  directory and the success Toast names it

#### Scenario: Unsafe destination is refused

- **WHEN** the destination is absolute, contains `..` or already exists
- **THEN** no clone starts and the form reports the rejection
