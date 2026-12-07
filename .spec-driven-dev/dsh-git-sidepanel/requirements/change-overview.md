### Requirement: Change overview

The panel SHALL list the repository's changes as three groups in Code OSS's
order: merge conflicts, staged changes, and changes not yet staged. Each group
SHALL render as the file view the Workspace menu's View & Sort choices
currently select, a flat file list or a folder tree, and that view SHALL apply
to every group at once. In the flat list, every changed file SHALL appear as one row in a
single-layer list with no folder rows, sorted by its repository-relative path.
In the tree, a group's changed files SHALL be grouped into a folder tree that
follows the commit details tree's rules: every folder SHALL appear once as a row
above the files and folders it contains, an unbranched folder chain SHALL join
its names with `/` in one row that costs one indentation level, each nested level
SHALL be indented one step further than its parent, subfolders SHALL precede
files, both SHALL be ordered by name case-insensitively with numeric runs
compared as numbers, and every folder row SHALL be a disclosure control with an
expansion arrow that shows or hides its whole subtree.

Every file row SHALL show the Web application's own file-type icon for that
file's path before the file name, drawn as the application's workspace explorer
draws it, the file name with its dimmed parent directory in the flat list or the
file name alone below its folder rows in the tree, and the status letter
identifying added, modified, deleted, renamed, untracked, or conflicted state at
the row's end in that status's color, matching the files listed under an expanded
commit. When the application provides no file-type icon set, the row SHALL show
the plugin's plain document icon instead. A renamed file SHALL keep showing its
original name. Every file row SHALL keep the group's inline stage, unstage or
discard control and its context menu in both views. A file with both staged and
unstaged modifications SHALL appear in both the staged and the unstaged group. A
file that Git reports as conflicted SHALL appear under merge conflicts with the
conflicted status letter and SHALL remain listed until the conflict is resolved.

#### Scenario: Partially staged file

- **WHEN** a tracked file has staged edits and further unstaged edits
- **THEN** the file appears under staged changes and again under changes not yet
  staged

#### Scenario: File type icons

- **GIVEN** a repository changed a JavaScript file, a stylesheet and an image
- **WHEN** the change lists are shown
- **THEN** every row shows the application's glyph for its path before the file
  name, its status letter stays at the row's end, and the stage, unstage and
  discard controls keep their positions

#### Scenario: Status letter at the row's end

- **WHEN** the change groups are shown
- **THEN** every row shows its status letter after the file name and dimmed
  directory and in that status's color, as the last element of the row

#### Scenario: The application provides no file-type icons

- **GIVEN** the application does not provide its file-type icon set
- **WHEN** the change lists are shown
- **THEN** every row shows the plugin's plain document icon, and staging,
  unstaging, discarding and opening a diff keep working

#### Scenario: Nested files in the flat list

- **WHEN** changed files live in several nested directories and the flat list is
  selected
- **THEN** every file is listed directly in its group's single-layer list in path
  order, with no collapsible folder rows

#### Scenario: Nested files in the tree

- **GIVEN** changed files live in several nested directories
- **WHEN** the user selects the tree view
- **THEN** each folder appears once above its contents with its expansion arrow,
  the files inside are one indentation level below that folder, and every file
  keeps its icon and status letter

#### Scenario: Merge conflict

- **WHEN** a merge leaves a tracked file conflicted
- **THEN** the file appears under merge conflicts with the conflicted status
  letter and its repository-relative path

#### Scenario: Conflict in a nested folder

- **WHEN** a conflicted file lives in a nested directory
- **THEN** merge conflicts lists the file in the selected view, in its folder
  row in the tree and showing its directory with its name in the flat list
