# Remember the chosen change view

## Why
The Workspace view menu forgets the user's list or tree choice whenever the panel is reopened, so a user who prefers the tree has to switch back every time.

## What Changes
The chosen change view is stored per GUI and read when the panel mounts, so reopening the panel shows the last choice; the flat list remains the default when nothing was chosen yet.

## Non-goals
- (optional) What this change deliberately leaves out.
