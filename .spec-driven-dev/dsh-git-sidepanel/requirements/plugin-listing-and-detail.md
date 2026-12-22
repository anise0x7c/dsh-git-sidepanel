### Requirement: Plugin listing and detail

Plugin Manager and Settings SHALL show the plugin's localized title and
description without activating it. The bundle detail page SHALL show a
localized detail document that contains one feature preview image, rather
than falling back to the repository README with its
project badges, oversized cover image and relative language links. The
description SHALL summarize the main capability in one concise sentence; the
detail document SHALL contain only the preview image and SHALL remain readable
in light and dark themes. The repository SHALL also expose the cover image and
interface screenshot listed in root `screenshots.json` for plugin markets.

#### Scenario: Open bundle details in English or Chinese

- **WHEN** a user opens the bundle details page in English or Chinese
- **THEN** the page shows the localized description and exactly one feature
  preview image in the active language's detail document, without README
  badges or nonfunctional locale links

#### Scenario: Use the plugin without opening details

- **WHEN** DSH shows the plugin or bundle row
- **THEN** the localized title, description and icon are available without
  activating the plugin
