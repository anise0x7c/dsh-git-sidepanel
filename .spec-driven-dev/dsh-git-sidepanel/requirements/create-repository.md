### Requirement: Create repository

When the Session working directory is not inside a Git repository, the panel
SHALL offer **New Repository...** and open a form with the initial branch, the
repository's object hash algorithm, a starter `.gitignore` template, whether to
write a starter `README.md`, and whether to make an initial commit. The default
branch SHALL be `main`, the default object hash SHALL be SHA-1 with SHA-256
offered, the default template SHALL be **None** with **Node.js**, **Python**
and **Go** offered, and the starter README and initial commit SHALL start off.
Confirming SHALL initialize the repository in the Session working directory
with the chosen object hash, refresh the panel into the new repository, and
report the branch; cancelling, pressing Escape, or submitting an empty branch
SHALL run no Git, and cancelling SHALL return focus to the control that opened
the form while it remains available. The form SHALL explain that an initial
commit includes only the starter files created there. A failure SHALL keep the
form open with its entered values and report the failure.

The Host SHALL refuse an unknown object hash, a directory already inside a
repository or carrying `.git` metadata, an invalid branch name, an unknown
ignore template, and a selected starter file whose path already exists, without
changing the existing files or creating repository metadata. The chosen object
hash SHALL apply regardless of Git's configured default for new repositories.
Existing workspace files SHALL NOT enter the initial commit, which SHALL
contain only the starter files the creation wrote, or be an empty root commit
when none were written. Without a configured Git author and committer identity,
an initial commit SHALL be refused before anything is created or written.

#### Scenario: Create with starter files and an initial commit

- **GIVEN** a folder outside any Git repository with an existing workspace file
- **WHEN** the user submits **New Repository...** with branch `trunk`, the
  SHA-256 object hash, the Node.js template, a starter README and an initial
  commit
- **THEN** the folder becomes a SHA-256 repository on `trunk`, the starter
  files exist and form the initial commit, the existing file stays untracked,
  and the panel switches to the new repository with a success message naming
  the branch

#### Scenario: Object hash defaults and overrides Git configuration

- **GIVEN** a folder outside any Git repository and a Git configuration that
  defaults new repositories to SHA-256
- **WHEN** the user submits **New Repository...** with the default options
- **THEN** the new repository uses SHA-1 object hashes, and selecting SHA-256
  creates a repository whose object hashes use SHA-256

#### Scenario: Existing starter file is protected

- **GIVEN** a folder outside any Git repository that already contains
  `.gitignore` or `README.md`
- **WHEN** the user requests that starter file while creating a repository
- **THEN** the request is refused, the existing file keeps its contents and no
  repository metadata is created

#### Scenario: Directory is already a repository

- **WHEN** the Session working directory is already inside a repository or
  contains `.git` metadata
- **THEN** creation is refused and the repository stays unchanged

#### Scenario: Creation fails after submitting the form

- **WHEN** Git rejects the branch, identity or object hash after the user
  submits **New Repository...**
- **THEN** the failure is reported as a warning and the form remains open with
  its branch, object hash, template and checkbox values

#### Scenario: Cancel creation

- **WHEN** the user cancels the idle **New Repository...** form or presses
  Escape
- **THEN** the form closes, no Git command runs, and focus returns to **New
  Repository...** while it remains shown

#### Scenario: Option in flight

- **WHEN** repository creation is pending and the user presses Escape or
  activates the submit control again
- **THEN** only the original request continues and the form stays visible with
  its progress
