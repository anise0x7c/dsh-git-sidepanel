### Requirement: Git panel entry and host presentation

The Git panel SHALL be a tab type of the right Sidebar and an entry on its
guide page. The tab type, title, guide entry, shortcut and menu actions SHALL be
available when the plugin starts; the Git panel body, the diff tab body and the
AI commit settings page SHALL be loaded on demand when their surface is first
opened, not when the plugin starts. Opening the entry SHALL show the panel for
the current Session; choosing it while its tab is already open SHALL focus that
tab instead of creating a duplicate.

While a surface body is loading, that surface SHALL show a localized loading
state. If the body fails to load, the surface SHALL show a localized failure
message with a Retry action; Retry SHALL request the body again and show the
loading state until the request settles. A body that finishes loading after the
user has left its surface SHALL not appear or alter another surface. Loading or
failing to load one body SHALL not remove its tab or title, the guide entry,
shortcuts or menu actions, and SHALL not prevent another surface from loading.

The panel SHALL adopt the host application's visual language: light and dark
themes, surfaces, borders, focus rings, typography, spacing and hover states
follow the host, and repository, change, graph and commit-detail rows share one
consistent compact style. Visible copy SHALL follow the user's language,
offering English and Chinese. Controls SHALL be reachable by pointer and
keyboard, and menu triggers SHALL expose whether their menu is open.
When a tab chip is squeezed, its title SHALL keep its icon at full size and
truncate only the text. The diff tab title SHALL identify the diff with a diff
glyph rather than the file's icon.

Why: the panel is a native part of DSH's right Sidebar, not a separate
application with its own theme or vocabulary. The heavy panel, diff and settings
bodies stay out of startup so the Sidebar registers promptly, while every
loading and failure state uses the same localized, accessible presentation.

Boundary: the panel uses the host's tokens and shared row style rather than
fixed visual constants; exact measurements belong to the styles and their
browser/UI tests, not to this requirement. Chunk layout, loader calls and
stylesheet lease keys belong to [Architecture](../../../docs/ARCHITECTURE.md).

#### Scenario: Opening from the guide

- **WHEN** the user picks the source-control entry in the right Sidebar guide
- **THEN** the Git panel opens for the current Session, titled in the user's
  language, showing a localized loading state until the panel body appears
- **AND** a surface body is requested only when its surface opens, not when the
  plugin starts

#### Scenario: Body loading fails and is retried

- **WHEN** a surface body cannot be loaded
- **THEN** that surface shows a localized failure message and a Retry action,
  while other tabs, the guide entry, shortcuts and menus stay usable
- **AND** choosing Retry shows the loading state again and loads the body when
  the retry succeeds

#### Scenario: Leaving before loading finishes

- **WHEN** the user closes a surface before its body finishes loading
- **THEN** the late result does not appear and does not replace another surface

#### Scenario: Theme and language follow the host

- **WHEN** the host switches between light and dark themes or between English
  and Chinese
- **THEN** the panel's surfaces, text, graph colors and copy update without a
  reload and without starting a new Session
