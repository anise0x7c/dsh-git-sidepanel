# Dim unavailable menu commands

## Why

Disabled rows in the panel's own menus kept the enabled text color and only
changed the pointer, so an unavailable command looked usable until the user
activated it.

## What Changes

- Draw a disabled menu command the way the host's own menus draw it: 40%
  opacity, the not-allowed pointer, and no hover fill.
- Cover every plugin-drawn menu that can disable a command: the commit graph
  overflow menu, the commit action menu, the branch menu and the Workspace view
  menu.
- Leave each command's availability rules unchanged.

## Non-goals

- No change to which commands are available or when.
- No change to host-rendered context menus, which already dim their disabled
  rows.
