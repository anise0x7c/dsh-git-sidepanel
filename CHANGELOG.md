# Changelog

All notable changes to `dsh-git-sidepanel`. The DSH compatibility statement
is the `engines.dsh` range in `package.json`.

## Unreleased

The panel can now work with several repositories below one Session directory
and has independently switchable view partitions. The branch toolbar's **More
actions...** menu starts with checked toggles for **Repositories**,
**Workspace** and **Commit graph** in that fixed order; toggling one keeps the
menu open, the defaults keep Repositories hidden, and the choices persist in the
profile's `views` record (a refused write keeps the local choice and shows a
notice). When shown, a collapsible, height-bounded Repositories list sits above
the Workspace and Commit graph panes with the repository count, keyboard-
switchable rows and the panel's shared compact-row typography and insets.
Repository rows omit the path and place an adaptive action immediately left of
the menu: it is hidden without a remote, a detached HEAD or an unborn branch,
runs Sync when the branch tracks an upstream, and runs Publish Branch otherwise.
Activating it on another row selects that repository first; the selected row
follows its live upstream and remote state after publishing or remote changes.
Nested repositories are indented beneath their nearest
enclosing repository by indentation alone; unselected rows show Code OSS's
repository icon, while submodules use its archive icon and linked worktrees its
worktree icon; the selected ordinary repository shows Code OSS's
selected-repository icon tinted with the business-primary color, while selected
submodules and worktrees keep their kind icon tinted. Discovery now reports the
kind of each repository. Parent rows also carry a disclosure
control that hides or shows their subtree by pointer, Enter or Space without
switching repositories; the disclosure exposes its expanded state to assistive
technology and keeps its state across refreshes, hiding Repositories, section
collapse and repository switches while the panel stays mounted. The list has a
small gap above its header and a divider below it. The Repositories partition stays mounted beneath
the commit details and output cards, which now cover it with the rest of the
panel content. Each row also carries a trailing actions menu and the
context-menu gesture with the Source Control operations for that repository
(without the Workspace-only View & Sort group or the Show Output row, which
remains in the toolbar menu); opening it on another
repository selects that repository first and opens the menu once its status is
ready, and a running write disables it. A Session directory that is not a
repository shows the count hint instead of the no-repository error when
descendants are found. The Host discovers repositories asynchronously by reading
only the filesystem: the containing repository may be above the Session
directory, work trees up to four levels below (including submodules and linked
worktrees) are included, symbolic links are not followed, hidden directories,
`.git` and `node_modules` are pruned, duplicate roots are removed and discovery
stops at 50 repositories or 5000 directories with a truncated flag. Every
repository-level operation, including status, history, references, diffs,
branches, remotes, changes, stash, tags, watching and commit-message generation,
now requires a Host-assigned `repoId` held in a bounded per-Session directory;
unknown, foreign or stale identities answer `repository-not-found` without a
path fallback, and browser-supplied root paths are ignored. A Session-scoped
`repository-sync-states` batch read carries only Host-assigned `repoId` values
and classifies each resolvable repository's adaptive row action, omitting stale
identities. The selected
repository drives the whole panel: switching or changing the discovery scope
closes transient surfaces, reloads status/history/references, keeps commit
message drafts per repository and drops late answers from the previous one;
writes in progress forbid switching. Diff tabs keep the repository they opened
from, clone returns the new identity and refreshes the list without switching,
and init selects the created repository.

## 1.6.0

A folder outside any Git repository can now become one from the panel's
no-repository state. **New Repository...** opens a minimal confirmation form for
only the initial branch and the object hash algorithm (SHA-1 by default, SHA-256
available). Confirming initializes only Git metadata in the Session working
directory: no starter files and no initial commit are created, so every existing
workspace file stays untouched and untracked. The chosen hash is passed
explicitly, so a Git configuration that defaults new repositories to another
format cannot override it. On success the panel switches to the new repository
and reports the branch. Existing repositories, invalid branch names and unknown
object hashes are refused without changing workspace files, and failures leave
the form open with its values.

## 1.5.2

The AI commit settings page is laid out and driven anew; what it stores and
what it sends are unchanged. The fields are grouped into the Host's settings
cards (what to write, the model), a field of a few members shows them all as a
segmented choice instead of a menu, and the chosen route's provider and model
sit side by side. The prompt preview now shows one block at a time through a
tab list the arrow keys walk, and sits beside the fields — staying in view
while they scroll — once the page is wide enough. Every field marks an unsaved
edit and offers to put its own default back into the draft; that control names
its field and leaves the focus on the field it changed. The save controls live
in one action bar that stays in reach while the page scrolls and reports the
form's state beside them, including why a save is unavailable; Ctrl/Cmd+S
saves from anywhere in the form, and Escape, the cancel control or leaving the
form drops a pending restore.

## 1.5.1

Repositories created with `extensions.objectFormat = sha256` now render their
commit graph. The history, reference, diff, stash and context-menu paths
accepted only 40-character SHA-1 object ids, so every row of such a repository
was dropped and the graph stayed empty; they now also accept the 64-character
SHA-256 ids Git writes. A Host test builds a SHA-256 repository and reads its
history, references, commit details and diff, and a client test keeps a
64-character commit id's mutating menu actions available.

## 1.5.0

DSH 0.3.0-rc.1 compatibility is verified, and the gaps that check exposed are
closed. "This session's model" now reaches the model the conversation actually
uses: the AI commit message's route reads the Session projection through
`getProjections`, the face 0.3.0 renamed, with the deprecated `snapshot` kept as
the fallback a 0.2.2 Host exposes. The read is now a method call on the service
— the previous code extracted `snapshot` and called it detached, which the
Host's Cordis proxy refuses, so the route logged a failure and every generation
used the profile default instead. That route is the change's one user-visible
effect: a message generated with the default "this session's model" choice now
answers from that model. The fake Host in the tests exposes class instances and
one projection face per run, so a detached read or the wrong face fails instead
of passing. The manifest declares `@deepseek-ai/dsh-client-ui-primitives` in
`dsh.client.external`, which makes DSH's module graph arrive that package row
before this plugin's factory; without it the guarded `require` could fall back
to the plain file glyph and the shared toast service without a trace, so the
build and the tooling gate now reject a client artifact whose host module the
manifest does not name. `pnpm verify:contract` also drives the AI commit
settings page: it supplies the settings domain's `configForms` service and
counts a warning from the bundle's own namespace as a failure, so a refused
`plugins.row.config` registration can no longer pass as a green run.

The change groups' file view and display order now live in the active profile
instead of the browser. The Workspace menu's **View & Sort** choices are
written to the `changes` section of the plugin's configuration through the
Host's settings mirror — the same form the component's settings page edits — so
a choice follows the profile across browsers and machines, and a profile that
refuses the write keeps it for the mounted panel only. The first opening after
this change imports the view and order an earlier release kept in browser
storage into a profile that records neither, and then drops those two browser
keys; nothing else reads or writes browser storage any more.

AI commit-message generation is configurable. The page of the plugin's
component on DSH's Plugins page — the one the component's name under
Components opens — now carries a settings form for the answer's language
(follow recent commits, Simplified Chinese or English), the model route (this
session's model, the profile default, or a provider and model picked from the
routes the Host advertises), the changes to describe (everything uncommitted
or staged changes only) and extra instructions appended to the model's
instructions. The page previews the prompt its current values produce — the
system instructions and the user message with placeholders, and no repository
content — and only **Save** writes the active profile; a saved change reaches
the next generation through a live configuration reference, so the plugin does
not restart, and **Restore defaults** drops the stored section. A refused save
keeps the user's edits, and a Host without a plugin settings form shows no page
and keeps the previous behavior: the Session's model route, the language of
recent commits, and every uncommitted change.

The Host half exports a schemastery `Config` for this, which makes
`@deepseek-ai/schemastery` the bundle's one runtime dependency; the package
manager installs it beside the plugin and neither artifact bundles its code.
Two Session-less RPC operations join the route: `ai-commit-prompt` for the
preview and `ai-commit-models` for the route list. Neither runs Git, reads a
repository or calls a model.

The panel's hooks are reorganized around shared primitives; no observable
behavior changes. `useScmActions` was a 982-line hook whose single function
returned 57 members and re-spelled "guard, close the menu, run, notify" about
twenty times: it is now a composer over `useScmLists`, `useScmCommands` and
`useScmDialog`, and every menu row runs one command by name through the shared
runner in `panel/commands/`. The command tables are shared with the commit graph
header's remote menu, so Fetch, Pull, Pull (Rebase), Push, Sync and Push Tags
send one request per command from either surface, and `useRemoteActions` is
split into its list cache, its read-then-act intents and its form. The eight
hand-written "is the panel mounted, is this answer still the newest" guards now
come from `panel/hooks/guards.ts` over the pure scopes of
`panel/async-guard.ts`, and the three output channels answer through one hook
call. The architecture gate gained `hook-guard`, `hook-size` and
`panel-assembly` rules that ratchet against `test/support/hook-baseline.ts`, so
a hook cannot grow past its recorded shape and a new one must fit the default
limits.

Every browser module that renders React is now TSX. The 28 client modules that
still built their elements with `createElement`/`h()` — the icons, the tab
titles, the diff panel, the panel chrome, the rows and menu popover, every view
and the native Toast host — are renamed to `.tsx` and written with JSX, and
`views/ScmToolbar.tsx` no longer mixes the two spellings. Rendered output is
unchanged: same elements, attributes, keys and child order. The Host half, the
shared wire module and the pure logic stay `.ts`, the bundle still lowers JSX
with the classic `React.createElement` transform, and the architecture gate
still recognises the two guarded host-primitive wrappers after the rename.

The browser stylesheet is now a set of CSS modules instead of nineteen
area-named sheets that shared the `dshgg-` prefix. The build scopes every local
class to its source path (`dshgg-commitCard_<hash>`) and keeps the historical
alias in the DOM, so a component's styles have one owning module and another
surface can no longer restyle its class by source order. Feature modules live
beside their components (`CommitBox`, `CommitDetails`, `OutputPanel`, `graph`,
`DiffPanel`); shared primitives live under `styles/` as foundation, controls,
chrome, menus, forms, states and overlays. The former `motion.css` rules moved
to the surfaces they animate, and the details/output card keeps one shared
surface module plus an output modifier. `scripts/css-modules.ts` compiles the
modules, `styles/index.ts` keeps the cascade order, and
`test/style-architecture.test.ts` rejects duplicate owners, unassembled or
orphaned stylesheets, unknown or unused classes, raw class names, global
escapes, `!important`, off-palette colors and bad keyframes. Visual behavior and
the `dshgg-` DOM aliases are unchanged; each styled element gains its scoped
class beside the alias.

Releases now run from the pushed tag. `vX.Y.Z` starts
`.github/workflows/release.yml`, which installs from the committed lockfile,
builds the ignored entries, runs `pnpm check`, and then creates the GitHub
Release from that version's changelog section — so the release page and the
changelog cannot disagree. A `vX.Y.Z-dev.N` tag is marked a pre-release;
re-running the workflow refreshes the body in place. The workflow stops when the
tag, `package.json`'s version and the `## X.Y.Z` heading disagree. Publishing
stays a local step: `pnpm publish` now rebuilds the entries through
`prepublishOnly`, and the workflow holds no registry credentials. The committed
lockfile also records the peer range widened in 1.4.1, so the frozen
installation matches `package.json` again.

## 1.4.1

Admit DSH 0.3.x. `engines.dsh` widens from `>=0.2.2-rc.5 <0.3.0-0` to
`>=0.2.2-rc.5 <0.4.0-0`, so a 0.3.0-alpha.1 Host installs and loads the bundle
instead of refusing it with `incompatible-version`. No runtime code changes:
the 0.3.0-alpha.1 delta (`v0.2.3-alpha.4` → `0.3.0-alpha.1`) changes Agent
creation, Session data and projections, the execution-host packages and
Computer Use, and the right-Sidebar, context-menu, shortcut and Toast
registries this bundle uses still admit it. The real installed-DSH contract
check passes against 0.3.0-alpha.1.

## 1.4.0

The Workspace section header's **More actions...** menu is now the complete
Source Control menu: View & Sort; Pull, Push, Clone..., Checkout to... and
Fetch; the Commit, Changes, Pull, Push, Branch, Remotes, Stash and Tags
submenus; and Show Output as its last row. The branch toolbar's own More
actions menu keeps only Show Output, and the empty state outside a repository
offers Clone... so the form stays reachable. The Commit submenu adds
staged-only, all, amend, signed-off and undo variants plus Abort Rebase;
Changes adds Stage All, Unstage All and Discard All; Pull, Push adds Sync,
Pull, Pull (Rebase), Pull from..., Push, Push to..., Fetch, Fetch (Prune) and
Fetch from All Remotes; Branch adds merge, rebase, create-from, rename, local
and remote deletion and publish; Stash adds push, apply, pop, drop and view;
Tags adds create, local and remote deletion and push. Checkout to... covers
local branches, remote-tracking branches, tags and a typed commit ref.
Clone... asks for a URL and a folder inside the Session
working directory without switching the panel's repository. The Workspace
menu's View & Sort choices sort changes by Name, Path or Status and remember
the order; every group and tree file follows it while folders keep name order.
The View & Sort group divides the view choices from the order choices with a
divider.
Menu lists load when the menu opens, unusable rows never run Git, the new
forms and confirmations use the shared floating surface, and the new operations
share the existing busy lock, Toast and refresh path. The Source Control menu
now uses the viewport height instead of a fixed cap and scrolls without showing
a scrollbar when its expanded submenus exceed it, while expanded groups sit on
a stronger dimmed inset surface that darkens again when nested. The Workspace
menu anchors to the viewport so a short Workspace pane cannot clip its lower
rows, and the menu and the commit graph's overflow menu share the same popup
treatment.
The graph overflow menu now keeps only Sync, Publish Branch and Refresh history;
Pull (Rebase) and remote configuration remain in the Source Control menu.
The per-state English and Chinese detail guides are removed from the repository
and the npm package; the README overview and the project spec now document
user-visible behavior.

## 1.3.1

The Git panel now owns its menus, operation prompts and details/output card in
one set of explicit transitions. A remote-list read superseded by another
prompt, Show Output or a repository change can no longer bring back the old
form, show its late failure, or start a publish. Browser JSX uses the existing
Host-provided React without adding a loader dependency.

The output card gains a third **Plugin** tab, and the plugin stops swallowing
failures. Every guard-stage refusal that used to be answered with a generic
403 and no trace now writes one row to the plugin channel: a Host or Origin
header that cannot be parsed, a Host Connection admission step that throws, a
body that is oversized, malformed or not a JSON object, a Session whose working
directory cannot be resolved, and an operation that fails unexpectedly out of
`dispatch`; a failure the plugin itself named is answered to the browser instead,
so a broken workspace cannot fill the channel with one repeated poll failure.
The watch registry joins it: a watcher that cannot start, a watcher error that
arrives long after the request which opened it, and a repository whose Git
metadata directory cannot be read now say why live updates fell back to the
periodic check. Commit-message generation records a Session or default model
route that could not be read, a staged diff that had to fall back to the
worktree side, an unreadable recent-history read, and how many files the prompt
could not read. In the browser, a failed live-update subscription, a rejected
`unwatch`, an unreadable graph-reference refresh, an unbindable context-menu
hook, an unreadable remembered change view, a failed clipboard copy and a
non-JSON Host response now warn in the console instead of disappearing.

The Plugin tab opens with the loaded instance's start row, so a reload is visible, and
Clear leaves it empty until the next failure. The plugin channel is the one
channel that also records work with no Session:
its unowned rows are readable from every panel, because a refused request or a
failed discovery has no panel of its own, while a row tagged with a Session
stays private to that Session. Wire statuses and error codes are unchanged; the
channel list `output` and `clear-output` accept now includes `plugin`, and the
400 for an unknown channel names it. Each channel keeps its own rows, cursor,
retention bound and Clear.

Failure classification now separates a negative answer from a failure.
`show-ref --verify --quiet`, `rev-parse --verify --quiet` and
`symbolic-ref --quiet` exit 1 to mean "no such ref", "no commit yet" and
"detached HEAD", and `rev-parse --show-toplevel` reports a directory outside a
work tree or a bare repository with its own fatal message; everything else —
Git missing from PATH or not executable, a timed-out command, a working tree
Git refuses to trust — surfaces as `git-unavailable` or `git-command-failed`
with Git's own message instead of being answered as "not a repository", 404
"No local branch", "no upstream" or "no commit yet". Status, checkout, pull,
push, sync and publish therefore explain what Git actually refused to do, while
genuine negative answers keep their existing behavior and codes.

## 1.3.0

On the 0.2.2 line the Host ignores a route's `auth: 'required'` and dispatches
directly to the handler without admitting an owner Peer. Both routes now apply
that Host's own Connection admission after the local trust fence: when the Host
passes no Peer, they call `connection.requestRejection`, or `connection.admit`
when the 0.2.2 build exposes only the newer entry point, and answer its 401,
403 or 503 with the usual refusal envelope before reading the body or running
Git. A 0.2.3-or-newer Host still admits before the handler and is never asked
twice, and a composition without Connection keeps the fence-only gate.

The branch toolbar's **More actions...** menu now lists only **Show Output**;
the refresh control beside it is the one way to re-read the repository summary
and commit history. The menu and the command still work when no repository is
resolved, and the command stays available while a Git operation runs.

The npm package no longer publishes the `src/` tree. Each generated source map
already embeds the TypeScript sources it came from, so the duplicate tree was
dead weight: the tarball drops from 1.08 MB in 140 files to 911 KB in 20, and
debugging still resolves the original sources. The published runtime files —
both entries and their maps, `cordis.patch.yml`, `icon.svg` and `locale/*.json`
— plus the READMEs, their `assets/` images and the `docs/` guides stay as they
were.

## 1.2.0

The branch toolbar's **More actions...** menu now offers **Show Output**, which
opens one card with **Git** and **AI Commit** tabs. The Git tab lists the Host's
bounded Git log — each command with its finish time, duration and, on failure,
exit code and Git's first error line, plus repository scan notes. The AI tab
lists each commit-message generation's model route, prompt shape, timings and
failure code. Command stdout, diffs, prompts, generated messages and other
Sessions' rows never appear. Refresh and Clear act on the visible tab, each
channel keeps its rows and cursor, the last tab is remembered, and dropped
rows are reported; the AI tab has its own empty state. Opening the log closes
commit details, and opening details closes the log. The toolbar menu now opens
without a resolved repository, so the log stays reachable.

The Workspace view menu remembers the chosen list or tree view across panel
reopens and page reloads through browser storage; a first opening or a page
without usable storage falls back to the flat list.

The commit box gains a one-click **AI commit message** control. It asks the
Session's model to summarize the uncommitted changes in the language of the
repository's recent subjects, carrying changed paths, capped diff hunks and up
to ten recent subjects while leaving credential-looking paths out. The box
stays editable during generation; an answer fills it only while it still holds
the starting text, a typed message wins, a late answer after a commit is
discarded, and a successful answer offers an undo Toast. The control reports
progress through `aria-busy` and a live region and keeps its sparkle floating
up and down while it waits, stilled under reduced motion. Missing model
routes, a clean workspace, no readable change, empty answers, token-limit
stops and the 60-second timeout report localized failures without changing the
box. Model services are read per request, so a profile without a model backend
keeps the rest of Git working.

The plugin now declares Node ≥ 24.21.0 instead of ≥ 22, the runtime every
supported Host runs: the 0.2.2 line bundles Node 24.21.0 and the 0.2.3 line
24.22.3. CI runs on Node 24 and 26 instead of 22 and 24.

The generated `index.js` and `client.js` bundles and their maps are no longer
tracked in Git. A source checkout must run `pnpm build` before it can be
installed; the published package still ships the built files.

Thanks to @lyw123www: the original AI commit message implementation enters this
release as `ad60c81`, with its author and author date preserved, and the report
that the chosen file view was not remembered shaped the view memory above.

## 1.1.0

The Workspace and commit graph section headers now label their ellipsis button
**More actions...** instead of **Change view** and **Remote actions**. The commit
graph's overflow menu also lists **Refresh history**, and the graph header no
longer opens a right-click menu, so that command now lives only in the overflow
menu. The Workspace menu keeps **View as List** and **View as Tree** in a
**Change view** submenu instead of listing them as top-level rows. Menu commands
that cannot run now dim to the host menu's 40% opacity with a not-allowed
pointer, instead of looking enabled.

The branch toolbar now has its own **More actions...** menu, starting with
**Refresh**. It shares its trigger, popup, rows and dismissal with the commit
graph and Workspace overflow menus, so all three open, close and align the same
way; the existing menus keep their behavior.

Special-reference badges now take the icon of the reference family instead of
the role that re-bound them. The base branch is always a remote-tracking branch
(for example `origin/main`), but the live refresh rebuilt it as an ordinary
branch, so its orange badge showed the branch icon instead of the cloud. The
same binding gave a local upstream (`branch.<name>.remote = .`) the cloud icon
instead of the branch icon. Both now read the full ref name, as Code OSS's Git
extension does; ordinary branches, tags and every other badge are unchanged.

The client bundle now declares `react` as `^18.2.0 || ^19.3.1` and compiles
against `@types/react` 19.3. A 0.2.2 Host seeds React 18.3 in its module table
and a 0.2.3 Host seeds React 19.3, and the bundle ships no React of its own, so
one source has to serve both; compiling against the newer line keeps a
React 19-only API from slipping in unnoticed. `inert` now carries the value
each line honours — a boolean from React 19 on, the empty string React 18
writes — because React 19 reads an empty string as false while React 18 drops
a boolean, so the details card and a folded section stay unreachable on either
Host. No runtime dependency was added and no Host restart is needed.

Development toolchain: `@types/node` moves to 22.20.7, still on the Node 22 line
`engines.node` promises, and the local `react` resolution follows the 19.3.1
line. `@biomejs/biome` moves to 2.6.9, the newest patch outside pnpm's 24-hour
window, and its config schema migrates with it. 2.6.9 reads `svg:first-child`
and plain `svg` as one target for `noDescendingSpecificity`, so it reports two
rules that cannot match the same element: the diff gutters now order their
`:first-child` rules after the base rules, and the branch chip icon keeps a
suppression comment because its rule belongs beside the chip. `pnpm` moves to
12.26.0 and both READMEs follow the pin. No release-age exclusion was added.

## 1.0.3

The DSH range is now `>=0.2.2-rc.5 <0.3.0-0` instead of `>=0.2.3-0`. 0.2.2-rc.5
is the current stable line and already provides every client service, Slot seat
and module-table seed this bundle uses, so the route-admission difference alone
did not justify rejecting it. A 0.2.2 Host ignores the routes' `auth: 'required'`
field and dispatches straight to the handler, so there the plugin's own trust
fence — bundle header, unproxied loopback socket and Host header, same-origin
browser markers — is the only gate; 0.2.3 and newer still apply their own
owner-Peer admission before it. The optional primitives peer range follows the
same line.

## 1.0.2

The right Sidebar tab kinds now carry the package id (`dsh-git-sidepanel` and
`dsh-git-sidepanel-diff`) instead of the bare `git` and `git-diff`. A kind is a
registry-wide key that admits one tab type per priority band, and every sidebar
plugin registers at the `extension` band, so the bare key made this plugin and
any other Git sidebar mutually exclusive: whichever loaded second failed to
register its type. dsh-better-sidebar, which registers `git` for its Changes tab,
is one such panel and reported `sidebarRight: tab kind "git" is already
registered (extension)` on load. With the namespaced kinds both panels load. The
tab ids are unchanged; a Sidebar layout saved before this update may still name
the old kinds in its stored tab entry until that tab is reopened.

## 1.0.1

The plugin now requires DSH `>=0.2.3-0 <0.3.0-0` instead of `>=0.2.2-rc.1`: every
supported Host applies route admission itself, so no supported version can reach
the Host routes without an owner Peer. Both routes also declare `auth: 'required'`
explicitly rather than relying on the Host's default policy, and the README notes
the new range.

The README now opens with a concise overview and real screenshots of the panel,
and a Chinese README (`README.zh.md`) mirrors it. Both end with the official
powered-by-dsh badge, and the documentation screenshots ship with the package.
No plugin behavior changed.

## 1.0.0

First stable release: the panel's visible behavior, its loader exports and its
Host routes now count as the stable interface, and later versions keep them
compatible within SemVer. Changes since 0.13.1:

The second hover layer inside a row or a section header now uses one geometry
everywhere: its control fills the surface height and the layer sits 2px inside
the control, so it keeps 2px from the surface's top and bottom and its corners
take the surface's radius minus that inset. Adjacent layers keep 4px between
them, and a row action's 22px hit box is unchanged.

The Workspace header now has a view menu that switches how its change groups
show files:

- The ellipsis button at the end of the Workspace header opens a menu with
  **View as List** and **View as Tree**, drawn like the commit graph header's
  remote overflow menu. The view in effect carries a check mark; the list stays
  the default the panel opens with, and both views stay selectable while a Git
  operation runs.
- **View as Tree** draws each group as the folder tree the commit details card
  already uses: folder rows with expansion arrows, unbranched chains joined by
  `/`, subfolders before files. Folders start expanded and toggle only their own
  group's subtree, so a folder shared by two groups collapses independently.
- The chosen view and the collapsed folders survive status refreshes, section
  collapsing and opening and closing a commit's details, and reset when the tab
  closes. Switching views runs no Git command, keeps every group's files and
  count, and opens no diff.

The panel body now groups the working-tree lists under one Workspace section:

- The panel shows exactly two top-level sections, **Workspace** above
  **Commit graph**. Merge changes, staged changes and changes not yet staged are
  nested collapsible groups inside Workspace, keeping their file counts, bulk
  actions and context menus; the clean-workspace text now lives inside
  Workspace too.
- Collapsing Workspace folds its pane to that header; collapsing every nested
  group folds it to the Workspace header plus the group headers and gives the
  room to the graph as before. Expanding either restores the split ratio and
  the group open states. The divider stays visible and inert while the pane is
  folded.
- The Workspace header pins at the pane's top edge and the group in view pins
  directly below it, so both stay visible while the group's rows scroll. Nested
  group headers and their rows are indented one level inside the Workspace
  body.
- The split divider's accessible name now describes resizing the Workspace and
  the commit graph, and the commit graph header is titled "Commit graph".

The change lists and the commit graph now share one row style:

- Changed-file rows, commit-details folder rows, commit rows and the files
  listed under an expanded commit all use one compact 22-pixel row with the
  same padding, gap, corner radius, hover surface and focus ring. The change
  lists no longer use a taller 28-pixel row, so the Changes and Commit Graph
  sections line up; the graph keeps its cell, badges, colors and lane geometry.

The branch toolbar now shows that the panel is working:

- While the panel loads on open, refreshes, loads earlier commits or runs a Git
  operation, a thin indeterminate bar sweeps along the toolbar's bottom edge. It
  shows immediately and stays for at least half a second, so a quick read does
  not flash it; work that starts during that hold keeps it continuous. It takes
  no layout height and accepts no pointer input, and with reduced motion it
  stays still as a static line.

Collapsing a section no longer leaves its pane at full height:

- A pane whose sections are all collapsed keeps only their headers. Collapsing
  the commit graph leaves its header resting at the bottom edge of the panel
  and gives the room to the change list; collapsing every change group gives
  the room to the graph. A clean workspace renders no group, so its pane keeps
  its share.
- A folding pane animates to and from its header height instead of jumping, and
  its section body stays mounted until the shrinking pane has clipped it, so
  the graph slides down to the bottom edge rather than blinking out.
- The divider stays visible while a pane is collapsed but is inert: it keeps
  its hairline, shows no hover highlight, accepts no drag, takes no keyboard
  focus and changes no ratio. Expanding a section animates the previous ratio
  back and makes the divider operable again. Reduced motion takes the new
  height at once.

Remote branch actions now live with the commit graph, following Code OSS's
Source Control Graph:

- Fetch, Pull and Push appear as icon controls in the commit graph's section
  header, before its overflow ellipsis. Fetch works with a detached or unborn
  `HEAD`; Pull and Push need an upstream; all are disabled while another Git
  operation runs.
- The remote overflow menu moved out of the branch toolbar into that section
  header. It no longer repeats Fetch, Pull and Push; it offers Pull (Rebase),
  Sync, Publish Branch when the branch has no upstream, and the Remote group.
- The graph header controls highlight individually on hover instead of the
  whole header row, and their icons are larger.
- Fetch is labelled "Fetch from every remote" (从所有远程库中抓取) and uses a
  dashed twin-tail arrow, so it stays distinguishable from Pull.
- The branch toolbar keeps only the branch chip and the refresh control; its
  cloud remote-status control was removed, with Sync and Publish Branch still
  reachable from the graph header's overflow menu.

Every success and failure notice now renders through DSH's native Toast instead
of a private inline banner:

- Successes keep the host Toast's native check icon; failures use the host's
  warning icon and a longer hold, so the message type reads at a glance.
- Retryable status, history, commit-details and diff failures attach a
  localized retry action to the notice; the graph, commit-details and diff
  panes keep a compact retry state after it fades.
- Open remote and reference forms stay open with their entered values while the
  failure shows as a notice.
- The inline `Banner` component and its styles are removed. When the native
  Toast component is unavailable the plugin falls back to the shared
  `contextMenus.notify` service without an icon.

The commit graph's style is now its own rather than a literal Code OSS copy:

- Every graph color is restyled within its hue family: new lines rotate through
  gold, crimson, copper, emerald and violet, and the checked-out-branch blue,
  upstream purple and base-branch orange get their own values. Each color keeps
  at least a 2:1 contrast ratio against the panel background in both themes, so
  lines and badge lettering stay readable.
- The lane-shift S-turn stays Code OSS's 5-pixel radius. Tighter variants (4.5
  and 3 pixels) were tried and dropped because at the graph's 22px rows the
  difference was not noticeable. Row height, lane pitch, node shapes, joins and
  merge launches are unchanged.

Repository housekeeping puts every project temporary folder in one ignored root:

- `.cache/` and `.preview/` moved to `.temp/cache/` and `.temp/preview/`;
  `.gitignore` now ignores `.temp/` and no longer carries the obsolete
  `.tmp-test*/` rule. `node_modules/` stays where the package manager puts it.
- The sandboxed-install command points `XDG_RUNTIME_DIR` at
  `.temp/cache/runtime`; new scratch output always goes under `.temp/`.

Documentation now calls the upstream editor Code OSS rather than VS Code, and
the project keeps its records in one place:

- Source comments, the guides, the architecture notes and the behavior
  specification use Code OSS; identifiers that Git or the upstream project
  define, such as `vscode-merge-base`, `microsoft/vscode` and `.vscode/`, stay
  unchanged.
- The changelog lives at the repository root again. The historical Chinese
  refactor and maintenance records are removed; their durable rules live in the
  guides and the development-workflow specification.

The repository now states its licensing and third-party provenance in one
place:

- `THIRD-PARTY-NOTICES.md` records the Code OSS (MIT) material the commit graph
  ports, the test-only oracle transcription, the codicon designs the inline
  icons follow (no upstream font or assets are shipped), and what is not
  distributed: React, the host UI primitives and the build dependencies.
- The derived source files keep Microsoft's copyright line and point at the
  notice, which now ships with the plugin's file set together with `LICENSE`.

The architecture guide now matches the implementation:

- Live updates: a reference move re-reads the graph references and reloads the
  newest history page only when the checked-out commit is not among the loaded
  rows; `history` accepts a page offset rather than returning one.
- The health route also accepts `HEAD`; the trust fence names the two forwarding
  headers it rejects; the commit split button's primary action can become Sync.
- The directory and dependency maps list `commit-mode.ts`, the assets
  declaration, the hook/view families and the Host `errors` edges; the loader
  contract describes the one host external, the failure-detail fallback and the
  factory's guarded host reads.

Hover feedback now comes in two layers, a block and the control under the
pointer:

- A section header and a changed-file row keep their whole-block hover
  highlight, and a control inside them adds its own highlight while the pointer
  rests on it: a group's bulk actions, a file row's stage, unstage and discard
  buttons, and the commit graph header's remote controls. A section's toggle
  spans most of the header, so it keeps only the header highlight instead of a
  second layer. The commit graph header no longer highlights only its controls,
  so it behaves like every other section header.
- Every icon button now has a hover layer of its own, including the toolbar's
  refresh control and the controls in the commit details and diff tab headers.
- Both layers come from the Host's half-transparent interactive hover token, so
  the control area reads deeper than the block beneath it. A disabled control
  shows no layer of its own, and the note rows that accept no pointer input,
  such as the loading, empty and failed states, show no hover at all.

## 0.13.1

Commit details now show in file tree which can be collapsed

## 0.13.0

Commits now expand inline to list the files they changed, a new commit-details
card shows a commit above the still-mounted panel, and every file list matches
the host explorer's file-type icons and Code OSS's right-aligned status letters:

- Activating a commit row in the graph now expands the commit's changed files
  inline below it, as Code OSS's Source Control Graph does: 22px file rows with
  an icon, the name, the dimmed directory and the status letter, the commit's
  outgoing lanes running through them (its own lane three pixels wide from the
  commit's node down), several
  commits expandable at once, and inline loading, empty, failure/retry and
  capped-list rows.
- Files listed under an expanded commit now carry the Web application's
  file-type icon for their path (the per-type glyph and color its file explorer
  uses), falling back to the plugin's plain document icon when the application
  provides no such icon set.
- The merge-conflicts, staged and changes lists now show the same per-type file
  icon before each file's name, so every flat file-row list in the panel matches
  the host's explorer; the plain document icon remains the fallback when the
  host provides no file-type icon set.
- A commit's details view now shows the same per-type file icon before each
  changed file's name, with the plain document icon as the fallback when the
  host provides no file-type icon set.
- The merge-conflicts, staged and changes lists and the commit-details file
  list now put each file's status letter at the row's end in that status's
  color, matching the files listed under an expanded commit; file icons,
  names, dimmed directories, rename arrows and hover actions keep their
  places.
- The commit-details view now opens from a new first commit-menu action,
  **View Details** (查看详情), which stays available while another operation
  runs; a stale target is reported instead of opening an empty view.
- The commit-details view now opens as a bordered, frosted card above the
  still-mounted change list, graph and commit box, using the same theme-derived
  translucency and backdrop blur as the bottom operation prompt with a solid
  fallback where filtering is unavailable, so sliding it back out reveals that
  content instead of leaving a blank pane. Escape closes the card through the
  same transition while no operation prompt or branch menu owns it.
- The bottom operation prompt now rises from the pane's bottom edge when it
  opens and lowers out of view before it is removed, and the commit-details
  view slides in from the right edge and slides back out before the change
  list returns. Both respect reduced motion. The prompt's motion box clips the
  card itself, so its travel never scrolls the pane or shifts its content.
- This is a browser-only change; refresh the existing Web page to load the
  rebuilt client artifact. No Host restart is required.

## 0.12.1

The refactoring rounds since 0.12.0 now pass the stricter TypeScript rules
without relaxing them, and their maintenance fixes ship together:

- Adapted source, contract tooling and test fixtures to the existing strict
  TypeScript checks, including unchecked indexed access and exact optional
  properties, without relaxing compiler settings or changing plugin behavior.
- File actions use literal Git paths, protect direct previews and untracked
  deletion from linked targets, and recheck untracked classification before
  accessing the filesystem. Valid double-dot-prefixed names remain usable;
  cross-drive relative-path results are rejected.
- Overlapping status refreshes retain a serialized follow-up read. Cancelled,
  superseded or disposed watch setup cannot reopen resources after its lifetime.
- Extracted change-group rules, graph artwork/row presentation, Host validation
  and mutation boundaries; consolidated menu commands and path-copy actions, and
  made clipboard/UI-test cleanup reliable on failure.
- Split the 1,400-line stylesheet into per-area files assembled by one ordered
  module. Every selector and declaration is unchanged; only two obsolete lint
  suppression comments disappear, so panel styling, theme tokens and the
  commit-graph palette are identical.
- The read-only maintenance gate now checks unused declarations and runtime
  architecture boundaries, cycles and unreachable executable production modules.
  No dependencies, public routes or loader contracts changed. See the maintenance
  audit for remaining trust boundaries and follow-up debt.
- This maintenance work changes both runtime halves; rebuild and restart the
  Host, then refresh the existing Web page to verify the new artifacts.

## 0.12.0

Operation notices and prompts now use DSH's shared host presentation instead of
the panel's own strip and shrinking forms:

- Existing commit, ignore and reference-operation success notices now use DSH's
  shared Toast instead of a private green strip. Stale-target and busy menu
  feedback uses the same host notification surface without success styling.
  The host owns placement and
  dismissal; notices no longer shift the change list or graph. Git errors and
  confirmations are unchanged, and missing or failing host notifications do not
  interrupt repository operations or refreshes.
- Discard, stage-all-and-commit and reference-operation prompts now share a
  rounded native-themed frosted floating panel instead of shrinking the change
  list and graph. Long text and action labels wrap, taller forms scroll above a
  separate action footer, and operation failures remain inside the open form.
- Plain confirmations start on Cancel and accept idle Escape. Prompts replace
  one another rather than stacking; pending forms prevent cancellation and
  duplicate submission. Git operations and host context menus are unchanged.
- This is a browser-only change; no Host restart is required.

## 0.11.0

The context menus now follow Code OSS's action structure and continue to use
DSH's native shared menu presentation, including nested branch submenus:

- Working-change files can be added to the repository-root `.gitignore` with an
  escaped, root-anchored literal rule, without deleting, staging or duplicating
  an identical entry.
- Commit rows offer local-branch checkout, detached checkout, branch creation
  at the selected commit, confirmed non-current branch deletion, lightweight or
  annotated tag creation, and the renamed full-hash and subject-line copies.
- Branch and tag names are entered in host-themed panel dialogs; empty names do
  not run Git, and failed creations keep the entered text and logical focus.
  Creation inputs receive focus, deletion starts on Cancel, idle Escape cancels,
  and closing restores the originating row. Tag annotations accept ordinary
  Enter for a newline and use the button or Ctrl/Cmd+Enter to submit.
- Ignore targets must be regular files, so a symbolic-link `.gitignore` is
  refused rather than allowing its external target to be changed; the append
  uses one no-follow descriptor for reading and writing. Success distinguishes
  untracked files from tracked files, which remain tracked. Reference mutations
  share the panel's busy, failure and refresh paths and refresh the lazy branch
  list on success.
- The Host changed for the guarded reference and ignore writes, so a Host
  restart is needed after installing them.
- Tests: 363 (was 343), covering escaped ignore rules and unsafe ignore targets,
  real checkout, branch, tag and deletion behavior with their refusals, the
  nested native menu resolution, and dialog focus and multiline tag entry.

## 0.10.0

The panel now notices repository changes made outside DSH within about two
seconds, instead of waiting for a manual refresh or the old fixed poll:

- The Host watches every repository a panel uses — the working tree, the index,
  `HEAD`, loose and packed refs, tags, remote-tracking refs and the branch
  configuration — and coalesces a burst of filesystem events into one update.
  Panels of the same repository share the watchers. A repository stops being
  watched when its last panel closes, its Session moves to another repository,
  or the plugin unloads; a panel that stops polling also lapses, so a closed tab
  cannot keep the Host watching.
- A working-tree or index change refreshes the repository summary and change
  list only. The loaded graph pages, its scroll position and the selected commit
  stay as they were.
- A `HEAD` or reference change also re-reads the checked-out, upstream and base
  references. The already loaded rows re-color and their badges move to the
  current targets in place, without returning the graph to its first page; a
  detached `HEAD` demotes the previous checked-out badge back to an ordinary
  branch. The newest page is reloaded only when the checked-out commit is not
  among the loaded rows.
- The periodic status check remains as the fallback where the Host cannot watch
  the files, and a watcher failure is not shown as an error.
- This changes when existing reads run, not what they read: no staging, commit,
  checkout, diff, paging or graph-drawing rule changed, and there are no Git
  hooks, no shell, no new route and no trust-fence change.
- Tests: 343 (was 293), covering watch-event classification, real filesystem
  updates for edits, staging, commits, fetches, branch switches and detached
  checkouts, the subscription lifetime and burst coalescing, reference-only
  graph re-coloring, scoped refreshes, the fallback poll, and the artifact
  contract.
- The Host half changed, so a Host restart is needed after installing.

## 0.9.1

Commit graph lines no longer break where two rows meet:

- A lane that continues from one commit row into the next is drawn as one
  stroke. The whole graph's lines now live in a single layer with one path per
  color, instead of a separate clipped cell per row, so the browser rasterizes
  a lane that crosses a row edge once and no seam can appear between the two
  rows.
- The break showed up whenever row edges did not line up with device pixels — a
  page zoom of 125%, for example — as a one-pixel lighter spot in every lane that
  crossed the boundary.
- Each row keeps its node and its graph width, so the text still starts after
  the row's own cell, and the node gap still closes while a row is hovered: the
  gap belongs to the layer now, so the section tracks the hovered row and passes
  it to the layer's mask.
- Lane positions, row height, curve geometry, node shapes, node gaps, colors and
  the per-row cell width are unchanged, and each row's paths still match Code OSS's geometry exactly.
- Tests: 293 (was 282), covering the layer's per-color paths and offsets, the
  node gaps in layer coordinates, the row cells holding only their node, and the
  hovered row closing its gap.
- This is a browser-only change: no Host restart is needed.

## 0.9.0

The commit message box now takes the height its message needs:

- The box starts one line high instead of three, so an empty or one-line message
  leaves the space to the change list and the graph.
- Typing grows it by one line for every line the message wraps onto, and deleting
  text shrinks it back, down to a single line.
- It stops at ten lines: a longer message scrolls inside the box instead of
  pushing the rest of the panel out.
- A message that rewraps because the Sidebar or the window became narrower is
  re-measured without waiting for the next keystroke.
- The manual resize handle is gone: the content decides the height, and a
  dragged height would contradict the ten-line limit.

Tests: 282 (was 273), covering the height rule, the measuring pass and its width
watcher, and the one-row message box.
This is a browser-only change: no Host restart is needed.

## 0.8.2

Pinned section headers now cover the pane's top edge completely:

- The resting inset above the first section now belongs to the section instead
  of the scroll frame. A pinned header reaches the very top edge of the pane, so
  no sliver of a row can show in the strip above it.
- Tests stay at 273; the stylesheet assertions now cover the scroll-frame and
  first-section geometry.
- This is a browser-only change: no Host restart is needed.

## 0.8.1

Pinned section headers keep their hover highlight:

- The opaque surface that hides the rows beneath a pinned header now sits on
  the header itself, with the host hover highlight painted above it, so section
  headers highlight on hover again — inside their rounded corners — while the
  rows stay hidden. Pinning and the single-pinned-header rule are unchanged.
- Tests stay at 273; the stylesheet assertions were updated to the new surface
  and hover arrangement.
- This is a browser-only change: no Host restart is needed.

## 0.8.0

Section headers now stay pinned to their pane's top edge while their group or
the commit graph scrolls, and only the nearest header is stuck at a time.

Pinned section headers:

- Each change-group and commit-graph header now stays pinned to the top edge of
  its scrolling pane while its own section still reaches into the pane, with the
  host surface masking the rows that scroll beneath it. The next section's
  header takes the top edge as the previous section leaves, so only one header
  is pinned at a time, and the pinned header's toggle, count and context menu
  keep working.
- Tests: 273 (was 272), covering the sticky and masking rules in the served
  stylesheet and the per-section header containment the single-header rule
  depends on.
- This is a browser-only change: no Host restart is needed.

## 0.7.0

The commit graph now pages backwards through history, and the changes and graph
scroll in independent resizable panes.

Paged commit graph:

- The commit graph no longer stops at the 60 newest commits. Reaching the end
  of the graph pane appends the next page of earlier commits below the loaded
  rows, and the end of the list offers a "Load earlier commits" control as the
  keyboard path. The loaded rows keep their place and scroll position, lines
  that ended at the old bottom connect to their commits, and the graph offers no
  further page once the oldest commit arrives. A failed page keeps the loaded
  rows and offers retry; refresh, including after a commit or a branch switch,
  starts over from the newest page.
- Host: the `history` operation takes an `offset` and reports whether older
  commits remain, so each page is one bounded Git read and the browser never
  receives unbounded history. An invalid offset is refused as a bad request.
- Tests: 272 (was 264), adding Host offset paging over a 61-commit fixture,
  pure near-end units, and rendered-panel checks for scroll loading, the manual
  control, a failed page's retry and a refresh back to the first page.
- This change touches the Host half: restart the Host together with the page
  reload so the new `history` value is served.

Resizable change and graph panes, plus panel detail polish:

- The change groups and the commit graph now scroll in two independent panes,
  split by a divider that can be dragged. Both panes keep a 20% minimum height,
  the divider is a keyboard focus stop (Arrow keys 5%, Page keys 10%, Home/End
  for the limits), and opening a commit's details and returning restores the
  chosen ratio.
- Divider hairlines use the host's standard divider color, and section header
  titles take the host's 14px strong step with a heavier weight.
- The toolbar and diff header's 38px heights now include their hairlines, so
  their rules meet the conversation header's rule at the same 76px instead of
  sitting one pixel low.
- The clean-workspace state is text only; the green check icon is gone.
- Tests: 264 (was 253), adding pure split-ratio units, rendered-panel checks for
  independent panes, pointer/keyboard resizing, the commit-detail round trip,
  the text-only clean state, and the theme/type assertions.
- This is a browser-only change: no Host restart is needed.

Development toolchain:

- pnpm is pinned to 12.21.0 (was 11.28.5). The lockfile now records the pinned
  package manager under `packageManagerDependencies`, and
  `pnpm install --frozen-lockfile` passes with pnpm 12.
- `@biomejs/biome` stays on 2.6.7. pnpm 12 holds back releases younger than its
  24-hour `minimumReleaseAge` window; rather than excluding a fresh patch from
  that gate, the toolchain waits the window out and upgrades later.
  `@types/node` 22.20.5, `@types/react` 18.3.31, esbuild 0.28.2, tsx 4.23.15
  and TypeScript 5.9.3 are already the newest versions within their pinned
  major ranges. Major upgrades for `@types/node` (26), `@types/react` (19) and
  TypeScript (7) were checked but left out of this change.
- No runtime dependencies; no Host restart is needed.

Code OSS commit graph (breaking change to the graph's look and the `history`
wire value). The commit graph is now a port of Code OSS's Source Control Graph:

- History is listed in `--topo-order` with full decorations
  (`refs/heads/…`, `refs/remotes/…`, `tag: refs/tags/…`), and `history`
  additionally returns `references` — the checked-out branch (or detached
  commit), its upstream, and its base branch (configured
  `branch.<name>.vscode-merge-base`, otherwise the default remote's `HEAD`).
  Nothing is written to the repository configuration.
- Layout follows Code OSS's swimlanes: a node takes the leftmost line heading for
  it, further lines join it on its row, every extra merge parent opens a line at
  the right end, and lines right of an ended line shift left. The previous
  vacancy-preserving lane allocator and conflict-avoiding coloring are gone.
  One deliberate fix: a root commit no longer cuts the other lines.
- Drawing uses Code OSS's geometry and path commands (22px rows, 11px lanes,
  1px round-capped strokes, 11px quarter turns, 5px S-shifts), Code OSS's node
  shapes (dot, merge ring, checked-out ring) with masked gaps that close on
  hover, and Code OSS's palette: `#FFB000`, `#DC267F`, `#994F00`, `#40B0A6`,
  `#B66DFF` in rotation, blue/purple/orange for checked-out/upstream/base.
- Rows show the subject (bold on the checked-out commit) and dimmed author,
  then Code OSS's colored reference badges with target/branch/cloud/tag icons
  grouped by color and kind. Short ID, relative time and every reference moved
  into the tooltip; the narrow-row container queries are gone.
- Tests: an equivalence test compares the port with a literal transcription of
  Code OSS's algorithm on 200 random histories; new Host parser and end-to-end
  tests cover topological order and the reference resolution.
- The Host must be restarted to serve the new `history` value; until then the
  browser falls back to rotation colors and short decorations.

Maintenance workflow and behavior-preserving TypeScript migration:

- Host, browser, development scripts, regression tests and test support are
  checked TypeScript. Shared erased DTOs connect RPC operation/result types;
  local structural interfaces document the DSH services actually consumed.
- Both `index.js` and `client.js`, plus their embedded-source maps, are generated
  and committed. A prepared directory remains compiler-free and has zero runtime
  dependencies. Host source changes now require both rebuilding and restarting
  the Host; this work does not restart it automatically.
- pnpm 11.28.5 and its lockfile replace npm. Biome owns source formatting,
  import organization and lint checks. `pnpm check` is a read-only quality gate
  for strict types, conventions, regressions and artifact freshness; CI runs it
  on Node 22 and 24 after a frozen installation.
- Cleaned duplicated Slot/optional-service registration and panel/diff caller
  wiring. Styles now follow the existing side-effect-free factory contract:
  install through a scoped effect, share across overlapping lifetimes, refresh
  on replacement and release only owned resources.
- Tests: 251 passing (208 retained plus 43 new boundary, distribution and
  registration/lifetime regressions), with additional compile-only RPC assertions.
- Git panel behavior, guarded route contracts, keyboard actions, locale copy,
  graph geometry and DSH compatibility range remain unchanged.

## 0.6.0

Flat change lists. The staging area and a commit's changed files are now one
single-layer, path-sorted list instead of a folder tree:

- Each changed file occupies one row; folder rows and their collapse state are
  gone. The row keeps the status letter and shows the file name with its
  dimmed parent directory, with the full path in the tooltip and accessible
  label. Rows are ordered by repository-relative path, case-insensitively and
  with numeric runs compared as numbers.
- The commit-details file list uses the same flat list, so a commit's changed
  files no longer need folders opened to be read. Status letters, rename
  sources, activation, loading, empty, truncated and failure states are
  unchanged.
- Folder context menus and the former folder target kinds are gone with the
  folder rows. File and group-header menus keep opening diffs, staging,
  unstaging, discarding, and copying relative or absolute paths; group-header
  actions still cover every file in the group.
- Staging, discarding, committing, diffing, history, branch switching, Host
  APIs and theme behavior are unchanged. This browser-only change needs no
  Host restart.
- Tests: 208 (was 210). The tree-builder units are replaced by flat-list
  ordering and path-splitting units, plus rendered flat-list checks.

## 0.5.2

Defer every shared-parent join to the parent's own row so a branch line no
longer starts at an intermediate child:

- A secondary parent now opens and keeps its own right-hand lane even when
  another lane already expects that parent. The line keeps its source branch
  color until the shared parent's row, where it joins the node together with
  every other expected lane. A commit row can receive several branch lines, and
  a merge commit can launch a distinct lane for each parent.
- The node stays on the oldest expectation's lane, so an older line keeps its
  branch identity when a newer connector opens a free lane to its left.
- Secondary parents below the 60-commit window still fold into the existing
  trailing line, because they have no visible row where both lines could join;
  first parents keep their own lane there as everywhere else.
- Commit order, parent topology, graph result and edge contracts, text
  clearance, lane squeezing, colors, commit details, activation, menus, Host
  APIs, and theme behavior remain unchanged.
- Tests: 214 (was 210), including the shared-secondary-parent regression with
  exact SVG paths and rendered-panel margins, lane ownership for an older
  expectation, and the invisible-parent boundary. This browser-only change
  needs no Host restart.

## 0.5.1

Correct lane ownership for shared parents and refine the commit graph's grid
presentation:

- First-parent lines remain vertical in their own lanes even when another lane
  already expects the same parent. Parallel branches now hold those lanes until
  the actual shared-parent row, where the additional incoming lines join the
  node; an intermediate child no longer turns early into the reserved lane.
- The graph uses bounded row-and-column curves, branch-meeting color assignment,
  and one-line information beside each node. Text leaves clearance for active
  right-hand lines and narrow rows progressively suppress secondary metadata.
- Commit order, parent topology, commit details, row activation, context menus,
  Host APIs, and theme behavior remain unchanged.
- Tests: 210 (was 209), including a regression with two multi-commit chains
  converging on one parent, the exact shared-parent SVG paths, cross-lane palette
  conflicts, and rendered-panel text clearance. This browser-only fix needs no
  Host restart.

## 0.5.0

Native look and a real commit graph. The panel now sits in the host's visual
language, and the commit history is drawn as a lane graph instead of ASCII art:

- The panel uses the host's theme tokens and type scale throughout: 13px/500
  section headers, 28px rows with `--dsw-radius-md` hover fills, 0.5px
  hairlines, the host's icon-button and primary/secondary button metrics, the
  host menu surface and elevation for the branch picker, and the host input
  treatment for the commit box. Light and dark themes follow the application,
  and `prefers-reduced-motion` is respected.
- The commit graph is a tree drawn with inline SVG: every commit is a node on a
  colored lane, a first parent continues the lane, extra parents open side
  lanes, and a parent another branch already expects is joined by a curve into
  that lane. Lane colors come from theme tokens (business blue, violet,
  success, warn, error, chart neutral) and are shared by every row so the
  graph column stays aligned; a wide graph squeezes its lanes instead of
  widening past 96px.
- Commit rows keep a full-width subject and a muted hash/author/time line. Ref
  labels are compact chips — HEAD, branches, tags — and a remote-tracking label
  that only repeats a shown branch is folded away.
- Spacing follows the sidebar's rhythm: 8px inline inset, 30px section
  headers, 28px file/folder rows with 14px nesting steps, and a quieter
  toolbar/commit-box hierarchy. No decorative animation was added; only the
  refresh spinner and the chevron rotation remain.
- Host: the `history` operation now returns each commit's `parents` instead of
  the ASCII `--graph` prefix; `parseHistory` is pure and unit-tested. The
  payload is otherwise unchanged.
- Upgrade note: the Host half changed, so restart the Host once after
  installing this version; the browser half hot-reloads its styling
  immediately, and until the Host restarts commits render as nodes without
  connectors because the old payload has no parent list.
- Tests: 202 (was 178), including graph-layout unit tests (linear, fork and
  merge, branch tips, octopus merge, parent outside the window, palette
  cycling, wide-lane squeezing and SVG geometry), parent-order assertions
  against a real merges repository, and rendered-panel assertions for nodes,
  lane lines, colors, and ref folding. Both detail docs and the architecture
  doc were updated.

## 0.4.0

Commit details. Clicking a commit in the graph now shows what that commit
changed instead of leaving history read-only:

- Activating a commit row — pointer click, or Enter/Space on a focused row —
  opens a details view in place of the change list. It shows the short
  identifier, subject, author, relative time, message body, and the commit's
  changed files as the same foldable folder tree the change groups use, with
  status letters (added, modified, deleted, renamed, copied, type changed) and
  the original path for renames. A back control returns to the changes without
  touching the repository.
- Clicking a changed file opens it in the existing unified-diff tab, scoped to
  that commit: the diff is taken against the commit's first parent, or against
  the empty tree for a root commit. The diff header names the commit, the tab
  title carries the short identifier, and a pure rename is explained instead
  of showing an empty diff. Merge commits compare against their first parent.
- A commit that changed nothing relative to its first parent says so; a failed
  read shows the Host error with retry. Up to 1,000 changed files are listed
  and the view reports when the list was truncated.
- Files and folders inside the details view offer a context menu with the
  path-copy commands only; staging and discarding are not offered for history.
- Host: new `commit-details` operation returning the metadata and
  `--name-status` file list, and a `commit` scope on `diff`. Both require a full
  40-character commit identifier and are compared against the first parent.
  `parseCommitMeta` and `parseNameStatus` are pure and unit-tested.
- Tests: 178 (was 161), including real-Git rename/delete/root/merge fixtures,
  rendered-panel click-through, keyboard activation, commit-scoped diff tabs,
  and past-commit menu resolution. Docs and both locale dictionaries updated.

## 0.3.1

Fix the merge-conflict group. The Host status parser read a conflicted entry's
path from the wrong capture group, so conflicted rows arrived without a path
and the panel could not build the merge-changes group (the row's open and stage
actions were unreachable). Conflicted files now appear under merge changes with
their folder path and the `!` status letter, and behave like the other groups.

- Tests: a parser unit case with nested conflicted paths, a real-Git end-to-end
  test that creates a conflicting merge and reads the status over the RPC route,
  and a rendered-panel test for a conflicted file inside nested folders.
- `git diff` renders a conflicted file's combined diff with conflict markers as
  plain text; there is still no merge editor.

## 0.3.0

Internal refactor. **No observable behavior change**: the routes, trust fence,
panel markup, copy, menus and shortcuts are identical; the 35 behavior tests
from 0.2.1 pass unchanged and are joined by pure-function unit tests.

- Host half split into `src/host/**` ES modules; `index.js` is a 77-line entry
  that only declares `inject` and `apply`. The porcelain/diff/path parsers gain
  direct unit tests that spawn no Git process.
- Browser half is now built: `src/client/**` is the source of truth and
  `client.js` + `client.js.map` are generated by `scripts/build-client.mjs`
  (esbuild), committed next to the sources. New scripts: `npm run build`,
  `npm run dev` (watch), `npm run check:build` (freshness), and `pretest` builds
  before the suite.
- Browser source migrated into layers: dictionaries, styles, icons, the
  command caller, pure `git/format` and `git/tree` helpers, the menu modules,
  the small view components, the diff tab, tab titles and the plugin assembly.
- `GitPanel` (674 lines) became `panel/GitPanel.js` (248 lines) over five hooks
  (`useRepoStatus`, `useHistory`, `useBranches`, `useChangeActions`,
  `useMenuCommands`) and four view components. The browser tree has 34 files;
  the largest is 248 lines.
- Shared test doubles moved to `test/support/` (fake context with a real-registry
  shaped `contextMenus` stand-in, menu trigger mock, fixtures). Test count went
  from 35 to 159; the environment `npm test` run covers host e2e, artifact
  registration, rendered panel behavior and pure-function units.
- `scripts/verify-contract.mjs` pins the context-menu registry contract against
  the real installed `dsh-client-ui-context-menu` and replaces the ad-hoc probe
  used for the 0.2.1 fix. Run it with `npm run verify:contract`.
- Docs: new `docs/ARCHITECTURE.md`; `AGENTS.md` and `README.md` describe the new
  layout and build loop.
- The generated artifact is a pretty-printed bundle (2,082 lines, 96 KiB); the
  refactor plan's 150-line artifact target assumed chunk splitting, which the
  chosen build does not do. Review generated diffs by the sources only.

Host-half changes require a Host restart; browser-half changes hot-reload in the
open page.

## 0.2.1

Fix right-click menus opening empty. The shared context-menu registry already
hands a contribution the captured target value, so the contribution must not
unwrap `.value` a second time. Adds the regression tests, a non-empty-menu
assertion for every listed object, and documents the contract in `AGENTS.md`.

## 0.2.0

Add right-click context menus for file rows, folder rows, change-group headers,
commit rows and the diff header, rendered by the host's shared menu overlay and
executed through the panel's normal confirmation, busy and refresh paths.

## 0.1.0

Initial source-control sidebar: merge/staged/changes trees, stage/unstage,
discard with confirmation, commit box, unified diff tabs, commit history graph,
branch switching, 5 s status polling, and the `Ctrl+Shift+G` toggle.
