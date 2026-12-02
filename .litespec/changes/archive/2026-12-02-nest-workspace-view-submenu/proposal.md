# Put the Workspace views in a Change view submenu

## Why

The Workspace header's More actions menu lists the two file views as its only
top-level rows, so the menu reads as a flat list of view choices and has no
nested structure where further commands can be grouped.

## What Changes

- Replace the menu's two top-level view rows with one **Change view** row that
  expands and collapses an in-place submenu listing **View as List** and
  **View as Tree**.
- Start the submenu collapsed each time the More actions menu opens, and close
  the submenu together with the menu.
- Keep the checked view, focus return and no-Git behavior unchanged.

## Non-goals

- No change to the file views, their selection behavior or the repository state.
- No change to the Workspace header's missing context menu.
