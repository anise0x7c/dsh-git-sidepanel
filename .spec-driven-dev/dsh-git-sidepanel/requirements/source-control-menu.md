### Requirement: Source control menu

The Workspace section header's **More actions...** trigger SHALL open the
complete Source Control menu, in this order: **View & Sort**, a separator,
**Pull**, **Push**, **Clone...**, **Checkout to...**, **Fetch**, a separator,
and the **Commit**, **Changes**, **Pull, Push**, **Branch**, **Remotes**,
**Stash** and **Tags** submenus, a separator, and **Show Output**. Each submenu SHALL
expand in place inside the same popup and collapse on a second activation.
The trigger SHALL be reachable by pointer and keyboard focus, SHALL report
whether the menu is open, and SHALL remain available while the Workspace
section is collapsed.
The menu SHALL use the available viewport height instead of applying a fixed
height cap, and SHALL scroll inside that space when its expanded rows exceed
it, without drawing a scrollbar. Each expanded group SHALL sit on a dimmed
surface, and a group nested inside another SHALL darken again so the nesting
level stays visible.
The popup SHALL anchor to the viewport rather than to the scrolling Workspace
pane, so a short pane cannot clip its lower rows, and it SHALL close when the
viewport resizes or the pane scrolls.
The menu SHALL keep its existing dismissal behavior: Escape or an outside
pointer press closes it without running Git, Escape is not consumed, and
opening another panel menu closes it.
It SHALL stay usable when the working tree is clean and while a Git operation
runs, keeping every view and order choice selectable, and the Workspace section
header SHALL offer no context menu of its own.

The menu SHALL load the current local and remote branches, tags, stashes and
remotes when it opens, SHALL show a loading note until each list answers and a
retryable failure note when one cannot be read, and SHALL keep the other
submenus usable. Rows that cannot act SHALL use the shared disabled appearance
and SHALL NOT run Git. Choosing a command SHALL close the menu before the
command or form starts.

**View & Sort** SHALL list **View as Tree** and **View as List**, which switch
every change group to the folder tree or the flat list, and the three sort
orders from the change-sorting requirement, with a separator between the two
view choices and the three order choices, marking the active view and order
and storing both choices in the plugin's configuration in the active profile.

**Checkout to...** SHALL list local branches, then remote-tracking branches,
then tags, and SHALL end with **Checkout Commit...**, which asks for a local
branch, tag or commit id and checks it out. Choosing the current branch SHALL
be unavailable. Choosing a local branch SHALL switch to it; choosing a
remote-tracking branch SHALL create or
switch to the same-named local branch tracking that remote branch; choosing a
tag SHALL check out its commit with a detached HEAD. Success SHALL refresh the
summary and history; a failure SHALL leave the current checkout in effect and
report Git's failure.

#### Scenario: The menu matches Code OSS's SCM menu

- **WHEN** the user opens the Workspace header's More actions menu
- **THEN** it lists View & Sort, Pull, Push, Clone..., Checkout
  to..., Fetch, the seven submenus and Show Output in that order

#### Scenario: A submenu expands in place

- **WHEN** the user activates **Commit** or **Stash**
- **THEN** that submenu's rows appear inside the same popup, and activating its
  heading again collapses them

#### Scenario: Deeply expanded groups stay in one list

- **WHEN** the user expands several submenus, including one nested inside
  another
- **THEN** the menu scrolls to every row without showing a scrollbar, and the
  nested group sits on a darker surface than its parent

#### Scenario: Lists load independently

- **GIVEN** the tag read fails and the branch read succeeds
- **WHEN** the user opens the menu and expands **Tags**
- **THEN** the Tags submenu shows Git's failure with a retry, while **Checkout
  to...** lists the branches that loaded

#### Scenario: An unavailable row does nothing

- **GIVEN** another Git operation is running
- **WHEN** the user activates a repository-changing row
- **THEN** the row is dimmed, no Git command starts, and the menu stays usable

#### Scenario: The view choices stay usable

- **GIVEN** the working tree is clean or another Git operation is running
- **WHEN** the user opens the Workspace menu and expands View & Sort
- **THEN** both views and all three orders stay selectable, and choosing one
  switches the view or order without running Git

#### Scenario: Checkout to a tag is detached

- **GIVEN** the repository has a tag that is not a local branch
- **WHEN** the user chooses that tag under Checkout to...
- **THEN** HEAD is detached at the tag's commit and the panel reports the
  detached checkout

#### Scenario: Checkout a typed commit

- **WHEN** the user enters a branch, tag or commit id under Checkout Commit...
- **THEN** only that ref is checked out and the form closes on success

#### Scenario: Escape closes only the menu

- **GIVEN** the Workspace menu and a commit-details card are open
- **WHEN** the user presses Escape
- **THEN** only the menu closes, focus returns to its trigger, and the card
  stays open
