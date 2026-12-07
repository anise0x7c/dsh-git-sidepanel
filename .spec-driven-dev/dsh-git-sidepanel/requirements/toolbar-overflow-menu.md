### Requirement: Toolbar overflow menu

The branch toolbar SHALL carry its own **More actions...** menu beside the
refresh control, opened by a trigger that reports whether the menu is currently
open. The menu SHALL offer **Refresh**, which re-reads the repository summary
and commit history and then closes the menu, and **Show Output**, which opens
the one output card on the last viewed channel tab and then closes the menu. The
trigger SHALL stay available when no repository is resolved, so the log stays
reachable while repository discovery is failing; **Refresh** SHALL be
unavailable while no repository is resolved or another Git operation runs, and
**Show Output** SHALL stay available in both states because it only reads Host
logs. The menu SHALL close on `Escape`, without consuming that key and leaving
focus on the trigger, and on a pointer press outside it. Opening the toolbar
menu SHALL close the branch picker, the commit action menu and the commit
graph's overflow menu, and opening any of those SHALL close the toolbar menu.
While the menu is open, `Escape` SHALL close only the menu, leaving an open
commit-details or output card in place.

#### Scenario: Opening the toolbar menu

- **WHEN** the user activates the toolbar's More actions trigger
- **THEN** a menu opens below it listing Refresh and Show Output, and the
  trigger reports that the menu is open

#### Scenario: Refreshing from the menu

- **WHEN** the user chooses Refresh
- **THEN** the panel re-reads the repository summary and commit history and the
  menu closes

#### Scenario: Dismissing the toolbar menu

- **WHEN** the user presses `Escape` or presses the pointer outside the menu
- **THEN** the menu closes, `Escape` leaves focus on the trigger, and neither
  press moves an open card or runs a Git command

#### Scenario: Unavailable commands

- **GIVEN** no repository is resolved
- **WHEN** the user opens the toolbar menu
- **THEN** the trigger is available, Refresh is unavailable and dimmed, and
  Show Output can still open the output card

- **GIVEN** another Git operation is running
- **WHEN** the user opens the toolbar menu
- **THEN** the menu opens with Refresh unavailable and dimmed like the other
  disabled menu rows, while Show Output stays available

#### Scenario: Menus exclude each other

- **GIVEN** the branch picker or another panel menu is open
- **WHEN** the user activates the toolbar's More actions trigger
- **THEN** the other menu closes and the toolbar menu opens

- **GIVEN** the toolbar menu is open
- **WHEN** the user opens the branch picker or another panel menu
- **THEN** the toolbar menu closes
