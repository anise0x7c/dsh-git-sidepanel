### Requirement: Git panel entry and host presentation

The Git panel SHALL be a tab type of the right Sidebar and an entry on its
guide page. Opening the entry SHALL show the panel for the current Session;
choosing it while its tab is already open SHALL focus that tab instead of
creating a duplicate.

The panel SHALL adopt the host application's visual language: light and dark
themes, surfaces, borders, focus rings, typography, spacing and hover states
follow the host, and repository, change, graph and commit-detail rows share one
consistent compact style. Visible copy SHALL follow the user's language,
offering English and Chinese. Controls SHALL be reachable by pointer and
keyboard, and menu triggers SHALL expose whether their menu is open.

Why: the panel is a native part of DSH's right Sidebar, not a separate
application with its own theme or vocabulary.

Boundary: the panel uses the host's tokens and shared row style rather than
fixed visual constants; exact measurements belong to the styles and their
architecture tests, not to this requirement.

#### Scenario: Opening from the guide

- **WHEN** the user picks the source-control entry in the right Sidebar guide
- **THEN** the Git panel opens for the current Session, titled in the user's
  language

#### Scenario: Theme and language follow the host

- **WHEN** the host switches between light and dark themes or between English
  and Chinese
- **THEN** the panel's surfaces, text, graph colors and copy update without a
  reload and without starting a new Session
