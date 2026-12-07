### Requirement: Branch menu actions

The Source Control menu's **Branch** submenu SHALL offer **Merge into Current
Branch**, **Rebase Current Branch Onto**, **Create Branch...**, **Create
Branch from...**, **Rename Branch...**, **Delete Branch...**, **Delete Remote
Branch...** and **Publish Branch**. The merge and rebase entries SHALL list
local and remote-tracking branches, excluding the checked-out branch, and
SHALL run `git merge --no-edit` or `git rebase` against only the chosen ref.
The current branch SHALL stay in effect when either fails, and conflicts SHALL
be reported as Git failures and appear in the refreshed Merge changes group.

**Create Branch...** SHALL ask for a name, create the branch at HEAD and
check it out. **Create Branch from...** SHALL first list local branches,
remote-tracking branches and tags, then ask for a name and create the checked
out branch at the chosen ref. **Rename Branch...** SHALL ask for a new name
and rename the checked-out branch. **Delete Branch...** SHALL list the
non-current local branches and ask for confirmation; Git's safe deletion stays
in force. **Delete Remote Branch...** SHALL list remote-tracking branches and
ask for confirmation before deleting the chosen branch on its remote. **Publish
Branch** SHALL keep the existing publish flow, including the remote choice when
several remotes exist.

Empty names and cancellations SHALL run no Git. Failures SHALL keep the form's
values, and successful reference changes SHALL refresh the branch list, summary
and graph.

#### Scenario: Merge a branch

- **GIVEN** `feature` has commits that `main` does not
- **WHEN** the user chooses Merge into Current Branch and then `feature`
- **THEN** `feature` is merged into `main`, and the summary and graph refresh

#### Scenario: Rebase onto a branch

- **WHEN** the user chooses Rebase Current Branch Onto and then a branch
- **THEN** the current branch is rebased onto that branch and the graph shows
  the replayed commits

#### Scenario: Rename the current branch

- **WHEN** the user enters a valid new name under Rename Branch...
- **THEN** the checked-out branch has that name and the toolbar shows it

#### Scenario: Delete a remote branch only after confirmation

- **GIVEN** `origin/old` exists
- **WHEN** the user chooses Delete Remote Branch... and confirms `origin/old`
- **THEN** the remote branch is deleted and the local branch is untouched

#### Scenario: Cancelling a form runs no Git

- **WHEN** the user cancels Create Branch from... or Rename Branch...
- **THEN** no Git command runs and the checked-out branch is unchanged
