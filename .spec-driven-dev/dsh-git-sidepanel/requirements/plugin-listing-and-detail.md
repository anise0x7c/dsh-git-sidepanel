### Requirement: Plugin listing and detail

Plugin Manager and Settings SHALL show the plugin's localized title and
description without activating it. The bundle detail page SHALL show the
package README in the active language, with `README.zh.md` for Chinese and
`README.md` for other languages. The description SHALL summarize the main
capability in one concise sentence. The repository SHALL also expose the cover
image and interface screenshot listed in root `screenshots.json` for plugin
markets.

#### Scenario: Open bundle details in English or Chinese

- **WHEN** a user opens the bundle details page in English or Chinese
- **THEN** the page shows the localized description and the README in the
  active language

#### Scenario: Use the plugin without opening details

- **WHEN** DSH shows the plugin or bundle row
- **THEN** the localized title, description and icon are available without
  activating the plugin
