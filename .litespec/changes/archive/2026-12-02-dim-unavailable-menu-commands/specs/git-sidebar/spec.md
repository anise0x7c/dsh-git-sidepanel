# git-sidebar delta

## ADDED Requirements

### Requirement: Unavailable menu commands

A command in one of the panel's own menus SHALL look unavailable whenever it
cannot run, whether because another Git operation owns the panel, because the
branch lacks an upstream, or because the command does not apply to its target.
Its row SHALL dim to the 40% opacity the host's menu rows use for disabled
commands, SHALL show the not-allowed pointer, and SHALL take no hover fill. The
treatment SHALL cover every plugin-drawn menu that can disable a command — the
commit graph's overflow menu, the commit action menu, the branch menu and the
Workspace view menu — and SHALL NOT change which commands are available or when.

#### Scenario: A running operation dims the commands it blocks

- **GIVEN** a Git operation is running so the commit graph's remote commands are
  unavailable
- **WHEN** the user opens the commit graph's overflow menu
- **THEN** the blocked commands appear dimmed with a not-allowed pointer and no
  hover fill, instead of looking like the commands that can still run

#### Scenario: Available commands keep the normal style

- **GIVEN** no Git operation is running and the branch tracks an upstream
- **WHEN** the user opens the commit graph's overflow menu
- **THEN** the available commands keep full opacity and still show the hover
  fill, so they stay distinct from the dimmed ones
