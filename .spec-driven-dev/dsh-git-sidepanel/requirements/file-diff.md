### Requirement: File diff

The panel SHALL open a unified diff for any listed file in a right-Sidebar tab.
Each diff tab SHALL carry the Host-assigned `repoId` of the repository it was
opened from, bound at open and unaffected by later repository selections or view
toggles; the Host SHALL resolve the repository from that identity, not from a
display root or working directory. A staged entry SHALL show the difference
between the index and the committed version; an unstaged entry SHALL show the
difference between the working tree and the index; an untracked entry SHALL show
its content as added lines. A file listed for a commit SHALL show the difference
that commit introduced relative to the commit's first parent, or relative to the
empty tree when the commit has no parent, and the diff SHALL identify the commit
it belongs to. The diff SHALL show line numbers, added and removed markers, and
the file's path with rename information when present. Binary and over-large
files SHALL be identified instead of rendering undecodable content. Opening a
second file SHALL reuse the open diff tab and show the new file. When the tab's
repository is unavailable, the tab SHALL show an explicit failure and offer a
retry.

#### Scenario: Unstaged diff

- **WHEN** the user opens an unstaged file
- **THEN** a diff tab shows its working-tree changes against the index with added and removed lines marked

#### Scenario: Untracked file

- **WHEN** the user opens an untracked file
- **THEN** its whole content appears as added lines

#### Scenario: Commit diff

- **WHEN** the user opens a changed file from a commit's details view
- **THEN** a diff tab shows the lines that commit added and removed relative to
  its first parent and identifies the commit in the diff header

#### Scenario: Root commit diff

- **WHEN** the user opens a file that a root commit introduced
- **THEN** the file's committed content appears as added lines

#### Scenario: Renamed file diff

- **WHEN** the user opens a file that a commit renamed from another path
- **THEN** the diff header shows the original path along with the new path

#### Scenario: Reuse the diff tab

- **WHEN** a diff tab is open and the user opens another changed file
- **THEN** the same tab updates to the newly chosen file rather than opening a second diff tab

#### Scenario: Binary file

- **WHEN** the user opens a changed binary file
- **THEN** the diff tab states that the content cannot be shown as text

#### Scenario: Repository identity stays with the tab

- **GIVEN** a diff tab was opened from one repository
- **WHEN** the selected repository changes or the Repositories view is hidden
- **THEN** the tab keeps reading its original `repoId`, and if that repository
  is unavailable it shows a failure with a retry
