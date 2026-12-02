# git-sidebar delta

## MODIFIED Requirements

### Requirement: Commit graph header

The commit graph SHALL sit under a collapsible header that shows the graph
title, its toggle and a **More actions...** overflow menu, and that header SHALL
NOT show a count of the commits loaded so far. The header SHALL NOT open a
context menu in the shared menu presentation. The overflow menu SHALL keep the
remote actions and SHALL also list **Refresh history**, the graph section's only
refresh command, so that command stays reachable. Choosing Refresh history SHALL
re-read the repository summary and the commit history, and SHALL close the menu.
The change-group headers SHALL keep showing their file counts.

#### Scenario: Loaded commits are not counted in the header

- **GIVEN** the graph has loaded one or more commits
- **WHEN** the graph section header is shown
- **THEN** the header shows the graph title without a count chip

#### Scenario: Change-group headers keep their counts

- **GIVEN** the staged and unstaged groups list files
- **WHEN** the panel is shown
- **THEN** each change-group header still shows the number of files in its group

#### Scenario: The overflow menu refreshes the history

- **WHEN** the user opens the commit graph header's **More actions...** menu and
  chooses Refresh history
- **THEN** the repository summary and the commit history are read again, the
  menu closes, and Fetch, Pull and Push remain in the header

#### Scenario: The graph header opens no context menu

- **WHEN** the user right-clicks the commit graph section header, or focuses a
  control inside it and presses the context-menu key or `Shift+F10`
- **THEN** no menu opens, and the section title, toggle and header controls stay
  as they were
