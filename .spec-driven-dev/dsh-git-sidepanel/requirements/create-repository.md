### Requirement: Create repository

When the Session working directory is not inside a Git repository, the panel
SHALL offer **New Repository...** and open a form with the initial branch, the
repository's object hash algorithm, whether to write the shared starter
`.gitignore`, whether to write a starter `README.md`, a license choice, and
whether to make an initial commit. The default branch SHALL be `main`, the
default object hash SHALL be SHA-1 with SHA-256 offered, the `.gitignore`,
starter README and initial commit SHALL start off, and the default license
SHALL be **None** with **MIT**, **Apache-2.0**, **GPL-3.0** and **BSD-3-Clause**
offered. Confirming SHALL initialize the repository in the Session working
directory with the chosen object hash, refresh the panel into the new
repository, and report the branch; cancelling, pressing Escape, or submitting
an empty branch SHALL run no Git, and cancelling SHALL return focus to the
control that opened the form while it remains available. The form SHALL explain
that an initial commit includes only the starter files created there. A failure
SHALL keep the form open with its entered values and report the failure.

The `.gitignore` option SHALL write one shared general-purpose template, with
no language-specific choices. A selected license SHALL be fetched over the
network from the SPDX License List when creation is confirmed; the `LICENSE`
file SHALL contain that fetched text, and no bundled license text SHALL be
used. The download SHALL send no workspace content and SHALL be bound in time
and size.

The Host SHALL refuse an unknown object hash, a directory already inside a
repository or carrying `.git` metadata, an invalid branch name, an unknown
license, and a selected starter file whose path already exists, without
changing the existing files or creating repository metadata. The chosen object
hash SHALL apply regardless of Git's configured default for new repositories.
A license download failure SHALL stop creation before Git metadata or any
starter file is written. Existing workspace files SHALL NOT enter the initial
commit, which SHALL contain only the starter files the creation wrote, or be an
empty root commit when none were written. Without a configured Git author and
committer identity, an initial commit SHALL be refused before anything is
created or written.

#### Scenario: Create with starter files and an initial commit

- **GIVEN** a folder outside any Git repository with an existing workspace file
- **WHEN** the user submits **New Repository...** with branch `trunk`, the
  SHA-256 object hash, the shared `.gitignore`, a starter README, the MIT
  license and an initial commit
- **THEN** the folder becomes a SHA-256 repository on `trunk`, the starter
  files exist and form the initial commit, `LICENSE` contains the MIT text
  served by SPDX, the existing file stays untracked, and the panel switches to
  the new repository with a success message naming the branch

#### Scenario: Shared starter template

- **WHEN** the user selects **Create .gitignore** and submits **New
  Repository...**
- **THEN** `.gitignore` contains the one shared general-purpose template with
  no language-specific option or Node.js, Python or Go choice

#### Scenario: Object hash defaults and overrides Git configuration

- **GIVEN** a folder outside any Git repository and a Git configuration that
  defaults new repositories to SHA-256
- **WHEN** the user submits **New Repository...** with the default options
- **THEN** the new repository uses SHA-1 object hashes, and selecting SHA-256
  creates a repository whose object hashes use SHA-256

#### Scenario: License text comes from SPDX

- **GIVEN** a folder outside any Git repository and a reachable SPDX License
  List
- **WHEN** the user selects a license and confirms repository creation
- **THEN** the Host downloads that license from SPDX and writes the answer to
  `LICENSE`, and an initial commit includes that file

#### Scenario: License download fails

- **WHEN** the SPDX request fails or returns an unusable answer during creation
- **THEN** creation is refused before repository metadata or starter files are
  written, the failure is reported, and the form keeps its entered values

#### Scenario: Existing starter file is protected

- **GIVEN** a folder outside any Git repository that already contains
  `.gitignore`, `README.md` or `LICENSE`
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
  its branch, object hash, license and checkbox values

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
