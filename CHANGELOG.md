# Changelog

All notable changes to `dsh-git-sidepanel`. The DSH compatibility statement
is the `engines.dsh` range in `package.json`.

## Unreleased

- Remove **Show Output** from the Workspace section's Source Control menu; the
  entry stays in the toolbar's **More actions...** menu.
- Remove the repository icon from the toolbar's repository and branch picker
  trigger, leaving the repository name, branch glyph and branch information.
- Refuse cloning into a destination that passes through or is a symbolic link,
  or resolves outside the Session directory, without writing outside it.
- Stop timed-out Git commands even when a hook leaves descendants holding
  output open, answer within bounds and report output-limit failures
  separately from timeouts.
- Keep each Session's output logs private, drop entries with no Session and
  redact repository paths from watcher logs.
- Make the Repositories list accessible and keyboard-friendly with semantic
  list rows, one roving tab stop, arrow-key navigation and automatic expansion
  of the selected repository's ancestors.
- Require an explicit DSH root for the contract check, run it in CI and the
  release workflow against pinned public DSH packages, and run the read-only
  gate before `pnpm publish`.

## 1.7.0

- Add multi-repository workspaces: a toggleable **Repositories** partition
  lists repositories and work trees discovered around the Session and switches the
  whole panel between them.
- Discover repositories below the Session directory even while the
  Repositories partition is hidden, opening on the first discovered repository
  instead of the no-repository state and without rediscovering when the
  partition is shown.
- Show the selected repository and branch in one toolbar picker whose floating
  panel lists repositories and branches in independently scrolling columns,
  stacked on narrow panels. Choices apply at once while the panel stays open,
  a filter narrows both columns, arrow keys move through each list, and the
  applied repository and current branch are marked; Close or Escape only closes
  the panel, even while the Repositories partition is hidden.
- Add independently toggleable **Repositories**, **Workspace** and **Commit
  graph** views, persisted in the active profile without losing hidden state.
- Give each repository row a Source Control menu and an adaptive Sync or
  Publish Branch action, and address all repository operations by Host-assigned
  identity.
- Start top-level repository rows at the shared row padding without the
  section-header indent, reserve the disclosure column only when repositories
  are nested, and give disclosure controls a square hit area.
- Show ahead and behind counts with up and down arrows in the toolbar picker's
  branch summary and each tracked repository row's Sync action, unify Sync
  actions on a double-arrow icon and keep Refresh a single arrow.
- Keep commit drafts per repository, drop late answers after switching and keep
  open diff tabs bound to their original repository.

## 1.6.0

- Add **New Repository...** to the no-repository state with initial branch and
  object hash choices.
- Initialize only Git metadata, leaving existing files untouched and creating
  no commit.
- Refuse existing repositories, invalid branches and unknown hashes while
  keeping the form's values on failure.

## 1.5.2

- Reorganize the AI commit settings page into host-styled cards, segmented
  choices and a keyboard-browsable side-by-side prompt preview.
- Add per-field default restore and a sticky save bar with Ctrl/Cmd+S.

## 1.5.1

- Render commit graphs and commit actions for SHA-256 repositories.

## 1.5.0

- Support DSH 0.3.0-rc.1 and the Session model route for AI messages.
- Store the change-list view and sort order in the active profile and import
  earlier browser-storage choices once.
- Add the AI commit settings page for language, model route, described scope
  and extra instructions, with live save and default restore.
- Add the settings schema dependency and split panel hooks, commands, TSX
  modules and CSS modules without changing behavior.
- Create GitHub Releases from pushed version tags; npm publishing stays manual.

## 1.4.1

- Admit DSH 0.3.x by widening `engines.dsh` to `>=0.2.2-rc.5 <0.4.0-0`.

## 1.4.0

- Make the Workspace header menu the complete Source Control menu with commit,
  change, remote, branch, stash, tag and checkout commands.
- Add commit variants, fetch/pull/push variants, branch/stash/tag actions,
  Checkout to... and Clone... from the empty state.
- Add change sorting by Name, Path or Status, remembered with the file view.
- Keep Refresh history in the graph overflow menu with lazy per-list loading.
- Stop shipping per-state detail guides from the package and repository.

## 1.3.1

- Unify menu, prompt and card transitions so superseded remote requests cannot
  return or start publishing.
- Add a Plugin output channel for guard, watch and unexpected dispatch failures.
- Report real Git refusals as Git failures instead of wrong "not found" states.

## 1.3.0

- Apply Host Connection admission on 0.2.2 before body reads or Git work.
- Keep only **Show Output** in the toolbar menu; refresh remains a toolbar control.
- Stop publishing the `src/` tree; source maps keep their embedded sources.

## 1.2.0

- Add **Show Output** with bounded, private Git and AI Commit log tabs.
- Add one-click AI commit message generation with undo, late-answer protection
  and credential-path filtering.
- Remember the change-list view in browser storage; keep AI failures isolated
  from Git operations.
- Require Node 24.21+, stop tracking generated bundles and credit the original
  AI commit implementation.

## 1.1.0

- Rename header triggers to **More actions...**, move **Refresh history** into
  the graph overflow menu and align disabled menu rows.
- Add the branch toolbar menu and fix reference badge icons.
- Support both React 18 and 19 hosts and update the development toolchain.

## 1.0.3

- Accept DSH `>=0.2.2-rc.5 <0.3.0-0`; on 0.2.2 the local trust fence gates routes.

## 1.0.2

- Namespace right-Sidebar tab kinds so another Git sidebar can load beside this plugin.

## 1.0.1

- Require DSH `>=0.2.3-0 <0.3.0-0` and declare route admission explicitly.
- Add screenshot-led English and Chinese READMEs and ship screenshots.

## 1.0.0

- First stable release.
- Add the Workspace view menu with flat-list and folder-tree change lists.
- Group changes under Workspace with pinned headers, folding panes and an inert
  folded divider.
- Unify row styling, add two-layer hover feedback and toolbar loading progress.
- Use native Toast feedback and restyle the commit graph palette.
- Move remote controls into the graph header and give each reference kind its icon.
- Add licensing notices, Code OSS naming and the single `.temp/` scratch folder.

## 0.13.1

- Make folders in commit details collapsible.

## 0.13.0

- Expand commits inline to list changed files and add the commit-details card.
- Match host explorer file-type icons and right-aligned status letters.
- Add View Details, overlay cards without unmounting the panel and honor
  reduced motion.

## 0.12.1

- Apply strict TypeScript checks to source, tooling and fixtures.
- Harden literal file actions, untracked targets, refresh ordering and watch
  cancellation.
- Split styles into ordered files and add architecture checks for declarations,
  cycles and unreachable modules.

## 0.12.0

- Use native Toasts for operation notices and one floating surface for prompts.
- Cover focus, Escape, duplicate submission and failure states.

## 0.11.0

- Add ignore, commit checkout, branch/tag and copy commands to context menus.
- Add host-themed reference dialogs with focus restoration and multiline tags.
- Refuse symlinked `.gitignore` targets and share busy, failure and refresh paths.

## 0.10.0

- Watch selected repositories for external changes and coalesce bursts.
- Refresh only the summary and changes for working-tree edits, and recolor
  loaded graph rows for reference changes.
- Keep periodic polling as a fallback.

## 0.9.1

- Draw graph lines as continuous strokes across row boundaries.

## 0.9.0

- Size the commit message box to wrapped content up to a bounded height and
  follow width changes; remove the resize handle.

## 0.8.2

- Make pinned headers cover the pane's top edge.

## 0.8.1

- Restore hover highlighting on pinned headers.

## 0.8.0

- Pin section headers while their sections scroll, one nested header at a time.

## 0.7.0

- Page history backwards on demand with a keyboard load-earlier control.
- Add independently scrolling Workspace and Commit graph panes with a
  draggable, keyboard-accessible divider.
- Port Code OSS's commit graph topology, lanes, nodes, colors and badges.
- Pin pnpm 12.21.0 and refresh the TypeScript toolchain.

## 0.6.0

- Replace change and commit-detail folder trees with flat, path-sorted lists.

## 0.5.2

- Keep shared-parent branch lines in their own lanes until the parent row.

## 0.5.1

- Fix shared-parent lane ownership and graph grid alignment.

## 0.5.0

- Adopt host theme tokens, typography, surfaces and input styles.
- Replace ASCII history with an SVG lane graph, parent data and reference chips.
- Respect reduced motion and add host-compatible tests and architecture docs.

## 0.4.0

- Add commit details with metadata, changed-file trees and commit-scoped diffs.
- Add copy-only file menus, empty/failed/truncated states and keyboard activation.

## 0.3.1

- Fix merge-conflict rows with paths, status letters and working actions.

## 0.3.0

- Split Host and browser code into layered modules with generated artifacts and
  parser tests.
- Add the real-DSH context-menu contract check; no observable behavior change.

## 0.2.1

- Fix right-click menus opening empty.

## 0.2.0

- Add right-click context menus for files, folders, groups, commits and diffs.

## 0.1.0

- Initial source-control sidebar with change groups, staging, discard
  confirmation, commit box, diff tabs, history graph, branch switching and the
  toggle shortcut.
