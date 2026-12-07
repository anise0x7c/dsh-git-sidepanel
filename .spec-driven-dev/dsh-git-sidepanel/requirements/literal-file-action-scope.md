### Requirement: Literal file-action scope

The Host MUST interpret accepted repository-relative file paths literally rather than as patterns when staging, unstaging, discarding tracked changes or reading file diffs. It MUST reject paths outside the repository while accepting ordinary filenames beginning with two dots.

#### Scenario: Pattern-shaped filename

- **GIVEN** the repository contains both a changed file with a literal pattern character in its name and another file that would match that pattern
- **WHEN** the user stages, unstages or discards only the first file
- **THEN** the second file's index and working-tree content remain unchanged

#### Scenario: Pattern-shaped diff path

- **WHEN** the user opens a working-tree or commit diff for a filename containing pattern characters
- **THEN** the diff includes only the selected path and its rename source when applicable

#### Scenario: Double-dot-prefixed filename

- **WHEN** the user acts on a file named `..notes` within the repository
- **THEN** the Host handles it as a file inside the repository rather than rejecting it as parent-directory traversal

#### Scenario: Escaping path

- **WHEN** a file action supplies an absolute path or a relative path that escapes the repository
- **THEN** the Host rejects the action without reading or changing that target
