# dsh-git-sidepanel Specification

## Purpose

Give Web GUI users a Code OSS-style source-control surface for the Session's
workspace — review changes, stage, discard and commit them, inspect diffs, and
follow and act on branch history without leaving DSH. The panel follows the
host's presentation and language, keeps repository operations on the Host
behind a Session-scoped identity, and stays usable from one repository up to
several work trees in the same Session.

## Requirements

- [Git panel entry and host presentation](requirements/git-panel-entry.md) — The Git panel is a right-Sidebar tab type and guide entry that follows the host theme, row style and language, with pointer and keyboard access.
- [Repositories and workspace switching](requirements/repositories-and-workspaces.md) — The panel summarizes and switches between discovered repositories, creates and clones repositories safely, keeps per-repository state, and offers a readable no-repository state.
- [View partitions and layout](requirements/view-partitions-and-layout.md) — Repositories, Workspace and Commit graph can be shown or hidden independently, while the panes, pinned headers, divider, hover feedback, commit box sizing and progress indicator preserve context.
- [Changes, staging and discarding](requirements/changes-staging-and-discarding.md) — Changes appear in the three Code OSS groups with a remembered list/tree view and sort order; staging, discarding, ignore and folder behavior keep repository state honest.
- [Committing and AI commit messages](requirements/committing-and-ai-messages.md) — The commit box covers plain, staged, all, amend, sign-off, undo and rebase-abort variants, and AI message generation and settings stay reversible and configuration-driven.
- [Diffs and commit details](requirements/diffs-and-commit-details.md) — Diff tabs show the matching comparison for the repository they came from, and commit details present metadata and a foldable changed-file tree without disturbing the panel beneath.
- [Commit graph and history actions](requirements/commit-graph-and-history.md) — The graph shows topological branch history with Code OSS-style lanes, nodes, colors and badges, pages older commits, expands commit files inline and offers safe actions on past commits.
- [Branches, stashes and tags](requirements/branches-stashes-and-tags.md) — The Source Control menu exposes complete branch, checkout, stash and tag operations with lazy lists, confirmations, failure preservation and refresh.
- [Remote synchronization](requirements/remote-synchronization.md) — Fetch, Pull, Push, Sync and Publish Branch cover every remote variant, manage remotes and remote-tracking branches, and report success or failure without claiming a change that did not happen.
- [Menus and context menus](requirements/menus-and-context-menus.md) — Menus and context menus open by pointer and keyboard for the invoked object, offer only available commands, copy values reliably and dismiss one surface at a time.
- [Prompts and notifications](requirements/prompts-and-notifications.md) — Confirmations and forms share one accessible floating surface, and native Toasts report outcomes without shifting the panel or hiding the retaining state.
- [Live updates, refresh and logs](requirements/live-updates-refresh-and-logs.md) — Watching and scoped refreshes keep the visible repository current without losing graph position, and the output card exposes bounded private Git, AI and plugin logs.
- [Host trust and execution boundaries](requirements/host-trust-and-execution.md) — Git runs on the Host for a Session-scoped repository identity, with literal paths, symlink-safe filesystem targets, non-interactive bounded remotes and an unbroken local trust fence.
- [Installation and distribution](requirements/installation-and-distribution.md) — The published package loads without a compiler or development dependencies, carries user-facing docs and required notices, and leaves source, maps, tests and internal guides out of the package.
