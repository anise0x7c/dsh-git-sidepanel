### Requirement: Escape dismisses one panel surface

When a panel-drawn menu handles Escape, that key SHALL NOT also close a commit-details or output card. The menu SHALL continue to leave the key unconsumed for the host.

#### Scenario: An open Workspace menu coincides with a details card

- **GIVEN** the Workspace Source Control menu is open when the commit-details
  card opens
- **WHEN** the user presses Escape
- **THEN** the menu closes and the card remains; a subsequent Escape inside the panel can dismiss the card
