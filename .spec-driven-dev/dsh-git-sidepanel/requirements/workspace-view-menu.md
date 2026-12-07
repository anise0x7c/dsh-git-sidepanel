### Requirement: Workspace view menu

The Workspace section header SHALL carry its own file-view menu: a button in the
header's action area that drops a menu below itself, drawn the same way as the
commit graph header's remote overflow menu and sharing its viewport-height
scrolling, hidden scrollbar and dimmed expanded groups, and reachable by pointer
and by keyboard focus and activation. The button SHALL be labelled **More actions...**,
so both top-level section headers name their overflow menu the same way. The
button SHALL report whether its menu is currently open, and the menu SHALL keep
the two file views the change groups can render — the flat list and the folder
tree — in a **Change view** submenu entry that expands and collapses the choices
in place. The same submenu SHALL list the three display orders **Sort by Name**,
**Sort by Path** and **Sort by Status** after the two views, marking the active
view and the active order both visually and as the checked choice, with every
other choice offered for selection. The submenu SHALL start collapsed each time
the menu opens, and activating the **Change view** entry SHALL toggle it without
closing the menu. Choosing a view or an order SHALL close the menu, submenu
included, and SHALL return focus to the button that opened it. The menu SHALL
close on `Escape`, without consuming that key, and SHALL then leave focus on the
same button; a pointer press outside the menu SHALL close it without moving
focus. It SHALL offer both views and all three orders whether the working tree
has changes or is clean, and the choices SHALL stay selectable while a Git
operation runs, because they change no repository state. The chosen view and
order SHALL be remembered per GUI together with the change list's view, as
[Change list view mode](change-list-view-mode.md) requires. The menu SHALL NOT
depend on the host's context-menu facility, and the Workspace section header
SHALL offer no context menu of its own.

#### Scenario: Opening the menu

- **WHEN** the user activates the view button in the Workspace header
- **THEN** the menu opens below it with a collapsed **Change view** row, the
  button reports that it is open, and no view choice is shown yet

#### Scenario: Opening the menu by keyboard

- **GIVEN** the view button has keyboard focus
- **WHEN** the user activates it with `Enter` or `Space`
- **THEN** the menu opens without running a Git operation

#### Scenario: Expanding the view submenu

- **WHEN** the user activates the **Change view** row
- **THEN** the submenu expands in place and lists the list and tree views, then
  the name, path and status orders, with the view in effect and the order in
  effect marked as the checked choices

#### Scenario: Collapsing the view submenu

- **WHEN** the user activates the **Change view** row while the submenu is
  expanded
- **THEN** the submenu collapses and the menu itself stays open

#### Scenario: Closing the menu

- **WHEN** the user presses `Escape`, presses the pointer outside the menu, or
  chooses a view
- **THEN** the menu and its submenu close, and choosing a view or pressing
  `Escape` also leaves focus on the view button

#### Scenario: A clean workspace keeps the menu

- **GIVEN** the working tree is clean so the Workspace section lists no group
- **WHEN** the user opens the view menu, expands its **Change view** submenu and
  chooses a view
- **THEN** both views and all three orders are listed and the repository is left
  untouched

#### Scenario: A running operation does not block the view commands

- **GIVEN** a Git operation is running so the row and group actions are
  unavailable
- **WHEN** the user opens the view menu and expands its **Change view** submenu
- **THEN** both views and all three orders stay selectable and choosing one
  switches the file view or the display order

#### Scenario: The host offers no context menus

- **GIVEN** the host provides no context-menu facility
- **WHEN** the panel renders its Workspace section
- **THEN** the view menu still opens, expands the submenu, lists both views and
  all three orders, and switches between them

#### Scenario: The button names more actions

- **WHEN** the Workspace section header is shown
- **THEN** its ellipsis button is labelled **More actions...** and reports that
  activation opens a menu
