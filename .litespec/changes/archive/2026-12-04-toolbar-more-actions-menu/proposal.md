# Add the toolbar More actions menu

## Why

The branch toolbar has room for global commands but no overflow menu, and the
panel's existing dropdowns each carried their own trigger markup and dismissal
listeners, so a third entry point would have copied that logic again.

## What Changes

- Add a **More actions...** trigger to the branch toolbar, next to Refresh.
- Offer **Refresh** as its first command, re-reading the repository summary and
  commit history like the refresh control.
- Share one trigger, popup surface, row/disclosure/separator/note set and
  dismissal rule (`Escape` without consuming the key, an outside pointer press)
  across the toolbar, commit graph and Workspace menus, and across the branch
  picker and commit action menu's rows.
- Keep the branch picker, commit action menu, commit graph overflow menu and the
  toolbar menu mutually exclusive, and keep `Escape` from closing an open commit
  details card while any of them owns the key.

## Non-goals

- Choosing the final command set for the toolbar menu; the remaining global Git
  operations and sidebar UI controls arrive later.
- Contextual accessible names for the three **More actions...** triggers.
- Any change to the host context menus.
