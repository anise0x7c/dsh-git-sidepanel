### Requirement: Plugin listing and detail

Plugin Manager and Settings SHALL show the plugin's localized title and
description without activating it. The bundle detail page SHALL show the
package README in the active language, with `README.zh.md` for Chinese and
`README.md` for other languages. On a Host whose Plugins page has a Settings
tab, the bundle detail page SHALL show the plugin's settings in that tab for
this plugin's bundle and nothing on another bundle's page. The README SHALL show the localized 16:9
640×360 preview SVG. The description SHALL summarize the main capability in
one concise sentence. The repository SHALL also expose the 3:2 cover image and
the light and dark theme interface screenshots listed in root `screenshots.json`
for plugin markets.
The settings form SHALL group its fields into sections that each fold and
unfold from its title, every section SHALL start folded when the form opens,
and the line-wrap setting SHALL show its label and switch on one row.

#### Scenario: Open bundle details in English or Chinese

- **WHEN** a user opens the bundle details page in English or Chinese
- **THEN** the page shows the localized description and the README in the
  active language

#### Scenario: Use the plugin without opening details

- **WHEN** DSH shows the plugin or bundle row
- **THEN** the localized title, description and icon are available without
  activating the plugin

#### Scenario: Open and fold a settings section

- **WHEN** a user opens the plugin's settings form
- **THEN** every section is folded, and activating a section's title unfolds
  its fields and activating it again folds them
