### Requirement: Reproducible contributor installation

The project SHALL declare a package-manager version and a committed dependency lock so a clean, frozen installation reproduces the development dependency graph without modifying that lock.

#### Scenario: Clean checkout

- **WHEN** a contributor installs development dependencies with the documented frozen-install command
- **THEN** the selected dependency versions match the committed lock and the lock remains unchanged

#### Scenario: Dependency metadata disagrees

- **WHEN** dependency declarations and the committed lock disagree
- **THEN** the frozen-install command fails rather than silently resolving a new dependency graph
