### Requirement: Workspace and commit graph sections

The panel SHALL present its working-tree changes and its history as exactly two
top-level collapsible sections, the Workspace section above the Commit Graph
section. The Workspace section SHALL contain every change group the repository
reports — merge conflicts, staged changes, and changes not yet staged — as its
own nested collapsible group in Code OSS's order, and SHALL show the
clean-workspace text in place of the groups when the repository has no changes.
Every nested group SHALL keep its own file count, its bulk action controls where
it has them, its context menu and its file rows, and the Workspace header SHALL
NOT show a file count. The nested group headers and the rows of every group
SHALL be indented one step inside the Workspace section, so the groups read as
children of Workspace. Collapsing the Workspace section SHALL hide all of its
nested groups and their rows; collapsing one nested group SHALL hide only that
group's rows and SHALL leave the other groups and the Workspace section
expanded. Nested group open states SHALL survive collapsing and expanding the
Workspace section while the panel remains mounted.

#### Scenario: The panel shows two sections

- **WHEN** the panel shows a repository with changes
- **THEN** the Workspace section appears above the Commit Graph section, and the
  merge-conflict, staged and unstaged groups are listed inside the Workspace
  section

#### Scenario: Groups open inside the workspace

- **WHEN** the panel opens on a repository with staged and unstaged changes
- **THEN** the Workspace section and each group it lists start expanded, and the
  group rows appear inside the Workspace section rather than beside it

#### Scenario: Nested groups are groups in their own right

- **GIVEN** the Workspace section lists changed files
- **WHEN** the user looks at a nested group header
- **THEN** it shows its own file count, its bulk stage, unstage or discard
  controls where they apply, and its own context menu, while the Workspace
  header shows no file count

#### Scenario: Nested groups are indented

- **GIVEN** the Workspace section lists a change group
- **WHEN** the group's header and rows are shown
- **THEN** both sit one indentation step inside the Workspace header, while the
  commit graph rows keep their own inset

#### Scenario: Collapse the workspace

- **WHEN** the user collapses the Workspace section
- **THEN** the nested group headers and every changed-file row disappear, and
  the Commit Graph section stays expanded and in place

#### Scenario: Collapse one nested group

- **WHEN** the user collapses the staged group inside the Workspace section
- **THEN** only the staged group's rows disappear while the merge-conflict and
  unstaged groups keep their rows and open states

#### Scenario: Nested states survive the workspace

- **GIVEN** the user collapsed the staged group and left the unstaged group open
- **WHEN** the user collapses and expands the Workspace section
- **THEN** the staged group is still collapsed and the unstaged group still
  shows its rows

#### Scenario: Clean workspace

- **WHEN** the repository has no changes
- **THEN** the Workspace section is shown with its clean-workspace text inside
  it, no nested group is rendered, and the Commit Graph section is still offered
