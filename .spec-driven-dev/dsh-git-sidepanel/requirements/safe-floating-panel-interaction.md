### Requirement: Safe floating-panel interaction

The floating surface SHALL expose a named dialog and associate a non-empty description for assistive technology. Plain confirmations SHALL initially focus Cancel, while creation and reference forms SHALL retain initial focus on their first field. Escape SHALL cancel an idle prompt without running Git, and a prompt that remains open while an operation is busy SHALL reject cancellation and duplicate submission. Ordinary Enter in a tag annotation SHALL remain a newline rather than submitting it.

#### Scenario: Cancel a discard with Escape

- **WHEN** the user opens a discard confirmation and presses Escape while idle
- **THEN** the dialog closes and no discard command runs

#### Scenario: Confirmation without a description

- **WHEN** the stage-all-and-commit confirmation has no additional description
- **THEN** the dialog is named and contains no dangling description reference or empty description block

#### Scenario: Operation in flight

- **WHEN** a reference operation is pending and the user presses Escape or activates a submit or cancel control again
- **THEN** the original request remains the only operation and the prompt stays visible with its progress feedback
