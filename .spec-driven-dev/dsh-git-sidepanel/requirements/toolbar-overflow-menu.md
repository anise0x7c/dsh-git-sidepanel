### Requirement: Toolbar overflow menu

The branch toolbar SHALL carry its own **More actions...** trigger beside the
refresh control, opened by a trigger that reports whether the menu is currently
open. Its only row SHALL be **Show Output**, which opens the one output card on
the last viewed channel tab; the complete Source Control menu lives in the
[Workspace section header](source-control-menu.md). The trigger SHALL stay
available when no repository is resolved, so the log stays reachable while
repository discovery is failing, and **Show Output** SHALL stay available while
another Git operation runs because it only reads Host logs. The menu SHALL
close on `Escape`, without consuming that key and leaving focus on the trigger,
and on a pointer press outside it. Opening the toolbar menu SHALL close the
branch picker, the commit action menu, the commit graph's overflow menu and the
Workspace Source Control menu, and opening any of those SHALL close the toolbar
menu. While the menu is open, `Escape` SHALL close only the menu, leaving an
open commit-details or output card in place.

#### Scenario: Opening the toolbar menu

- **WHEN** the user activates the toolbar's More actions trigger
- **THEN** a menu with only Show Output opens below it and the trigger reports
  that the menu is open

#### Scenario: Dismissing the toolbar menu

- **WHEN** the user presses `Escape` or presses the pointer outside the menu
- **THEN** the menu closes, `Escape` leaves focus on the trigger, and neither
  press moves an open card or runs a Git command

#### Scenario: Unavailable commands

- **GIVEN** no repository is resolved
- **WHEN** the user opens the toolbar menu
- **THEN** the trigger is available and Show Output can still open the output
  card

- **GIVEN** another Git operation is running
- **WHEN** the user opens the toolbar menu
- **THEN** Show Output stays available

#### Scenario: Menus exclude each other

- **GIVEN** the branch picker or another panel menu is open
- **WHEN** the user activates the toolbar's More actions trigger
- **THEN** the other menu closes and the toolbar menu opens

- **GIVEN** the toolbar menu is open
- **WHEN** the user opens the branch picker or another panel menu
- **THEN** the toolbar menu closes
