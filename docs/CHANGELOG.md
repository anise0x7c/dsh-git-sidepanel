# Changelog

All notable changes to `dsh-git-sidepanel`. The DSH compatibility statement
is the `engines.dsh` range in `package.json`.

## Unreleased
- Align file rows' status letter and inline actions with their change group
  header's action grid.
- Align repository row action buttons with the pane-level section header
  action column.
- Remove the separator line between repository blocks in a multi-repository
  Workspace.
- Keep the pinned headers in a multi-repository Workspace stacked as Workspace,
  repository name and change group, and prevent nested headers or their menus
  from painting over the headers above them in single- and multi-repository
  Workspaces.
- Reserve the scrollbar gutter on the plugin's scrolling surfaces so a
  scrollbar appearing or disappearing no longer squeezes their content
  sideways.
- Stop showing a clean-workspace reminder when the working tree has no changes.
- Use compact 22-pixel section headers and toggles with bold 13-pixel titles,
  drop the header's fixed left gutter, inset pane-level sections by 6 pixels
  vertically and 4 pixels horizontally without adding padding to nested
  sections, remove the split's top padding and the graph's top gap; the pane
  divider now takes a single pixel with no padding or margin and shows a
  3-pixel highlight line on hover, drag or keyboard focus.
- Resolve discovered repository roots and kinds through Git like Code OSS, so
  unusable `.git` metadata is no longer listed and linked worktrees and
  submodules are classified from Git's own metadata while candidate scanning
  keeps its existing bounds.
- Stop listing leftover submodule working trees whose module storage is no
  longer backed by an active superproject or listed in the current
  `.gitmodules`.
- Select several repositories at once in the Repositories list with Ctrl/Cmd
  or Shift and manage them side by side in the Workspace, each with its own
  draft, status, suggestion and change actions, while the toolbar and commit
  graph follow the active repository.
- Collapse each repository block from its title in a multi-repository Workspace,
  and indent repository headers, change groups and file rows as distinct
  nesting levels, all using the same 10-pixel step.
- Indent repository rows and status notes in the Repositories section with the
  same nesting hierarchy as the Workspace.
- Start first-level repository rows at the Workspace change-group header level,
  with the disclosure chevron occupying the row's leading flow slot instead of
  overlapping its indentation gap; nested repository guides align with each
  ancestor's chevron, and rows without children omit the slot so their icon and
  name start at the leading inset without extra space.
- Show the missing-workspace repository reminder as a hover warning icon beside
  the Repositories title instead of an inline note row.
- Extend the repository-level Workspace guide through each repository's commit
  box and commit button in a multi-repository Workspace, connecting it into the
  change groups below.
- Use one 10-pixel indentation step everywhere, without separate smaller or
  larger steps for file rows, folders or nested repositories.
- Keep the highlighted indentation guide inside the hovered row's current
  scope, instead of lighting up every sibling folder or change group at the
  same column.
- Show continuous vertical indentation guide lines while the mouse pointer is
  inside a Repositories section, Workspace repository block or commit-details
  view; every guide in the section is revealed, the current nesting level of
  the row under the pointer stays highlighted, and rows directly below a title
  remain unmarked. Connected guide segments meet without overlapping paint so
  the line keeps a uniform weight instead of thickening at row boundaries.
- Restore breathing space above the Workspace header.
- Keep the repository and branch picker in two side-by-side columns at every
  panel width and truncate its overflowing text with an ellipsis.
- Show the complete commit subject and full hash in commit details, place the
  hash after the author/time, list all branch and tag badges
  below the message, and align the details content to the card's left edge.
- Simplify the sidebar DOM and stylesheet structure without changing its
  appearance or behavior.

## 1.7.2
- Pin changed-file status letters to the row's trailing edge, including
  root-level files in expanded commits.
- Show a compact localized vector cover preview on the plugin details page
  instead of the README, keep the plugin description to one sentence, and
  restore the plugin market's cover and screenshot metadata.
- Some UI structure refactors and bug fixes.

## 1.7.1
- Require DSH 0.3 and React 19.
- Show renames in the diff tab and stage, unstage or discard them by original path.
- Keep repository state across plugin reloads, and make New Repository... report an existing repository without writing.
- Make operation prompts and the toolbar picker modal dialogs with focus trapping, Escape/IME handling and focus restoration.
- Give dropdown menus and the toolbar picker full keyboard navigation, skipping unavailable rows and the disabled current branch.
- Keep change-row inline actions and tree disclosure controls keyboard-accessible, and make the Repositories list keyboard-accessible with current Sync/Publish actions.
- Validate Session identities before directory access, discard inherited `GIT_*` variables and configured fsmonitor, and refuse cloning through symlinks or outside the Session.
- Report Git start, timeout, output-limit and ordinary failures distinctly, and redact secrets, paths and logs.
- Collapse huge untracked lists into folders, discard only unstaged changes, handle `--`/`++` diff lines, and cap loaded history with an explanation.
- Keep live updates isolated across tabs, Sessions and repositories, clear stale graph data on switch, and cancel superseded work.
- Remove **Show Output** from the Workspace menu and the repository icon from the toolbar picker trigger.

## 1.7.0
- Add multi-repository workspaces with a toggleable **Repositories** partition around the Session.
- Add one filterable toolbar picker for repository and branch, with per-repository commit drafts.

## 1.6.0
- Add **New Repository...** to initialize Git metadata without touching files, refusing existing repositories and invalid choices.

## 1.5.2
- Reorganize AI commit settings into host-styled cards with a keyboard-browsable prompt preview and sticky save.

## 1.5.1
- Support SHA-256 repositories in the commit graph and commit actions.

## 1.5.0
- Add AI commit settings for language, model route, scope and extra instructions.
- Remember the change-list view and sort order in the active profile.

## 1.4.0
- Add the full Source Control menu to the Workspace header with commit, change, remote, branch, stash, tag and checkout commands.
- Add Checkout to..., Clone..., change sorting and lazy Refresh history in the graph menu.

## 1.3.1
- Prevent superseded remote requests from returning results or starting a publish.
- Report Git refusals as failures and add a Plugin output channel.

## 1.2.0
- Add Session-keyed Git and AI Commit output logs and one-click AI commit generation with undo.
- Isolate AI commit failures from Git operations.

## 1.1.0
- Rename header triggers to **More actions...** and move **Refresh history** to the graph menu.

## 1.0.2
- Avoid tab-kind collisions with other Git sidebar plugins.

## 1.0.0
- Add the Workspace view menu with flat-list and folder-tree changes, pinned headers and a draggable divider.
- Move remote controls to the graph header and refresh the graph palette and reference icons.

## 0.13.1
- Make commit-detail folders collapsible.

## 0.13.0
- Expand commits inline to list changed files, add the commit-details card and honor reduced motion.

## 0.12.1
- Fix edge cases in file actions, untracked targets, refresh ordering and watcher cancellation.

## 0.12.0
- Use native Toasts for notices and one floating prompt surface with focus and Escape handling.

## 0.11.0
- Add ignore, commit checkout, branch/tag and copy commands to context menus.
- Add host-themed reference dialogs and refuse symlinked `.gitignore` targets.

## 0.10.0
- Watch selected repositories for external changes and refresh affected views, keeping periodic polling as fallback.

## 0.9.1
- Draw graph lines as continuous strokes across row boundaries.

## 0.9.0
- Size the commit message box to wrapped content up to a bounded height.

## 0.8.2
- Make pinned headers cover the pane's top edge.

## 0.8.1
- Restore hover highlighting on pinned headers.

## 0.8.0
- Pin section headers while their sections scroll, one nested header at a time.

## 0.7.0
- Add backward history paging and independently scrolling Workspace and Commit graph panes with a draggable divider.
- Port Code OSS's commit graph topology, lanes, nodes, colors and badges.

## 0.5.2
- Keep shared-parent branch lines in their own lanes until the parent row.

## 0.5.1
- Fix shared-parent lane ownership and graph grid alignment.

## 0.5.0
- Adopt host theme styles and replace ASCII history with an SVG lane graph with reference chips.

## 0.4.0
- Add commit details with metadata, changed files and commit-scoped diffs.

## 0.3.1
- Fix merge-conflict rows with paths, status letters and working actions.

## 0.3.0
- Internal restructuring; no user-visible change.

## 0.2.1
- Fix right-click menus opening empty.

## 0.2.0
- Add right-click context menus for files, folders, groups, commits and diffs.

## 0.1.0
- Initial source-control sidebar with change groups, staging, discard confirmation, commit box, diff tabs, history graph and branch switching.
