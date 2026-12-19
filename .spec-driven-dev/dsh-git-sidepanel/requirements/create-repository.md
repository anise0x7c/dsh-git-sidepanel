### Requirement: Create repository

When the Session working directory is not inside a Git repository and no
repository is discovered, the panel SHALL offer **New Repository...** and open a
minimal confirmation form with only an initial branch and the repository's
object hash algorithm. The default branch SHALL be `main`, and the default object
hash SHALL be SHA-1 with SHA-256 offered. Confirming SHALL initialize the
repository in the Session working directory with the chosen branch and object
hash, refresh and select the new repository using the identity returned by the
Host, and report the branch. Creation SHALL write only Git metadata: it SHALL
create no starter files and no commit, leaving every existing workspace file
untouched and untracked. Cancelling, pressing Escape, or submitting an empty
branch SHALL run no Git, and cancelling SHALL return focus to the control that
opened the form while it remains available. A failure SHALL keep the form open
with its branch and object hash and report the failure.

The Host SHALL refuse an unknown object hash, an invalid branch name, and a
directory already inside a repository or carrying `.git` metadata, without
changing existing files or creating repository metadata. The chosen object hash
SHALL apply regardless of Git's configured default for new repositories.

#### Scenario: Minimal repository creation

- **GIVEN** a folder outside any Git repository with existing `.gitignore`,
  `README.md`, `LICENSE` and other workspace files
- **WHEN** the user submits **New Repository...** with branch `trunk` and the
  SHA-256 object hash
- **THEN** the folder becomes a SHA-256 repository on `trunk`, no commit is
  created, the existing files keep their contents and stay untracked, and the
  panel switches to the new repository with a success message naming the branch

#### Scenario: Object hash defaults and overrides Git configuration

- **GIVEN** a folder outside any Git repository and a Git configuration that
  defaults new repositories to SHA-256
- **WHEN** the user submits **New Repository...** with the default options
- **THEN** the new repository uses SHA-1 object hashes, and selecting SHA-256
  creates a repository whose object hashes use SHA-256

#### Scenario: Directory is already a repository

- **WHEN** the Session working directory is already inside a repository or
  contains `.git` metadata
- **THEN** creation is refused and the repository stays unchanged

#### Scenario: Invalid branch or object hash

- **WHEN** the user submits an invalid branch name or an object hash other than
  SHA-1 or SHA-256
- **THEN** creation is refused before any repository metadata is created

#### Scenario: Creation fails after submitting the form

- **WHEN** Git rejects the branch after the user submits **New Repository...**
- **THEN** the failure is reported as a warning and the form remains open with
  its branch and object hash values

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
