# Changelog

All notable changes to `dsh-git-sidepanel`. The DSH compatibility statement
is the `engines.dsh` range in `package.json`.

## Unreleased

- Converge the test suite and CI on a small local `node:test` suite with manual
  UI checks, replacing the real-DSH and browser test infrastructure.
- Show rename information in the diff tab for staged and unstaged renamed
  files.
- Report repository-exists without writing anything when New Repository...
  targets a folder with existing or broken `.git` metadata.
- Drop support for DSH 0.2; the plugin now requires DSH 0.3 and React 19.
- Keep repository identities stable while a plugin instance is loaded, rediscover
  once after a plugin reload without losing the selected repository, draft, open
  surfaces or open diff tabs, and drop the client-side identity-remapping
  machinery.
- Make operation prompts and the toolbar picker modal dialogs: keep the panel
  background inert and out of the accessibility tree, trap Tab and Shift+Tab
  inside the open prompt, handle Escape across the document with busy and IME
  rules, and restore focus to the control or menu trigger that opened the
  prompt on cancel or successful completion.
- Give panel dropdown menus a full keyboard model: open on the first available
  command, move with arrows, Home/End and type-ahead while skipping unavailable
  commands, expand or collapse in-place groups with the arrow keys, and return
  focus to the trigger on Escape, including the commit menu's split button.
- List Checkout to... branches and tags directly under their headings and keep
  only one Stash picker open at a time, so the Source Control menu is shorter
  and never repeats the same stash list.
- Make the checked-out branch row in the toolbar picker natively disabled and
  marked current instead of silently ignoring activation, and skip unavailable
  rows in its roving keyboard navigation and filter entry.
- Give change rows a separate selection button so inline stage, unstage and
  discard controls keep their own keyboard activation without opening the diff.
- Keep repository tree disclosure controls enabled and keyboard-reachable while
  a Git write is running, so collapsing or expanding a subtree runs no Git and
  changes no selection.
- Simplify contributor tooling and guides: remove the project-specific
  architecture and hook-structure checks and trim the engineering documentation,
  while keeping the behavior suites, browser E2E and contract matrix.
- Keep both READMEs, the contributor guides, the project spec and the
  published package contents aligned, and remove unreferenced stale asset
  files.
- Move styles to standard CSS Modules compiled by Lightning CSS instead of a
  project-owned transform, with stable path-scoped class names, semantic
  cross-module context and real-browser computed-style/visual coverage in place
  of the source-text style gate.
- Restore the frosted-glass backdrop on the floating prompt and commit
  details/output cards after the Lightning CSS build dropped their standard
  `backdrop-filter` declaration.
- Reject malformed or oversized Session identities before resolving a
  directory, and clarify in the docs that Session and repository identities are
  addressing namespaces behind the owner-Peer/local trust fence rather than
  per-Session authentication.
- Show very large untracked lists as explained collapsed folder rows instead
  of failing the whole change list; staging or discarding a collapsed folder
  remains safe and ignored files inside it stay.
- Keep repository row Sync and Publish actions current with lightweight branch
  reads and short caching, so opening the Repositories partition no longer
  scans every listed repository's working tree.
- Skip `.git`, `node_modules` and common build/cache directories when watching
  a working tree, fall back to periodic refresh when the directory budget is
  exceeded, and still watch newly created directories when the budget allows.
- Cap loaded commit history at a bounded total, explain when older history is
  not loaded, and skip duplicate rows when pages overlap.
- Clear the old repository's commit graph and references as soon as the selected
  repository changes, cancel superseded browser reads and polls, and report
  hard request timeouts with readable errors instead of stacking stalled polls
  or showing cancelled requests as failures.
- Stop a request's Git process group when the browser cancels or disconnects,
  log it as cancelled rather than timed out, and keep AI commit-message
  generation on a hard deadline with bounded streamed output even when the
  provider ignores cancellation.
- Keep live updates independent across tabs, Sessions and repository switches,
  so a stale release no longer drops a newer subscription, and watch linked
  worktrees' shared Git metadata and refs.
- Run Git with a controlled environment that ignores inherited `GIT_*`
  variables and disables repository-configured fsmonitor commands, including
  during status polling; local hooks, credential helpers and transports remain
  trusted user configuration.
- Discard unstaged changes from their staged content, keeping staged changes
  and newly staged files; discarding all continues past a failing item,
  reports the failure and refreshes the list.
- Stage, unstage and discard renamed files with their original path, so
  unstaging a rename no longer leaves a staged deletion beside an untracked
  file.
- Show and count diff lines that begin with `--` or `++` as changed content
  instead of file headers, and truncate oversized diffs only between complete
  lines.
- Remove **Show Output** from the Workspace section's Source Control menu; the
  entry stays in the toolbar's **More actions...** menu.
- Remove the repository icon from the toolbar's repository and branch picker
  trigger, leaving the repository name, branch glyph and branch information.
- Refuse cloning into a destination that passes through or is a symbolic link,
  or resolves outside the Session directory, without writing outside it.
- Stop timed-out Git commands even when a hook leaves descendants holding
  output open, answer within bounds and report output-limit failures
  separately from timeouts.
- Report Git that cannot start, timeouts, output-limit failures and ordinary
  command failures as distinct states, with localized timeout and output-limit
  messages, so oversized Git output no longer appears as unavailable Git and
  timeouts keep their timeout information.
- Bound and redact Git and plugin failure text so notices and logs hide remote
  credentials, sensitive query parameters and absolute paths.
- Show remote lists with redacted URLs without altering the stored remote URLs
  or fetch/push behavior.
- Key output logs to the Session that recorded them, drop entries with no
  Session and redact repository paths from watcher logs.
- Make the Repositories list accessible and keyboard-friendly with semantic
  list rows, one roving tab stop, arrow-key navigation and automatic expansion
  of the selected repository's ancestors.
- Require an explicit DSH root for the contract check, run it in CI and the
  release workflow against pinned public DSH packages, and run the read-only
  gate before `pnpm publish`.
- Verify both supported DSH lines (0.2.2 and 0.3) from committed locked client
  templates with real React/ReactDOM rendering, and cover the Host admission
  fallback and owner-Peer shapes in the contract check.
- Run the portable gate on Ubuntu, Windows and macOS, and run the Chromium
  browser E2E smoke in CI.
- Keep the selected repository, commit draft, open surfaces, disclosure state
  and open diff tabs attached to the repository's canonical root when the Host
  reissues its identity after a plugin reload, eviction or rediscovery, recover
  stale identities silently without a false unavailable-repository notice, and
  still report and fall back when the repository is really removed.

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

- Add **Show Output** with bounded, Session-keyed Git and AI Commit log tabs.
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
