# Changelog

All notable changes to `dsh-git-sidepanel`. The DSH compatibility statement
is the `engines.dsh` range in `package.json`.

## Unreleased

- Require DSH `>=0.4.0-alpha.1 <0.5.0-0`; DSH 0.3 hosts are no longer
  supported.
- Remove the legacy component row configuration page fallback; plugin settings
  are available only on the plugin detail page's Settings tab.

## 1.8.4

- Update the client UI primitives and accept schemastery 3.21 preview
  releases, and refresh pnpm, Biome and other development dependencies.

## 1.8.3

- Refuse generic staging, unstaging, discarding and commits while a merge
  conflict is unresolved; conflict rows and the merge group no longer offer
  generic stage actions.
- Resolve conflicts from the panel by taking the current or incoming version,
  or mark the working copy resolved once its conflict markers are gone, and
  abort a merge from the merge group or Commit menu. Conflict rows now show
  their markers in diffs, and a merge can be finished even when its resolution
  leaves no diff against HEAD.
- Refuse branch switching while a merge, rebase or other Git operation is in
  progress, with a localized explanation instead of a raw Git failure.
- Show unresolved conflict diffs the Code OSS way: current-side lines and the
  opening marker in green, incoming-side lines and the closing marker in blue,
  common-ancestor lines and the diff3 base marker in neutral, and the separator
  uncolored. Each conflict block offers compact rounded buttons with a hover
  highlight to keep the current side, incoming side or both, instead of text
  links.
- Open the plugin settings form with every section folded, unfold a section
  from its title, and keep the diff line-wrap label and switch on one row.
- Collapse change groups without resizing the split: collapsing all of a
  Workspace's change groups keeps the Workspace pane height, commit boxes and
  repository blocks, so Commit graph no longer expands over Workspace content;
  only collapsing the Workspace section folds that pane.

## 1.8.2

- Add an on/off line-wrap option for diff tabs under **Plugins → dsh-git-sidepanel
  → Settings**. Long diff lines wrap at the pane width instead of scrolling
  horizontally, and open diff tabs follow a saved change without reloading; the
  option is off by default.
- Move the plugin settings, now covering both AI commit messages and the diff
  line-wrap option, from the component row's page to the plugin detail page's
  Settings tab in Plugins. The form appears only for this plugin's bundle, and
  older DSH hosts keep the component row page.
- Add an **Open in file preview** arrow control beside the diff file name that opens
  the compared file in the host's file preview without closing or replacing the
  diff tab, revealing an already open preview instead of duplicating it and
  reporting a notice when the preview cannot open.
- Keep the addition and deletion row tint covering the full horizontally
  scrollable width of a wide diff, size the line-number gutters to the widest
  rendered line number with a separator between the old and new numbers, and
  give hunk headers a heavier, tinted, rounded style inset from the diff edges.
- Use the Code OSS side-by-side diff glyph as the diff tab icon, and keep tab
  icons at full size when a narrow tab chip truncates only its title.
- Reveal every repository's indentation guides while the pointer is anywhere in
  the Workspace rather than only inside one repository block, and keep the pane
  divider's hover, drag and keyboard highlight visible above pinned section
  headers.
- Remove the divider between the Repositories partition and the content panes
  below it.
- Show the README on the plugin detail page again instead of a single preview
  image, with a redrawn light-theme hero illustration (localized 640×360 SVG)
  using the host's file icons and the plugin's commit-graph rendering, and dark
  and light interface screenshots side by side in the README.
- Publish the new 3:2 cover images and interface screenshots for plugin markets.

## 1.8.1

Admit DSH 0.4.0-alpha.1: `engines.dsh` and the primitives peer also accept
`>=0.4.0-alpha.1 <0.5.0-0` while keeping `>=0.3.0-rc.4 <0.4.0-0`. No runtime
code changes were needed.

## 1.8.0
- Select several repositories at once in the Repositories list with Ctrl/Cmd or
  Shift and manage them side by side in the Workspace, each with its own draft,
  status, suggestion and change actions while the toolbar and commit graph
  follow the active repository.
- Collapse repository blocks from their titles in a multi-repository Workspace,
  and indent repository rows, status notes, change groups, file rows and
  commit-details folders with one shared 10-pixel step. Reveal indentation
  guides on hover, scoped to the current nesting level, and give repository
  disclosures a leading chevron slot. Show the missing-workspace reminder as a
  hover warning icon beside the Repositories title instead of an inline note.
- Keep pinned headers stacked in Workspace, repository and change-group order,
  prevent nested headers or their menus from covering headers above them, and
  remove the separator line between repository blocks.
- Use compact section headers and a slimmer pane divider that highlights on
  hover, drag or keyboard focus, inset pane-level sections consistently, and
  reserve the scrollbar gutter on scrolling surfaces so content no longer
  shifts when scrollbars appear.
- Align file-row status letters and inline actions with their group header's
  action columns, and repository row actions with the pane-level section header
  column.
- Stop showing a clean-workspace reminder when the working tree has no changes.
- Resolve discovered repository roots and kinds through Git like Code OSS, so
  unusable `.git` metadata and stale submodule trees with no active superproject
  or current `.gitmodules` entry are no longer listed, while linked worktrees
  and submodules are classified from Git's metadata.
- Keep the repository and branch picker in two side-by-side columns at every
  panel width and truncate its overflowing text with an ellipsis.
- Show the complete commit subject and full hash in commit details, with all
  branch and tag badges below the message.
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
