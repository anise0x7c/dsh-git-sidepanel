# dsh-git-sidepanel Specification

## Purpose

Give Web GUI users a Code OSS-style source-control surface for the Session's
workspace — review changes, stage, discard and commit them, inspect diffs, and
follow and act on branch history without leaving DSH. The panel follows the
host's presentation and language, addresses repository operations on the Host
by Host-assigned identities behind the owner-Peer or local trust fence, and
stays usable from one repository up to several work trees in the same Session.
Session and repository identities are addressing and directory namespaces, not
per-Session caller authentication.

## Requirements

- [Git panel entry and host presentation](requirements/git-panel-entry.md) — The Git panel is a right-Sidebar tab type and guide entry that follows the host theme, row style and language, with pointer and keyboard access.
- [Repositories and workspace switching](requirements/repositories-and-workspaces.md) — The panel summarizes and switches between discovered repositories, selects several at once to manage them together, keeps selected repositories and their state when a plugin reload renews repository identities, indents nested repository rows with section-hover guides, creates and clones repositories safely, clears the previous repository's graph and in-flight reads on a switch, keeps row sync actions current after branch or remote changes, and offers a readable no-repository state.
- [View partitions and layout](requirements/view-partitions-and-layout.md) — Repositories, Workspace and Commit graph can be shown or hidden independently, while the panes, pinned headers, divider, hover feedback, commit box sizing and progress indicator preserve context.
- [Changes, staging and discarding](requirements/changes-staging-and-discarding.md) — Changes appear in the three Code OSS groups with a remembered list/tree view and sort order; staging, discarding, ignore and folder behavior keep repository state honest, very large untracked lists degrade to explained collapsed folder rows, and nested rows show indentation guides revealed by section hover that highlight the current level.
- [Committing and AI commit messages](requirements/committing-and-ai-messages.md) — The commit box covers plain, staged, all, amend, sign-off, undo and rebase-abort variants, and AI message generation stays reversible and configuration-driven with a hard deadline and bounded streamed output.
- [Diffs and commit details](requirements/diffs-and-commit-details.md) — Diff tabs show the matching comparison for the repository they came from, and commit details present metadata and a foldable changed-file tree without disturbing the panel beneath.
- [Commit graph and history actions](requirements/commit-graph-and-history.md) — The graph shows topological branch history with Code OSS-style lanes, nodes, colors and badges, pages older commits within a bounded total with a visible limit state, expands commit files inline and offers safe actions on past commits.
- [Branches, stashes and tags](requirements/branches-stashes-and-tags.md) — The Source Control menu exposes complete branch, checkout, stash and tag operations with lazy lists, confirmations, failure preservation and refresh.
- [Remote synchronization](requirements/remote-synchronization.md) — Fetch, Pull, Push, Sync and Publish Branch cover every remote variant, manage remotes and remote-tracking branches with display-redacted URLs that never rewrite stored credentials, and report success or failure without claiming a change that did not happen.
- [Menus and context menus](requirements/menus-and-context-menus.md) — Menus and context menus open by pointer and keyboard for the invoked object, offer only available commands, move by arrow keys, Home/End and type-ahead, return trigger focus on Escape, copy values reliably and dismiss one surface at a time.
- [Prompts and notifications](requirements/prompts-and-notifications.md) — Confirmations and forms share one accessible floating surface, and native Toasts report outcomes without shifting the panel or hiding the retaining state.
- [Live updates, refresh and logs](requirements/live-updates-refresh-and-logs.md) — Watching and scoped refreshes keep the visible repository current across tabs, Sessions and repository switches, including linked worktrees, while skipping heavy directories and falling back to polling when the watch budget is exceeded, without losing graph position or stacking stalled polls; the output card exposes bounded Git, AI and plugin logs keyed to the Session label that recorded them, with credentials and absolute paths redacted.
- [Host trust and execution boundaries](requirements/host-trust-and-execution.md) — Git runs on the Host for a Host-assigned repository identity scoped to the named Session's directory in a controlled non-interactive environment that ignores inherited Git variables and repository fsmonitor commands, with literal paths, symlink-safe filesystem targets, bounded status reads that fall back to a collapsed untracked listing, non-interactive bounded remotes, request cancellation that stops the command's process group, distinct unavailable-Git/timeout/output-limit/cancelled/command failure states, bounded redacted failure text, an unbroken local trust fence whose Session and repository identities are addressing namespaces rather than per-Session authentication, and watcher subscriptions keyed by Session label and current target.
- [Plugin listing and detail](requirements/plugin-listing-and-detail.md) — Plugin Manager and Settings show a localized title, description and icon without activating the plugin, and the bundle detail page shows the README in the active language.
- [Installation and distribution](requirements/installation-and-distribution.md) — The published package loads without a compiler or development dependencies, carries user-facing docs and required notices, and leaves source, maps, tests and internal guides out of the package.
