# Label the section overflow menus More actions and include Refresh history

## Why

Both main section headers expose an ellipsis menu under a different, feature-specific
label, so they read as two unrelated controls even though both are overflow menus.
The commit graph header's right-click command (**Refresh history**) is also not
reachable from that header's button, which leaves pointer-only users without it.

## What Changes

- Label the Workspace header's ellipsis button and the commit graph header's
  ellipsis button **More actions...** in both UI dictionaries.
- Add **Refresh history** to the commit graph overflow menu, running the same
  refresh as the section header's right-click command.

## Non-goals

- No change to the Workspace header's context menu: it still offers none.
- No change to the context-menu contents of files, groups, commits or diffs.
