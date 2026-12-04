# Architecture

One DSH bundle, two runtime halves, and shared **type-only** wire contracts:

- **Host**: `src/host-entry.ts` + `src/host/**`, bundled to Node ESM `index.js`.
- **Browser**: `src/client-entry.ts` + `src/client/**`, bundled to the wrapped
  DSH artifact `client.js`. React stays external and comes from the platform.
- **Wire types**: `src/shared/git.ts`. Type-only imports disappear from both
  builds: the browser never imports Host execution code.

The current refactor intentionally leaves the pure Code OSS graph algorithm
intact; section state, artwork and row presentation have separate owners
instead. Module boundaries, the build and quality gates, and the remaining
trust boundaries are described in this guide and the user guides.

Both distribution entries and their source maps are committed. Installation
needs neither a compiler nor development dependencies. The Git Sidebar behavior
specification remains the source of truth.

## Directory map

```text
index.js, index.js.map         GENERATED Host ESM + source map
client.js, client.js.map       GENERATED browser loader artifact + source map
cordis.patch.yml               one loader row: dsh-git-sidepanel
locale/{en,zh}.json            plugin metadata only, not UI copy
src/
  host-entry.ts               inject + apply; routes and failure envelopes
  shared/git.ts               wire DTOs and operation/result relationships
  host/
    context.ts                minimal structural DSH service contracts
    http/respond.ts           JSON response + bounded request-body reader
    http/trust.ts             loopback / same-origin fence
    git/exec.ts               shell-free literal-path Git execution and repository discovery
    git/paths.ts              lexical repository containment, including Windows drive boundaries
    git/files.ts              bounded no-follow untracked previews and verified untracked deletion
    git/changes.ts            stage/unstage/discard/ignore file operations
    git/mutations.ts          commit and reference mutations, including remote-branch checkout
    git/remotes.ts            remote listing/configuration and network synchronization operations
    validation.ts             untrusted RPC field validation, not repository dispatch
    git/status.ts             porcelain parser and repository status
    git/history.ts            history, commit metadata and changed-file parsing
    git/references.ts         graph references: checked-out, upstream, base
    git/branches.ts           local and remote-tracking branch listing, plus branch existence
    git/ignore.ts             literal root-anchored .gitignore rules and append handling
    git/diff.ts               working-tree/commit diffs and unified parser
    watch/classify.ts         watch-event classification (pure)
    watch/registry.ts         shared repository watchers and change counters
    output.ts                 bounded per-Session Git and AI commit channels, request scoping
    session.ts                resolve Session working directory
    suggest.ts                commit-message prompt, session model route and streaming
    errors.ts                 typed failure normalization
    rpc.ts                    operation dispatch and route constants
  client-entry.ts             browser exports only
  client/
    types/                    local structural DSH and UI/domain contracts
    assets.d.ts               ambient CSS-module declaration for the typecheck
    constants.ts              identifiers, paths, rendering limits
    locale/{en,zh}.ts          UI dictionaries
    styles/                   per-area CSS sections and the ordered cascade assembly
    styles.ts                 effect-owned, refcounted style lease
    icons.ts                  SVG renderers
    host-file-icon.ts         the host's file-type glyph, resolved softly with the plugin icon as fallback
    toast/                    the single-notice store and the native Toast host with a shared-service fallback
    data/caller.ts            the only fetch layer
    git/{format,list,tree,graph}.ts pure formatting, list ordering, commit-file tree, Code OSS graph port
    menu/                     captured targets and triggers, clipboard, actions, command bus
    panel/
      controls.ts, rows.ts    controls and rows for the flat and tree change lists and the commit-details folder tree
      change-groups.ts        pure grouping, path ordering and display-letter rules
      change-view.ts          pure per-group folder-collapse rules for the tree view
      commit-mode.ts          commit variants shared by the actions, menu and tests
      Section.ts              collapsible section header
      feedback.ts             empty states
      FloatingPanel.ts        shared panel-local floating operation surface and actions
      BranchMenu.ts           branch picker
      menu-popover.ts         shared More actions trigger, menu rows and dismissal
      confirm.ts              confirmation wording
      menu.ts                 panel-scoped command wiring
      split.ts                pure split-ratio range, pointer mapping and key steps
      scroll.ts               pure near-end rule that pages the commit history
      autosize.ts             commit-message height rule and its one element pass
      inert.ts                the `inert` value each supported React line honours
      hooks/                  state/request hooks: repository, history, branches, details,
                              output, expansion, changes, change view, commit menu, remotes,
                              live updates, failure notices, menu commands and transient UI
      views/                  the Workspace section, its view menu and its nested change
                              groups, the branch/commit/graph sections, the commit action
                              menu, remote controls, reference/remote dialogs, the
                              commit-details card, the two-channel output card and the split view
        graph/                shared SVG artwork, commit row/badge and expanded change-row presentation
      GitPanel.ts             hook and view assembly
    diff/                     diff panel and pure diff rendering
    titles.ts, plugin.ts      tab titles and plugin registration assembly
scripts/
  build.ts                    both build targets, watch, read-only freshness gate
  verify-contract.ts          integration with the real installed DSH registry
test/
  *.test.ts                   Host contract, loader, workflow and architecture regressions
  registration.test.ts        loader registration, style lease and factory side effects
  tooling.test.ts             package manifest, exports, gate wiring and artifact contracts
  ui/*.test.ts                rendered-UI behavior, one file per surface: layout, graph,
                              changes, commit, prompts, header, remote, details, expansion,
                              diff, menu, menu-fallback, live, toast
  types/rpc.type-test.ts      compile-only RPC request/response assertions
  support/architecture.ts     TypeScript-AST import graph checks over virtual source trees
  support/ui-panel.ts         shared rendered-UI harness: bundle loader, mountGit and helpers
  unit/*.test.ts              pure modules, no Git process or DOM
  support/*.ts                fixtures, minimal React, fake context/menu/Host, shared test
                              types and the Code OSS graph oracle
```

## Dependency direction

```text
client-entry -> plugin -> { titles, panel/GitPanel, diff/DiffPanel, menu/*, locale/*, toast/*,
                            styles, constants, icons }
GitPanel -> { panel/hooks/*, panel/views/*, panel/FloatingPanel, panel/change-groups, panel/confirm,
              panel/feedback, panel/menu, panel/scroll, panel/split, git/format, git/list, icons,
              constants }
GitPanel -> panel/hooks/* -> { data/caller, panel/menu, panel/menu-popover, menu/bus, git/*, constants }
panel/views/* -> { panel/FloatingPanel, panel/Section, panel/BranchMenu, panel/autosize,
                  panel/change-groups, panel/change-view, panel/commit-mode, panel/controls,
                  panel/feedback, panel/menu-popover, panel/rows, panel/split, icons,
                  host-file-icon, menu/trigger, git/format, git/graph, git/tree,
                  type-only hooks/types }
pure git/menu/locale logic -> no React, no ctx
panel/inert -> no React, no ctx
host-file-icon -> { icons, react, one guarded host-module request }
toast/ToastHost -> { toast/notify, icons, react, one guarded host-module request }
toast/notify -> no React, no ctx
host: http/* -> nothing; git/paths -> errors; git/exec -> { output, errors }
      git/files -> { exec, paths, errors }; git/changes -> { exec, paths, files, ignore, errors }
      git/mutations -> { exec, branches, errors }; git/remotes -> { exec, errors }
      git/ignore -> errors; session -> { context (type-only), errors }
      readers -> { exec, paths, files and errors as needed }
      suggest -> { output, errors, git/{diff,exec,status} }
      validation -> { errors, git/exec }; output -> shared types only
      watch/registry -> { git/exec, output, watch/classify }
      watch/classify -> nothing
      rpc -> { validation, session, errors, output, git/exec, readers, changes, mutations, remotes, watch (type-only) }
      host-entry -> { rpc, http/*, watch, errors }
either half -- import type --> shared/git
```

Arrows list runtime edges; a type-only edge is named as such.

Pure logic stays directly importable in Node. Views never call `fetch`; hooks
own requests and state. DSH interfaces are local structural subsets of the
installed API, not runtime imports. Unknown network/request inputs are validated
at boundaries instead of assuming TypeScript makes untrusted input safe.

The existing maintenance gate executes `test/architecture.test.ts` against the
real source graph and intentional violations. It rejects cross-runtime imports,
runtime imports of shared wire declarations, runtime cycles, pure-zone dependency
escapes and orphaned executable modules. Whole-clause `import type` and
`export type` are erased; inline `{ type T }` specifiers still retain module
side effects under `verbatimModuleSyntax` and count as runtime edges. Type-only
view/hook contracts are permitted. This checks module reachability, not whether
every public export or semantic branch has a consumer.

## Data flow

1. The keyed `sidebar.right.pane.tab` slot supplies Session identity, translation,
   tab-info and context-menu hooks.
2. `useRepoStatus` creates a caller for `/api/dsh-git-sidepanel/rpc` and loads status.
   `useLiveUpdates` subscribes the panel's repository to the Host watch registry
   on mount and whenever the repository changes; while the tab is visible it
   polls two in-memory counters (working tree/index and references) about every
   700 ms. A working-tree/index move refreshes only the status; a reference move
   also re-reads the graph references and reloads the newest history page only
   when the checked-out commit is not among the loaded rows. The old 5-second
   status check stays as the fallback while the Host cannot watch and stands
   down once the counters are live. Status reads are serialized;
   explicit requests during a read coalesce into a follow-up, and a successful
   action waits for its post-write read before releasing its busy lock.
3. The Host watch registry shares one recursive working-tree watcher, one Git
   metadata watcher and one refs watcher per repository, coalesces a burst with a
   short debounce, and releases them when the last panel unsubscribes, its
   subscription lapses, the Session moves, or the plugin unloads. Watch events
   only move counters; the Git reads still happen when the browser asks.
   Per-panel setup identities invalidate cancelled or superseded asynchronous
   discovery, and registry disposal permanently fences off new watchers.
4. History loads one page on mount and more on demand. `history` accepts an
   `offset` for earlier pages and returns commits in `--topo-order` with full
   decorations, a `hasMore` flag, and the checked-out, upstream and base
   references; reaching the end of the graph pane (`panel/scroll.ts`) asks the
   history hook to append the next page. `git/graph.ts` turns the loaded commits
   into Code OSS swimlane view models, SVG paths, node shapes and reference
   badges (a port of Code OSS's `scmHistory.ts`, checked against a literal
   transcription in `test/support/code-oss-scm-history.ts`). The lines of the
   whole list are one layer with one path per color and stroke width, so a lane
   that crosses a row boundary is rasterized as one stroke; each row's cell
   keeps only its node and its graph width, and the node gaps are circles in the
   layer's mask that the section closes for the hovered row.
5. The body is a resizable split: the Workspace section, with its nested change
   groups, scrolls above the graph in its own pane, and `panel/split.ts` owns the
   20%–80% ratio mapped from pointer and keyboard gestures. The pane folds to the
   Workspace header when that section closes, and to the Workspace header plus
   the nested group headers when every group closes; the other pane takes the
   room, the divider turns inert, and expanding any section restores the ratio.
   `GitPanel` keeps the ratio so commit details (opened from the commit row's
   View Details menu action) can overlay the still-mounted split as a card and
   reveal it again, while commit metadata and files load lazily. The Workspace
   header's own view menu (`views/ChangeViewMenu.ts`) reports the chosen file
   view to `useChangeView`, which also owns each group's collapsed folders
   (`panel/change-view.ts` is the pure rule); `ChangeGroups` renders every group
   through `renderFileRows` or, in the tree view, through `buildFileTree` and
   `renderFileTree`, the renderers the details card uses. Activating a
   commit row instead toggles `useCommitExpansion`, which reads each expanded
   commit's files with its own request token; `GraphSection`
   derives one list of inserted rows per commit and hands its lengths to
   `graphLayer`, which offsets the commit rows below and draws Code OSS's
   graph-placeholder lanes through the inserted rows (the node lane in a
   separate three-pixel element).
6. Change actions share a busy lock, failure handling, confirmation and refresh
   path. Commit/checkout also refresh history. The commit box sizes itself to its
   message (`panel/autosize.ts`): one line at rest, ten at most, re-measured from
   a layout effect per message and from a width watcher when the box rewraps.
   The commit action is a split button: the main control commits, or runs Sync
   when a clean branch is ahead of its upstream; the trailing expand control
   opens the presentational `views/CommitMenu`, whose dismissal lives in
   `useCommitActionMenu`; both halves share one disabled state, so an empty
   message or a running action disables the whole control and closes the menu.
   `useChangeActions` runs every variant (Commit, Amend, Commit and Push, Commit
   and Sync) through the same busy lock, committing first and treating a failed
   push or sync as a reported failure that keeps the commit.
   `FloatingPanel` owns the presentation shared by discard/commit confirmations
   and reference forms: a non-modal absolute layer anchored inside the panel,
   with native frosted surface tokens, a height-bounded scrolling content area,
   and a separate wrapping action footer. It does not enter the split's flex
   layout. `GitPanel` keeps prompts mutually exclusive; hooks retain all
   operation state and Git calls.
   Every panel-drawn dropdown shares `panel/menu-popover.ts`: the More actions
   trigger and popup (branch toolbar, commit graph header, Workspace header), the
   row, disclosure, group, separator and note primitives, and one dismissal rule
   that closes on an outside pointer press or `Escape` without consuming the key.
   The popup belongs to the trigger, so a menu view renders rows only; wrapping a
   second popup inside it would nest one dropdown in another.
   Menu open state stays in the owning hook or view, so `GitPanel` can still
   layer `Escape` and make the menus mutually exclusive.
   Success and failure notices use a stable callback passed through the Git and
   diff bodies' Slot injection faces. `plugin.ts` owns one single-notice store;
   when the shell's frozen module table provides the native `Toast` component,
   a `shell.overlay` host renders that notice with the host's placement,
   replacement and dismissal: successes keep the native check and failures add
   the warning icon and a longer hold. A retryable read failure attaches one
   localized retry action. When the native component is absent the same
   callback falls back to `contextMenus.notify`, and delivery errors are
   isolated from Git work. There is no private notice state, timer or strip in
   the panel layout. Missing notification support does not gate the pane or its
   inline controls.
7. Triggers capture targets. The shared overlay calls a contribution with the
   target's **value**, never the wrapper. Nested native checkout/deletion submenus
   come from the commit's local branch heads. Menu actions travel through the bus
   to the owning panel, guarded by Session id, panel id, busy and stale checks;
   name/deletion dialogs open only after a command is selected, and their writes
   share the same busy and refresh wrapper. Graph gestures capture the invoking
   row for dialog focus restoration; deletion defaults to Cancel and idle Escape
   cancels. Ignoring appends a literal escaped path rule at the repository root,
   not in the Session's subdirectory. A no-follow descriptor rejects links and
   non-regular targets, then reads and appends through one regular-file handle.
8. The branch toolbar's **Show Output** command opens one output card on the
   last viewed tab. The card reads the selected Host channel through `output`
   and clears this Session's entries in that channel through `clear-output`;
   its Git and AI Commit tabs swap the channel in place without leaving the
   card. `dispatch` tags each request with its Session, `runGit` records one
   entry per invocation in the Git channel (command line, duration, exit code
   and the first stderr line, never stdout), the watch registry records
   discovery milestones there, and `generateCommitMessage` records its route,
   prompt shape, stream timing and failures in the commit channel. The card
   polls the visible channel while it is open and visible, and shares the
   details card's overlay surface, so only one of the two is ever composed.

## Remote data flow

The commit graph header's Fetch, Pull and Push controls and its overflow menu
call the guarded RPC like every other panel action. `remotes` reads
`git remote -v` into name, fetch URL and push URL; publish uses that list to
prefer `origin`, offer a choice, or report that none exists. `fetch`, `pull`,
`push`, `sync` and `publish` run on the Host with the shared literal
argument-vector executor, a longer bounded timeout, terminal prompts disabled,
and `GIT_MERGE_AUTOEDIT=no` so a merge never waits for an editor. Pull merges
(`--no-rebase`), Pull (Rebase) rebases, and Sync stops before pushing when its
pull fails. `add-remote` and `remove-remote` write repository configuration;
`checkout-remote` creates or switches to the local branch tracking a listed
remote branch. Successful writes use the same busy lock, success Toast and
post-write status refresh as local actions; a failed network action still
refreshes the status so conflicts and partially fetched refs appear.

## Runtime contracts

- Routes stay `POST /api/dsh-git-sidepanel/rpc` and
  `GET`/`HEAD /api/dsh-git-sidepanel/health`. Accept only loopback sockets/Host,
  bundle header `x-dsh-git-sidepanel: 1`, no `x-forwarded-for` or
  `cf-connecting-ip` forwarding headers, and same-origin markers.
  Git never runs through a shell and file arguments are literal pathspecs.
  Browser requests contain Session ids and repository-relative paths, never a
  repository root supplied by the browser. Direct filesystem operations reject
  linked parents; untracked previews use a bounded no-follow regular-file handle,
  and both previews and deletion recheck Git's current untracked classification.
  Normal Git hooks/configuration and local-account trust remain unchanged; these
  checks do not sandbox concurrent local replacement of ancestor directories.
- The output channels are per plugin instance, per Session and per channel
  (`git` or `commit`; an omitted channel means `git`). `output` reads entries
  after a browser cursor without running Git, and `clear-output` removes only
  the calling Session's entries in the selected channel. Git entries carry
  command lines, durations, exit codes and the first stderr line; generation
  entries carry route, counts, timing and failure text. Command stdout, diff
  text, prompt text and generated messages are never recorded, and each channel
  is capped at 1,000 entries independently. The browser card asks only for its
  own Session's channel and never sends a repository path.
- The browser factory calls `window.__ModuleLoader__.load({id, factory})` and
  returns `{inject, apply}`. It registers nothing and touches no DOM outside
  `apply`; besides `react`, its only host access outside `apply` is the two
  guarded host-primitive reads described below. Registrations belong to `apply`
  with `ctx.effect`; style leases are shared across module replacements and
  released on disposal. The platform supplies `react`; the only other runtime
  request is the host external `@deepseek-ai/dsh-client-ui-primitives`, read
  through the two guarded wrappers: the file-type icon in `host-file-icon.ts`
  and the native Toast component in `toast/ToastHost.ts`.
- `props.useContextMenu` is bound once inside `useMemo`. No DSH UI package is
  imported as a module; the guarded host-icon and native-Toast reads above are
  the only exceptions.
- Absolute copy paths use `repo.root`, never the possibly nested Session cwd.
- All static UI copy comes from the bound English/Chinese dictionaries; a Git
  or Host failure detail whose code has no dictionary entry is shown verbatim.
  Styling retains the Host theme tokens and keyboard/menu focus semantics. The
  one exception is the commit graph, which uses a restyled version of Code OSS's
  `scmGraph.*` palette as `--dshgg-scm-*` variables (same hue families,
  contrast-checked, dark variants under `body[data-ds-dark-theme]`) and Code
  OSS's 22px graph rows and curve geometry.

## Build and quality gates

TypeScript is strict and no-emit, including scripts and test support. Explicit
`.ts` imports are executed only by the development-only `tsx` loader. esbuild
emits self-contained JavaScript plus a source map that embeds the sources,
targeting ES2022. The Host target is Node ESM; the browser is CJS inside its DSH
loader wrapper, with CSS imported as text and React external. Both are
dependency-free at install.

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm test
pnpm check
pnpm verify:contract --dsh-root /path/to/installed/dsh
```

`pnpm check` runs strict types, Biome, tests and an in-memory comparison with all
four committed artifact/map files. It never rebuilds first. `pnpm test` builds
first for the normal edit/test loop. `pnpm dev` watches both source trees; Host
changes still require a Host restart. Browser reload behavior must be verified
against the current DSH Web build/watch setup; do not assume rebuilding this
bundle alone guarantees HMR in every deployment.

Biome manages authored TypeScript, CSS and JSON, not generated output or historical
specifications. pnpm pins development resolution; no runtime dependencies or
install scripts are added. The client bundle's two host modules, `react` and
`@deepseek-ai/dsh-client-ui-primitives`, are declared in `peerDependencies` — the
primitives entry optional, since it is not installed as a package of its own — so
a profile keeps one runtime instead of a second copy. The `react` peer admits
both lines a supported Host can supply, `^18.2.0 || ^19.3.1`: a 0.2.2 Host seeds
React 18.3 and a 0.2.3 Host seeds React 19.3, and the bundle ships no React of
its own. The source compiles against `@types/react` 19.3, the newer line, so a
React 19-only API cannot slip in unnoticed; it renders through `createElement`
and hooks only, so the same source runs on either line. `panel/inert.ts` is the
one place the lines disagree in the DOM: React 19 reads an empty string as false
and React 18 drops a boolean, so the `inert` value follows `React.version`.
`engines.dsh` stays the
compatibility gate: DSH checks it before peer ranges and ignores the peers when it
is present. Its range is `>=0.2.2-rc.5 <0.3.0-0`: 0.2.2-rc.5 is the current stable
line and already provides every client service, Slot seat and module-table seed the
bundle uses, so the route-admission difference alone does not justify rejecting it.
On a 0.2.3-or-newer Host both routes' `auth: 'required'` admits an owner Peer
before `http/trust.ts` runs as the second fence; a 0.2.2 Host ignores that field
and dispatches straight to the handler, so there the trust fence is the only gate
— it still requires the bundle header, an unproxied loopback socket and Host
header, and same-origin browser markers. CI runs the portable gate on Node 24 and
26: 24 is the line every supported Host runs (the 0.2.2 line ships 24.21.0, the
0.2.3 line 24.22.3) and 26 is the newer line a 0.2.3 Host admits. The real
installed-DSH contract check remains an explicit local integration
gate: it drives the context-menu registry and the right-Sidebar tab registry of
the installed Host, or of another extracted DSH root, so it proves the two tab
kinds are admitted next to a foreign `git` type and that a duplicate kind is
still refused. A tab kind is a registry-wide key that holds one type per priority
band, and every sidebar plugin registers at the `extension` band, which is why the
kinds carry the package id rather than a bare `git`.

## Adding code

- Put new pure rules beside the matching formatter/parser/menu module and add a
  unit test; keep graph topology changes separate from maintenance refactors.
  Graph changes must keep the Code OSS equivalence test green or document the
  deviation in the oracle's header and the change's design notes.
- Put new state/request logic in a hook and new presentation in a view.
- Extend shared DTOs and validate Host inputs before adding an RPC operation.
- Update source, tests and docs, run `pnpm build && pnpm check`, then run the
  real DSH contract check when touching registration or menu boundaries.
