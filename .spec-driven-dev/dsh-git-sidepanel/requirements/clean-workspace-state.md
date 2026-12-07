### Requirement: Clean workspace state

When the repository exists and has no changes, the panel SHALL state that the
working tree is clean using localized text only, without an icon and without
empty change groups, inside the expanded Workspace section.

#### Scenario: Clean repository

- **WHEN** the repository has no merge, staged, or unstaged changes
- **THEN** the Workspace section shows the clean-workspace title and description
  inside its body and no check icon, and no nested change group is rendered
