### Requirement: Toolbar overflow menu

The branch toolbar SHALL carry its own **More actions...** trigger beside the
refresh control, opened by a trigger that reports whether the menu is currently
open. The menu SHALL start with three checked view toggles — **Repositories**,
**Workspace** and **Commit graph**, in that order — followed by **Show Output**,
which opens the one output card on the last viewed channel tab; the complete
Source Control menu lives in the [Workspace section header](source-control-menu.md).
Toggling a view SHALL NOT close the menu and SHALL update its checked state
immediately for assistive technology. The trigger SHALL stay available when no
repository is resolved, so the log stays reachable while repository discovery is
failing, and the view toggles and **Show Output** SHALL stay available while
another Git operation runs. The menu SHALL close on `Escape`, without consuming
that key and leaving focus on the trigger, on a pointer press outside it, and
when **Show Output** is chosen. Opening the toolbar menu SHALL close the branch
picker, the commit action menu, the commit graph's overflow menu and the
Workspace Source Control menu, and opening any of those SHALL close the toolbar
menu. While the menu is open, `Escape` SHALL close only the menu, leaving an
open commit-details or output card in place.

#### Scenario: Opening the toolbar menu

- **WHEN** the user activates the toolbar's More actions trigger
- **THEN** a menu opens below it with Repositories, Workspace, Commit graph and
  Show Output in that order, and the trigger reports that the menu is open

#### Scenario: Dismissing the toolbar menu

- **WHEN** the user presses `Escape` or presses the pointer outside the menu, or
  chooses Show Output
- **THEN** the menu closes, `Escape` leaves focus on the trigger, and neither
  press moves an open card or runs a Git command

#### Scenario: View toggles stay open

- **WHEN** the user activates one of the three view toggles
- **THEN** the checked state changes immediately and the toolbar menu stays open
  for further adjustments

#### Scenario: Unavailable commands

- **GIVEN** no repository is resolved
- **WHEN** the user opens the toolbar menu
- **THEN** the trigger is available and the view toggles and Show Output remain
  usable

- **GIVEN** another Git operation is running
- **WHEN** the user opens the toolbar menu
- **THEN** the view toggles and Show Output stay available

#### Scenario: Menus exclude each other

- **GIVEN** the branch picker or another panel menu is open
- **WHEN** the user activates the toolbar's More actions trigger
- **THEN** the other menu closes and the toolbar menu opens

- **GIVEN** the toolbar menu is open
- **WHEN** the user opens the branch picker or another panel menu
- **THEN** the toolbar menu closes
