### Requirement: Automated maintenance gate

The project SHALL offer a documented single command that checks source, test and script types, rejects unused declarations, enforces code conventions, runs the behavior regression suite and rejects stale distribution artifacts. The gate MUST also reject runtime dependency cycles, cross-runtime imports, runtime imports of shared wire declarations, forbidden dependencies in designated pure logic and unreachable executable production modules. Browser TSX sources SHALL be subject to the same type, convention and architecture checks as TypeScript sources; the build SHALL NOT introduce additional browser runtime requests for JSX or include another copy of React. The gate SHALL also enforce the CSS-module style architecture: every authored stylesheet SHALL be a CSS module, every local class SHALL have one owning stylesheet, every stylesheet SHALL be assembled by the one assembly module and imported by a component, only the assembly SHALL import a stylesheet's text, every class a component reads SHALL be exported by that stylesheet, every owned class SHALL be read, a selector's local classes SHALL be owned or rendered by that stylesheet, and two class names SHALL NOT collapse to one class-map key. It MUST reject a raw class name outside the documented global set, an undeclared or self-referential `:global` escape beyond the documented root and cross-module alias contexts, `!important`, a raw color outside the commit-graph palette, and duplicate or unprefixed keyframes. The gate SHALL return a nonzero exit status with a diagnostic when any check fails, without repairing source or artifacts.

#### Scenario: Valid changes

- **WHEN** a contributor runs the gate after regenerating artifacts for valid source changes
- **THEN** all checks complete successfully

#### Scenario: Invalid or stale changes

- **WHEN** a contributor runs the gate with a type error, an unused declaration, a convention violation, a failing regression or a stale generated artifact
- **THEN** the gate fails with a diagnostic instead of silently repairing the defect

#### Scenario: Runtime layering violation

- **WHEN** a contributor introduces a runtime cycle, imports one runtime half from the other, imports shared wire declarations as runtime values or adds a forbidden dependency to designated pure logic
- **THEN** the gate rejects the change and identifies the offending module dependency

#### Scenario: Orphaned production module

- **WHEN** a contributor leaves an executable production module unreachable from either distribution entry point
- **THEN** the gate identifies the orphaned module and fails

#### Scenario: Erased type dependency

- **WHEN** a view imports a hook's contract only as a type, or either runtime imports shared wire types only as types
- **THEN** that erased dependency alone does not count as a runtime cycle or layering violation

#### Scenario: Browser TSX is checked

- **WHEN** a browser TSX module introduces a type or convention error, a forbidden runtime edge, a cycle, or executable code unreachable from the client entry
- **THEN** the same maintenance gate rejects the defect and identifies its location

#### Scenario: JSX preserves the browser loader contract

- **WHEN** a contributor builds valid browser JSX using the documented command
- **THEN** the generated browser entry and its embedded TSX sources pass the artifact checks, the loader needs no extra module request, and React remains external

#### Scenario: Style ownership is enforced

- **WHEN** a contributor defines the same class in two stylesheets, adds a stylesheet that the ordered assembly or a component does not import, reads a class that a module does not export, or leaves an owned class unread
- **THEN** the gate rejects the change and names the stylesheet and class

#### Scenario: CSS-module escapes are checked

- **WHEN** a component renders a raw `dshgg-` class outside the documented global set, a stylesheet uses an undeclared or self-referential `:global(...)` alias, a declaration uses `!important` or a raw color outside the graph palette, or a keyframe is duplicate or unprefixed
- **THEN** the gate rejects the change with the offending file and rule

#### Scenario: Cross-module context is explicit

- **WHEN** a stylesheet uses another module's class as a local ancestor instead of its `:global(.dshgg-<alias>)` form, or uses its own alias globally
- **THEN** the gate rejects the rule and names the class
