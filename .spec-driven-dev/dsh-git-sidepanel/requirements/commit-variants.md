### Requirement: Commit variants

The Source Control menu's **Commit** submenu SHALL list, in order, **Commit**,
**Commit Staged**, **Commit All**, **Undo Last Commit**, **Abort Rebase**, a
separator, **Commit (Amend)**, **Commit Staged (Amend)**, **Commit All
(Amend)**, a separator, **Commit (Signed Off)**, **Commit Staged (Signed
Off)** and **Commit All (Signed Off)**. All commit variants SHALL use the
message currently in the commit box and SHALL be unavailable while that
message is empty or another Git operation is running. Except for the amend
variants, which can rewrite the tip commit's message without a file change,
a variant SHALL also be unavailable while nothing is staged or pending.

**Commit** SHALL keep the existing smart behavior: commit the index, and when
nothing is staged and changes exist, offer to stage everything first. **Commit
Staged** SHALL commit only the index and SHALL be unavailable when the index is
empty. **Commit All** SHALL stage every change and commit it
without a confirmation. The amend variants SHALL replace HEAD instead of
extending it; they SHALL be unavailable when the branch has no commit.
The signed-off variants SHALL pass Git's `--signoff` so the commit carries the
`Signed-off-by` trailer; they are not GPG signatures.

**Undo Last Commit** SHALL ask for confirmation and then remove the newest
commit with `git reset --soft HEAD~1`, leaving its changes staged; it SHALL be
unavailable when the branch has no commit. **Abort Rebase** SHALL abort an
in-progress rebase and SHALL be unavailable unless the repository reports a
rebase in progress.

Every successful variant SHALL clear the message for commit variants that
create or replace a commit, refresh the status and history, and report one
success Toast. A failure SHALL keep the message and staged files.

#### Scenario: Commit Staged leaves the working tree alone

- **GIVEN** one staged file and one unstaged file
- **WHEN** the user chooses Commit Staged with a message
- **THEN** only the staged file is committed and the unstaged file remains in
  Changes

#### Scenario: Commit All stages every change

- **GIVEN** tracked and untracked changes and no staged change
- **WHEN** the user chooses Commit All with a message
- **THEN** every change is staged and committed without a confirmation

#### Scenario: Signed-off commit carries the trailer

- **WHEN** the user chooses a signed-off variant
- **THEN** the resulting commit message ends with a `Signed-off-by` trailer

#### Scenario: Undo keeps the changes staged

- **WHEN** the user confirms Undo Last Commit
- **THEN** HEAD moves back one commit and its changes appear under Staged
  changes

#### Scenario: Abort Rebase is available only during a rebase

- **GIVEN** no rebase is in progress
- **WHEN** the Commit submenu is open
- **THEN** Abort Rebase is unavailable and dimmed

- **GIVEN** a rebase stopped on a conflict
- **WHEN** the user chooses Abort Rebase
- **THEN** the rebase ends and the branch returns to its pre-rebase state
