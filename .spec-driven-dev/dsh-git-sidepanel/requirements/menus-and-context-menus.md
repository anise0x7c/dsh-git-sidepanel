### Requirement: Menus and context menus

The panel SHALL open context menus from a pointer right-click anywhere on a
row and from the keyboard context-menu gesture on a focused row selection
control, listing only the commands that apply to the invoked object and at
least one command for every menu-bearing object. Menus SHALL follow the host's
shared presentation, theme and language, and SHALL close without side effects
on Escape, selection or an outside interaction. When the host offers no
context-menu facility, the panel SHALL remain fully usable through its inline
controls.

Changed-file and change-group menus SHALL offer only their valid operations:
opening a diff, staging or unstaging their files, discarding them with the
same confirmation as the inline control, and adding a working-change file to
the repository-root `.gitignore` without offering that command for past-commit
files. Choosing any command SHALL produce the same effect, busy state,
failure report and refresh as the equivalent inline control.

When several repositories are selected in the Workspace, a changed-file or
change-group context menu opened inside one repository's block SHALL resolve
its files and target only that repository, and choosing a command from it SHALL
stage, unstage, ignore, discard, confirm or open a diff for that repository
only. The selected repository's commit action menu SHALL be opened from the
matching commit box; only one commit action menu SHALL be open at a time, and a
menu opened for another repository SHALL close the previous one while the same
repository's menu toggles closed. Commands whose target repository has left the
selection or whose target files no longer match SHALL be reported stale or
ignored without acting on a different repository.

Context menus SHALL copy a changed file's repository-relative and absolute
paths, a commit's full identifier, and a commit's subject under **Copy commit
message** without adding its body. Copies SHALL be confirmed; an unavailable
clipboard SHALL be reported as a failure rather than ignored.

Commands in plugin-drawn menus SHALL look unavailable when they cannot run,
using the host's disabled-row presentation without hover feedback, without
changing which commands are available. The branch toolbar's **More actions...**
menu SHALL be available without a resolved repository and while another
operation runs; it starts with the Repositories, Workspace and Commit graph
view toggles in order and ends with **Show Output**. Toggling a view SHALL
keep that menu open; Escape, an outside press and Show Output SHALL close it;
opening one panel menu SHALL close the others; and Escape SHALL leave an open
details or output card alone. A menu that handles Escape SHALL not also close
another panel surface, and the key SHALL remain unconsumed for the host.

Panel-drawn dropdown menus SHALL move focus to their first available menu item
when they open, or to the menu itself when no item is available. ArrowUp,
ArrowDown, Home and End SHALL move focus among available menu items in visual
order, wrapping at the ends and skipping unavailable items; items of expanded
in-place groups SHALL join that same order. Typing one or more printable
characters SHALL focus the next available item whose label starts with that
text, case-insensitively, until a short inactivity pause; modifier shortcuts
and IME composition SHALL not trigger type-ahead, and unavailable items SHALL
neither take focus nor match type-ahead. A disclosure row SHALL expand with
ArrowRight and collapse with ArrowLeft; ArrowLeft from inside a group SHALL
collapse that group and return focus to its disclosure row. Enter and Space
SHALL keep native activation and toggle or select only once without activating
an enclosing clickable row. Escape SHALL close the menu and return focus to its
trigger, and menus SHALL not trap Tab.

Why: menus are dense command surfaces, and users must be able to predict which
object they act on, what is available, and which surface Escape will dismiss.

Boundary: context actions reuse the inline operation's confirmation, busy
lock, failure path and refresh; unavailable commands keep their availability
rules unchanged. The host owns native menu rendering when it provides one.

#### Scenario: Invoke a context menu

- **WHEN** the user right-clicks a changed-file row or presses the
  context-menu key on a focused changed-file selection control or commit row
- **THEN** a menu opens for that object only, and dismissing it runs no Git
  or changes the repository

#### Scenario: Copy values

- **WHEN** the user copies a changed file's path or a commit's hash or message
- **THEN** the clipboard receives exactly that value and the copy is
  confirmed; a refused clipboard is reported as a failure

#### Scenario: Escape closes one surface

- **GIVEN** a panel menu and a commit-details or output card are open
- **WHEN** the user presses Escape
  - **THEN** only the menu closes, and the key is not consumed from the host

#### Scenario: Context menu in one of several repository blocks

- **GIVEN** two repositories are selected and both have unstaged changes
- **WHEN** the user opens the context menu on a row in the second repository's
  block and runs Discard
- **THEN** the confirmation names the second repository's file, confirming runs
  the discard only in that repository, and the first repository's changes stay
  as they were

#### Scenario: One commit menu at a time

- **GIVEN** two repositories are selected and both have non-empty drafts
- **WHEN** the user opens the commit mode menu in the second block
- **THEN** that menu is open for the second repository, the first block's menu
  is closed, and Escape or choosing a mode closes the second repository's menu
  and returns focus to its trigger
