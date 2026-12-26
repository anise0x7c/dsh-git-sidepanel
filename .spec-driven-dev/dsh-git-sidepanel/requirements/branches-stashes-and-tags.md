### Requirement: Branches, stashes and tags

The Workspace section header's **More actions...** trigger SHALL open the
complete Source Control menu: **View & Sort**, Pull, Push, **Clone...**,
**Checkout to...**, Fetch, the Commit, Changes, Pull/Push, Branch, Remotes,
Stash and Tags submenus. The Workspace menu SHALL omit **Show Output**, which
stays in the branch toolbar's **More actions...** menu. Submenus SHALL expand in place
and collapse on a second activation; the menu SHALL anchor to the viewport,
use available height, scroll without a visible scrollbar when expanded groups
exceed it, and darken nested groups. It SHALL load branch, tag, stash and
remote lists when opened, with independent loading, failure and retry states;
unusable rows SHALL remain disabled and run no Git, while view and sort
choices stay usable when the tree is clean or an operation runs. Choosing a
command SHALL close the menu before running it, and Escape or an outside press
SHALL close only that menu. The Workspace header SHALL have no context menu.

**View & Sort** SHALL offer View as Tree, View as List, Sort by Name, Sort by
Path and Sort by Status with the active choices marked. **Checkout to...**
SHALL list local branches, remote-tracking branches and tags under their own
headings directly in its expanded group, then a Checkout Commit... entry for a
typed branch, tag or commit id; the current branch is unavailable, a remote
branch checks out or creates its same-named local tracking branch, and a tag
checks out detached. Success refreshes the summary and graph; failure keeps the
current checkout and reports Git's failure.

The **Branch** submenu SHALL offer merge into current branch, rebase current
branch onto, create branch, create branch from a ref, rename current branch,
delete branch, delete remote branch, and publish branch. Merge and rebase
list local and remote-tracking branches except the current one; a failed
merge or rebase keeps the current branch and reports the failure, with
conflicts appearing in the refreshed merge group. An in-progress merge can be
aborted from the merge group or Commit menu, clearing its conflict state and
returning the branch to its pre-merge state. Deleting a branch keeps
Git's safe deletion, remote deletion confirms first, and every form asks for
missing input before writing. Empty names and cancellations SHALL run no Git;
failures keep form values; success refreshes branches, summary and graph.
Switching to another local branch marks it as current and refreshes; a
checkout attempted while a merge, rebase or other Git operation is in progress
SHALL be refused with a localized explanation to resolve or abort it first,
leaving the current branch in effect, and any other rejected switch reports
Git's message and leaves the current branch in effect.

The **Stash** submenu SHALL offer Stash, Stash (Include Untracked), Stash
Staged, Apply Latest Stash, Apply Stash..., Pop Latest Stash, Pop Stash...,
Drop Stash..., Drop All Stashes..., and View Stash.... Apply keeps the entry,
Pop removes it, drop confirms first, and View opens the stash's changes in
the details card against its first parent without modifying it. Apply, pop,
drop and view entries list current stashes and are unavailable when none
exists, with loading and retryable failure states. Opening one of these stash
pickers SHALL collapse any other open stash picker, so the same stash list is
shown at most once.

The **Tags** submenu SHALL offer Create Tag..., Delete Tag..., Delete Remote
Tag... and Push Tags. Create asks for a name and optional message at HEAD,
making a lightweight or annotated tag; local and remote deletion each confirm
and stay independent; deleting a remote tag asks for the remote and leaves
the local tag; Push Tags pushes every local tag to the default remote. Empty
names and cancellations SHALL run no Git; these actions report Git failures
and refresh tags, summary and graph on success.

Why: these are the everyday Git operations behind a source-control panel;
they need complete coverage without hiding destructive commands behind
surprise writes.

Boundary: the menu is a command surface, not a second state store; each
operation uses the shared busy lock, confirmation, failure and refresh path.
Commands that cannot run stay visibly unavailable rather than failing after
selection.

#### Scenario: Checkout a remote branch or tag

- **WHEN** the user chooses a remote-tracking branch or a tag under Checkout
  to...
- **THEN** the remote branch becomes a local tracking branch when missing,
  a tag checks out detached, and success refreshes summary and graph

#### Scenario: Confirm destructive stash and tag actions

- **WHEN** the user drops a stash or deletes a local tag
- **THEN** nothing runs until confirmation, cancellation runs no Git, and
  success reports the change and refreshes the lists

#### Scenario: Menu stays usable

- **WHEN** one list fails to load or another Git operation is running
- **THEN** the failed submenu offers retry without hiding the others, and
  unavailable commands are visibly disabled while view choices still work
