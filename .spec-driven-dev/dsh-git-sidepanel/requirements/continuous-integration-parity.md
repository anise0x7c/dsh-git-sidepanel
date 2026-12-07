### Requirement: Continuous integration parity

The project SHALL run the documented frozen installation and maintenance gate in continuous integration using supported runtime versions.

#### Scenario: Proposed maintenance change

- **WHEN** a change is submitted to the configured continuous integration workflow
- **THEN** the same portable type, convention, regression and artifact checks used locally determine whether it passes
