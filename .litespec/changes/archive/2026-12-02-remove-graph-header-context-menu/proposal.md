# Remove the commit graph header's right-click menu

## Why

The commit graph header's only right-click command was **Refresh history**. That
command now lives in the header's **More actions...** overflow menu, so keeping
a second menu with a single command adds a dead-end gesture.

## What Changes

- Stop binding the shared context-menu trigger to the commit graph section
  header, so right-click and the keyboard menu gesture open nothing there.
- Drop the graph section target from the context-menu resolver and from the
  graph section's menu wiring.
- Keep **Refresh history** in the **More actions...** overflow menu.

## Non-goals

- Commit rows keep their context menu.
- Change-group headers keep their context menus.
- No other section header gains or loses a menu.
