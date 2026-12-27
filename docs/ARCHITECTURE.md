# Architecture

`dsh-git-sidepanel` is one DSH bundle with two runtime halves and shared code under `src/shared/`:

- **Host**: `src/host-entry.ts` + `src/host/**`, bundled to Node ESM `index.js`.
- **Browser**: `src/client-entry.ts` + `src/client/**`, bundled to the wrapped DSH entry artifact
  `client.js` and package-local lazy chunks `client.panel.js`, `client.diff.js` and
  `client.settings.js`. React stays external and comes from the platform.
- **Wire types**: `src/shared/git.ts`; type-only imports disappear from both builds, so the browser never
  imports Host execution code.
- **Shared runtime**: `src/shared/failure-text.ts` is a pure, Node/DOM-free bounded redaction module
  bundled into each half. The Host passes options such as `root`, `sensitivePaths` and `maxLines`; the
  browser uses defaults. Neither half imports the other at runtime.

`pnpm build` generates both entries, the three browser chunks and their source maps; Git ignores them.
The npm package ships the JavaScript entries and chunks without maps or a map link, plus
`cordis.patch.yml`, `icon.svg`, `locale/*.json`, both READMEs and their `assets/` images,
`docs/THIRD-PARTY-NOTICES.md` and `LICENSE`. It excludes source, tests, internal contributor guides
(`docs/ARCHITECTURE.md`, `docs/STYLE.md`, `docs/CONTRIBUTING.md`, `docs/CHANGELOG.md`,
`docs/AI-DECLARATION.md`, `.spec-driven-dev/`), scripts and source maps.

## Directory map

```text
src/
  host-entry.ts                    guarded routes/envelopes
  shared/git.ts                    type-only wire DTOs
  shared/failure-text.ts           pure bounded failure-text redaction bundled into both halves
  host/
    context.ts, config.ts, session.ts, validation.ts, rpc.ts
                                   structural DSH types, schemastery Config,
                                   Session cwd, validation and dispatch
    http/{trust,respond}.ts        loopback/same-origin fence and bounded JSON handling
    git/{exec,files,paths}.ts      shell-free isolated Git execution, no-follow access, containment
    git/{changes,mutations,remotes,stash,tags,clone,init,integrate}.ts
                                   stage/discard, commits/refs, remotes, stashes, tags, setup
    git/{status,history,diff,ignore,sync-state,references,branches}.ts
                                   status/history/diff parsing, ignore rules, cached sync state
    git/conflict-blocks.ts         working-copy conflict parsing and block replacement
    repositories.ts, repository-directory.ts    filesystem candidates, Git-resolved repository roots and kinds, per-instance authenticated repository identities
    watch/{classify,registry}.ts   pure event classification and shared per-repository watchers
    output.ts, errors.ts, request-signal.ts    Session-keyed logs, typed failures, cancellation
    ai-commit-{settings,models}.ts, suggest.ts                  AI settings, model routes, prompt/streaming
  client-entry.ts                   browser exports only
  client/
    plugin.ts, titles.tsx, constants.ts, locale/{en,zh}.ts      registrations, Sidebar tabs/guide/shortcut/menus, limits, dictionaries
    chunks/{panel,diff,settings}.tsx lazy feature entries exporting the real component and its CSS text
    lazy/                           require.async wrappers, load/retry state, keyed CSS boundary
    styles.ts, styles/              keyed stylesheet leases, shared base modules, cascade order, cx
    data/caller.ts                  only fetch layer (addressed RPC, abort/timeout)
    git/, menu/                     pure formatting/lists/trees/graph port; menu bus/anchor/actions
    host-file-icon.tsx, icons.tsx, toast/, settings/            guarded host primitives, icons, notice store, plugin settings form
    panel/GitPanel.tsx              Slot body; mounts the store provider and the per-feature
                                    binding providers around the narrow views
    panel/panel-feature-context.tsx one narrow context/provider/hook per feature binding
    panel/panel-model.ts            stable public entry re-exporting the pure panel model
    panel/model/*                   pure panel state tree, events, effects, selectors and
                                    transitions split by state slice; the only state transition
    panel/panel-store.ts            three-method external store (getState, subscribe, dispatch)
    panel/panel-store-context.tsx   PanelStoreProvider plus narrow selector and dispatch hooks
    panel/panel-runtime.ts          store/runtime wiring, abort tracking, scope-checked dispatch
    panel/panel-read-runtime.ts     discovery/status/history/live/branch/SCM-list/row-sync-state/
                                    commit-details/commit-expansion/output-channel and non-active
                                    Workspace status services owning requests, AbortControllers,
                                    queues and output poll timers
    panel/panel-write-runtime.ts    write effect execution, busy-lock bookkeeping, suggestion
                                    timeout/abort and post-write branch refresh coordination
    panel/hooks/                    narrow feature binding hooks (repository reads, changes,
                                    branches, references, remote, cards, scm, picker, refresh,
                                    detail/output/expansion) that select slices and dispatch intents,
                                    bind browser lifecycle and hold UI/DOM transient state only;
                                    no direct RPC or request bookkeeping
    panel/views/, commands/         presentational surfaces and feature CSS modules; views read
                                    narrow selectors and dispatch; pure command vocabulary and
                                    host command-bus dispatch
    panel/*.ts                      pure rules: surfaces, split, scroll, autosize, change grouping,
                                    picker filter, repository tree, dialogs, preferences
                                    and `repository-selection.ts` multi-selection rules
    panel/{controls,rows,Section,IndentGuides,FloatingPanel,menu-popover}.tsx    shared presentational primitives
    diff/                           diff panel, pure line rendering, preview-file
                                    addressing, stylesheet
    diff-preference.ts              profile-backed diff line-wrap preference source
scripts/
  build.ts, css-modules-plugin.ts  entry/chunk targets, chunk digest, watch/read-only check; Lightning CSS adapter
test/
  git-rules.test.ts                 pure Git parsing and commit-graph rules
  diff-preview.test.ts              diff file-preview address grammar
  plugin-settings.test.ts           plugin settings rules and diff line-wrap preference
  host.test.ts                      main Host flows over the loopback route with real temporary Git repos
  safety.test.ts                    trust fence, identity scoping, Git isolation, redaction
  panel-state.test.ts               store, pure panel transitions, busy lock, switch reset
  panel-read-state.test.ts          discovery/status/history/live model and read-runtime lifecycle
  panel-write-state.test.ts         write intent/result model, branch/reference writes, confirmation, suggestion and write runtime
  panel-view-state.test.ts          selector identity and view intent events
  panel-architecture.test.ts        static model/store/view/hook boundaries, hook-side RPC and
                                    removed guards/factories/aggregate hooks, and narrow feature
                                    binding contexts
  panel-scm-lists.test.ts           Source Control menu lazy-list model transitions and
                                    read-runtime dedup/abort/dispose lifecycle
  panel-repository-sync.test.ts     repository-row sync-state slice, triggers, selected
                                    override memory and read-runtime abort/stale-answer lifecycle
  panel-multi-repository.test.ts    multi-selection rules, per-repository Workspace status/draft/
                                    write scope and active-switch/identity-recovery lifecycles
  panel-card-reads.test.ts          commit-details selection/retry/folder/scope transitions,
                                    commit-expansion file-list reads/abort/stale-answer lifecycle,
                                    output-channel caching/polling/clear/abort lifecycle and card
                                    hook boundaries
  support/{git-repo,host}.ts        temporary Git repositories and minimal loopback Host helpers
```

## Dependency direction

- Host and browser code never import each other at runtime. `src/shared/git.ts` is imported type-only;
  `src/shared/failure-text.ts` is a pure, Node/DOM-free runtime module bundled independently into each
  half (the Host supplies options, the browser uses defaults). Pure client modules (`git/format`,
  `git/list`, `git/tree`, `git/repository-tree`, `git/graph`, `menu/anchor`, `panel/split`, `panel/scroll`,
  `panel/autosize`, `panel/change-*`, `panel/indent`, `panel/picker-filter`, `panel/repository-tree-state`,
  `panel/repository-sync`, command vocabulary, dialog vocabularies) import no React, no `ctx` and
  no request layer.
- `panel/panel-model.ts` is the stable public entry for the pure panel model, and
  `panel/model/*` owns the state tree, events, pure transitions, effects and narrow selectors split
  by state slice. Neither imports React, request layer, store, hooks, locale or timer.
  `panel/panel-store.ts` exposes only `getState`, `subscribe` and `dispatch`;
  `panel-store-context.tsx` binds it to React through `useSyncExternalStore` with
  `PanelStoreProvider`, `usePanelSelector` and `usePanelDispatch`.
- `panel/panel-read-runtime.ts` and `panel/panel-write-runtime.ts` are the only execution sites
  for panel async work: read RPCs, AbortControllers, promise queues, watch/status polling requests,
  Output-channel timers, status/history refreshes, write commands, the suggestion timeout and
  result scope checks (`repoKey`, `repoId`, `epoch`, request id, `operationId`). `panel-runtime.ts`
  wires the store to both, routes effects, tracks controllers and dispatches results only for the
  current scope; hooks bind browser lifecycle and dispatch intents to these services.
- Views render from narrow selector hooks/`usePanelSelector` values and dispatch events; they never
  import the read/write runtimes, aggregate feature hooks or call RPC. Each top-level view reads
  domain state directly from the store with selectors and invokes only the narrow feature binding
  contexts it consumes (`usePanelLayoutBinding`, `usePanelChangeActionsBinding`,
  `useRepositoryReadsBinding`, and so on from `panel-feature-context.tsx`). No view receives a
  composed runtime or `scm` bundle.
- **Feature bindings:** `usePanelRuntime` calls each feature hook once for the mounted panel and
  returns separate narrow bindings; `GitPanel` wraps the view subtree in one provider per feature
  value. A binding value belongs to one feature and exposes only the state/callbacks its consumers
  need; it never carries the whole `PanelState` or a cross-feature runtime object. Pure
  selector/dispatch-driven bindings may be called directly by views; bindings with side effects or
  browser-owned state (subscriptions, RPC/read lifecycles, focus origins, lazy list caches, the menu
  command bus, layout/preference state and covering-card caches) stay singleton instances created at
  the root so views cannot mount a second copy.
- **State and request ownership:** every panel state slice — `repository`, `surfaces`,
  `changes`, `suggestion`, `write`, `expansion`, `branches`, `scmLists`, `remote`,
  `repositorySync`, `details`, `output`, `changeView`, `discovery`, `status`, `history`, `live`
  and `workspace` — lives only in `panel/model/*` behind the `panel-model.ts` entry and changes
  only through its pure transitions and effects. `discovery.selectedKeys` holds the selected
  repositories and `workspace.entries` holds per-repository status/request state for selected
  repositories other than the active one, with `workspace.commitMenuKey` naming the repository
  that owns an open commit menu. `panel/repository-selection.ts` holds the pure replace/toggle/
  range/normalize rules; `model/workspace.ts` reconciles entries with the selection and emits
  scoped status reads, cancellations and suggestion aborts. Repository discovery/selection,
  multi-repository Workspace status, status, history, live watch,
  surfaces, change actions,
  branch list reads, picker checkout, commit-row reference writes, remote add/remove/publish and
  remote-branch actions, SCM menu lazy lists/writes/confirmations/forms, commit-message
  drafts/suggestions, repository-row sync states, commit details, commit expansion file lists and
  the three output channels are all on this model path. The read runtime owns every read RPC,
  AbortController, promise queue, deduplication, scope check and stale-answer drop, including
  `commit-details` for both the details card and expanded inline commit rows (`read-commit-expansion`
  / `cancel-commit-expansion` / `cancel-all-commit-expansions`, with files sorted by path and the
  `truncated` flag and failure preserving the details semantics), `branches`, `tags`, `stashes`,
  `remotes`, `repository-sync-states`, `status`, `history`, `reference`, per-repository
  `read-workspace-status`/`cancel-workspace-status` and `output` / `clear-output`; the
  output-channel poll timer lives there too, while the watch/status
  visibility-aware intervals in `useWatchPoll` and `useRepoStatus` remain browser lifecycle
  scheduling that calls the runtime services (and `useRepositoryReads` polls selected non-active
  repositories by calling the workspace read service). The write runtime owns command execution
  for the target `repoKey`, the shared busy lock, the suggestion timeout/abort and post-write
  refresh coordination; when a selected non-active target leaves the selection mid-write, it
  cannot apply the result but releases its own busy lock in the same generation.
- Panel hooks contain no direct RPC (`call`, `repositoryCall`, `sessionCall`, `fetch`), no
  AbortController, no request counter or read-result state mirror. They select existing slices
  and dispatch model intents; remaining hook-owned state is browser/UI transient only: layout
  open sections/split ratio and DOM refs (`usePanelLayout`, `useMenuCommands`, `useCommitActionMenu`),
  focus origins and menu dismissal (`usePanelSurfaces`, `useRemoteActions`, `useScmDialog`,
  `useCommitMenuActions`), change-view/view preference overlays (`useChangeView`, `usePanelViews`),
  covering-surface animation and progress visibility (`useSurfacePresence`, `useMinimumVisible`),
  failure-toast dedupe/retry generations (`usePanelFeedback`, `useFailureToasts`), the clone-path
  edited flag (`useScmDialog`) and the pending repository-row selection action (`useRepositoryMenu`).
  `useCommitExpansion` now only selects `expansion.expanded` and dispatches open/close/retry/clear
  intents; the obsolete `panel/hooks/guards.ts` hook module is removed (the pure `panel/async-guard.ts`
  remains for the settings form).
- Only `data/caller.ts` calls `fetch`. The Host validates untrusted request fields at the boundary
  instead of relying on TypeScript types.
- The trust fence, body reader, Session resolution, failure text and request-signal
  scope stay leaves with optional reporters rather than importing the output module. DSH interfaces are
  local structural subsets of the installed API, not runtime imports; type-only view/hook contracts are fine.

## Data flow

### Panel state loop

Each mounted panel owns one store/runtime pair; `PanelStoreProvider` scopes it to its view subtree.
Interactions and async completions travel one loop, and views observe its result through narrow
selectors:

1. **Event:** a view or controller adapter calls `store.dispatch(event)` (or the write runtime's
   `request(event)` for a write intent). Hooks/adapters may also ask a read-runtime service to
   start a read, and that service dispatches its start and result events through the store. Events
   are plain data; the store is the only mutable owner of the state reference.
2. **Pure transition:** `transitionPanel(state, event)` in `panel/model/transition.ts` (re-exported
   by `panel-model.ts`) routes the event to its slice module, checks guards (busy lock, repository
   key/epoch, request id, operation id) and either returns the same state or the next state
   together with the effects it asks for. It performs no I/O and never reads React, time or locale.
3. **Commit and effects:** `createPanelStore` swaps the state synchronously only when it changed,
   notifies subscribers, then hands effects to the runtime through `onEffects` while `dispatch`
   returns the same `TransitionResult`.
4. **Runtime execution:** `panel-runtime.ts` routes synchronous effects (`invalidate-stale` aborts
   controllers from other generations; notices and watch warnings go to the read runtime). The
   write runtime's `request` reads write effects from the transition result and runs primary
   writes, follow-ups, suggestion timers/aborts and refresh effects; `panel-read-runtime.ts`
   services own discovery/status/history/live RPCs, promise queues, polling timers and
   AbortControllers. Both validate scope (`repoKey`, `epoch`, `operationId`, request id) and send
   result events back into the store only while the scope is still current.
5. **Result event:** the pure transition again accepts or rejects and decides follow-up effects
   (releasing the busy lock, closing a prompt, refreshing status or history). Answers from
   superseded requests, old generations or a disposed panel are dropped before dispatch.
6. **Selector to view:** `usePanelSelector` (backed by `useSyncExternalStore` in
   `hooks/usePanelStore.ts`) watches a selected slice or primitive; a committed change re-renders
   only views whose selected value changed, and the view dispatches the next event. Selectors
   return an existing state slice or a primitive, never a fresh object per call. DOM, focus,
   scroll and input-only transient values stay outside the store.

Hooks still bind browser-owned lifecycles to this loop — mount/visibility effects and the
visibility-aware watch/status intervals that call runtime services, plus focus, layout, menu and
preference UI state (see [Dependency direction](#dependency-direction)). They hold no request
bookkeeping or read-result state copy; all of that stays in the model/runtime loop above.

### Repository, status and interaction flow

1. The keyed `sidebar.right.pane.tab` Slot supplies Session identity, translation, tab-info and
   context-menu hooks. The panel gets a Session-addressed caller for `/api/dsh-git-sidepanel/rpc`.
2. On open, `repositories` discovery returns the containing repository and bounded descendants
   (four levels, 50 repositories / 5,000 directories; no symlinks, hidden directories, `.git` or
   `node_modules`). Candidate directories are filesystem-only, but the repository containing the
   Session directory and every descendant carrying a `.git` entry are resolved by controlled Git
   `rev-parse` calls: `--show-toplevel` reports the root and `--git-dir`, `--git-common-dir` and
   `--show-superproject-working-tree` classify it as an ordinary repository, linked worktree or
   submodule, so unusable `.git` metadata is not listed. Unavailable Git fails discovery rather than
   returning an empty list. A descendant whose Git directory lies under another discovered
   repository's `<common-git-dir>/modules/` is dropped when Git reports no active superproject or
   when its repository-relative path is absent from that superproject's current `.gitmodules`
   (read through `git config -z --file .gitmodules --get-regexp`), so leftover submodule working
   trees from an earlier `HEAD` do not appear as repositories.
   Each canonical root gets an opaque `repoId`: within one plugin instance it is the authenticated,
   deterministic AES-256-GCM encryption of the Session identity and the canonical root, keyed and
   nonced by HMAC-derived subkeys of a random per-instance secret and encoded as unpadded base64url.
   The same (Session, canonical root) always yields the same token, the token contains no plaintext
   path, and a fresh secret on plugin reload makes every earlier identity fail authentication. The
   directory is stateless — no identity table, counter, LRU or eviction — and repository generations
   are not distinguished, so a repository deleted and recreated at the same canonical root keeps
   resolving under the same identity for that instance. Every resolution authenticates the token,
   requires the requesting Session and canonical wire spelling, then rechecks that the canonical root
   still exists, still is a repository, still canonicalizes to the same path and lies in the allowed
   scope (the repository containing the Session directory or one below it); every failure answers
   `repository-not-found` (404) without a path fallback. The browser uses `repoId` for every
   repository operation and never sends a repository path. It keys panel state, drafts, repository
   disclosure state and diff-tab binding by the canonical root the Host reports, keeping the current
   `repoId` per root. On `repository-not-found`, the panel and the diff tab each inline the same
   minimal path: rediscover once, match the selected repository (or the diff tab's bound repository)
   by canonical root, and retry that request once with the new `repoId`; a failed retry rethrows the
   original failure. The same per-root caller recovers a selected non-active Workspace repository by
   canonical root without changing the active repository. A late failure from a repository the user
   already left neither rediscovers nor changes the current selection. Selection falls back to the
   containing repository or first sorted entry — reporting the repository unavailable at most once
   per selection — only when the root is actually absent from discovery. `discovery.selectedKeys`
   keeps the selected roots in discovery order; the active root is always included, the first
   activation replaces the set, Ctrl/Cmd toggles one root (never removing the last) and Shift
   selects an inclusive visible range. `model/workspace.ts` reconciles `workspace.entries` after
   every transition: only non-active selected roots own entries, newly selected entries start one
   read, removed entries cancel theirs, the active root keeps using the ordinary `status` slice,
   and a previous active root that remains selected is seeded from its last status. Each selected
   repository is derived into one `WorkspaceRepositoryView` (draft, groups, busy lock, suggestion,
   active flag) and rendered as an independent `WorkspaceRepository` block with scoped actions.
3. Each mounted panel draws a random `git-panel-<token>` identity, so tabs and remounts never collide.
   The runtime read service subscribes the selected `repoId` to the Host watch registry, polls
   working-tree/index and reference counters about every 700 ms while visible (at most one poll and its
   refresh in flight), classifies counter moves into the smallest refresh, and falls back to the
   5-second status check while watching is unavailable. Hiding, switching or unmounting aborts pending
   polls; a rediscovered identity refreshes the subscription target and unmount releases the current
   one. Watch state and the counter baseline live in the panel store's `live` slice.
   The Host watch registry skips common generated/dependency directory names as a safety net and
   work-tree directories Git reports as ignored without tracked contents, rechecks a newly created
   directory against the current rules, and bounds how many directories it watches.
4. Status reads are serialized through the panel store's `status` slice and report merge, rebase,
   cherry-pick or revert state. A full untracked
   listing over the output bound retries in collapsed-directory form and marks the payload so the UI can
   explain it; staging or discarding a collapsed directory stays safe and keeps ignored files. History
   loads 60 commits per page under a 600-commit total bound; reaching the end of the graph pane asks for
   the next page. The client keeps history in the panel store's `history` slice scoped by repository
   epoch and generation, owns its requests in the runtime service, aborts superseded reads and drops
   late or old-generation answers on switches.
   Non-active selected repositories keep their own `workspace.entries` status, request id, loading,
   failure and queued state. The read runtime's workspace service serializes one request queue per
   entry, cancels it when the repository leaves the selection or becomes active (the active
   repository then reads through the ordinary status slice), and drops answers by request id.
   Visibility polling skips entries with an in-flight read; manual refresh reloads every selected
   repository, and post-write refresh routes to the target entry rather than the active slice.
5. The commit graph is a Code OSS `scmHistory.ts` port in `git/graph.ts`, covered by focused pure-rule
   tests in `test/git-rules.test.ts`. The full list draws one path layer per color and stroke width; rows
   carry nodes and expanded change-row padding. Commit metadata and files load lazily for the details
   card and expanded commits. Inline expansion keeps one request id per expanded commit in the
   `expansion` slice: opening or retrying emits a scoped file-list read, collapsing/clearing/repository
   switches abort it, and the read runtime sorts files by path, carries the `truncated` flag, keeps
   failure semantics and drops answers from old epochs, request ids or closed entries.
6. Change actions share one busy lock, confirmation, failure handling and post-write status refresh.
   Staging, unstaging and discarding send literal repository-relative `{ path, origPath? }` entries;
   `discard` also names `side: 'worktree' | 'index'`. Worktree discard restores tracked files from the
   index and removes only Git-verified untracked paths; index discard restores from `HEAD` without
   touching working files. Multi-entry discard validates everything first, continues past per-entry
   failures and reports partial completion.
   Write intents and results are pure model events: change, stage, unstage, ignore, commit,
   suggestion, discard and commit-all-confirmation intents may carry a target `repoKey`; the
   accepting transition resolves that selected repository's own status and draft, takes the busy
   lock atomically, closes or opens the prompt in the same transition, and emits scoped write
   effects (`repoKey`, `repoId`, `epoch`, `operationId`). The write runtime executes those effects
   with `repositoryCallFor(repoKey)`, validates results against the current scope, awaits
   post-write status/history refreshes before releasing the lock, and maps only the current prompt
   to its write. Status/history refresh stays scoped: a non-active target refreshes only its own
   workspace entry and never emits graph refreshes, and a scope that leaves the selection
   mid-write finishes its lock without applying results. Commit-message drafts and suggestion
   request state live in the panel store; the runtime owns the suggestion request timeout, abort
   controller and stale answer rejection by repository generation, target root and request id;
   removing a suggestion's target repository clears its active state and aborts its controller.
   Branch checkouts and commit-row
   reference forms use the same write events and effects: the model chooses the command, notice,
   branch cache reset or reload, and target reference prompt id; the write runtime validates the
   scope and calls the read runtime's branch service to reset or reload the cached list, then
   awaits status and history refreshes before releasing the lock. Source Control menu writes,
   confirmations and forms use
   the same events: the model maps each row to a write command, confirmation or prompt, decides
   branch, upstream and rebase guards, clears the invoking menu, and asks the runtime for branch
   cache invalidation and status/history refreshes. The shared remote variants (`fetch` and its
   prune/all siblings, pull/pull-rebase/push/sync, targeted pull/push, tag pushes and checkout)
   share the same write commands and scope checks rather than a hook-side command runner.
   The Source Control menu's five lazy lists live in the panel store's `scmLists` slice. The
   model starts a round on the Workspace or repository menu open edge and on a repository
   identity refresh while the menu stays open, cancels it when the menu closes, and emits
   scoped read effects; the read runtime runs one `branches` RPC for both branch lists plus
   independent `tags`, `stashes` and `remotes` reads, aborts superseded rounds and drops stale
   answers by `repoKey`, `repoId`, `epoch` and request id.
7. Menus capture target values; actions travel through the menu bus guarded by Session id, panel id, busy
   state and repository generation. A menu invoked inside a Workspace repository block carries that
   repository's `repoKey` through the target value, bus command and pure menu dispatcher, which
   resolves that repository's files and routes stage/unstage/ignore/discard confirmations and diff
   opening to it; unknown targets do nothing and never fall back to the active repository. The
   commit action menu is owned by the repository whose box opened it (`workspace.commitMenuKey`)
   and a single panel surface holds at most one open commit menu. Panel dropdowns share
   `panel/menu-popover.tsx` (opening focus on
   the first available row, arrow/Home/End/type-ahead navigation, in-place group expansion, Escape
   focus return and outside-press dismissal). Prompts, menus and the covering details/output card are
   mutually exclusive through pure `panel/surfaces.ts` transitions. An active prompt is modal: its
   `FloatingPanel` traps Tab, handles document Escape with IME and busy guards, and `PromptLayer` makes
   the other panel root siblings inert and `aria-hidden` until the prompt closes, restoring their
   previous values immediately. `panel/focus-origin.ts` resolves a focused menu item to the trigger
   that owns its menu and returns restored focus after the closing render commits, skipping detached
   controls and newer live prompts. The output card reads one
   Session's `git`, `commit` or `plugin` channel and can clear it without running Git. The change view,
   display order and the three partition visibility flags (`Repositories` off by default) live in the
   loader row's profile record.

## Remote data flow

Fetch, pull, push, sync, publish, tag, remote and remote-branch operations run through the same guarded
RPC with literal argument vectors, longer bounded timeouts, terminal prompts disabled and
`GIT_MERGE_AUTOEDIT=no`. Remote listings redact userinfo, credential-like query parameters and local
absolute paths without changing stored configuration or URLs used by Git. Publish prefers `origin`,
offers a choice or reports that none exists. Pull merges, Pull (Rebase) rebases, Sync stops before pushing
if its pull fails, and a failed network action still refreshes status so conflicts and partial refs
appear. Row sync actions and divergence come from `repository-sync-states`: at most 64 `repoId`s and four
concurrent probes per request, a names-only branch/upstream read, a five-second per-root cache
invalidated by branch/remote/ref writes and a filesystem fingerprint. The panel keeps those rows in
the store's `repositorySync` slice: while the Repositories partition is shown, the visible list
starts one batch read through the read runtime (the model invalidates and cancels when visibility or
the list changes), success replaces the rows, failure keeps the requested identities' previous
states, and the selected repository's live status and remotes are remembered as its override.

## Runtime contracts

**Trust and identity.** Both routes sit behind the local trust fence (`src/host/http/trust.ts`) and Host
admission. Session ids and Host-assigned `repoId` values are addressing/directory namespaces, not
per-Session authentication; a trusted local Peer that knows a Session id can address it, so the plugin
is not a multi-user isolation boundary on a shared Host. A `repoId` is issued by the Host for one
plugin instance: an authenticated, deterministic AES-256-GCM ciphertext of the Session identity and
the canonical repository root, keyed and nonced from HMAC-derived subkeys of a random per-instance
secret and encoded as unpadded base64url. Repeating discovery for the same Session and root returns
the same opaque token, the token contains no plaintext path, and a fresh secret on plugin reload makes
every identity from an earlier instance fail authentication. The directory is stateless — no identity
table, LRU, counter or eviction — and repository generations are not distinguished, so a repository
removed and recreated at the same canonical root keeps resolving under the same identity for that
instance. Every resolution authenticates the token, requires it to name the requesting Session in a
canonical base64url spelling, and rechecks that the canonical root still exists, is a repository
root, still canonicalizes to the same path, and lies in the allowed scope (the repository containing
the Session directory or one below it). Unknown, foreign, cross-session, cross-instance, tampered,
malformed, moved, removed and out-of-scope identities all answer the same `repository-not-found`
(404) without a path fallback. The browser uses canonical roots returned by discovery or status only
to match its local selection and open diff tabs; roots are never accepted by the Host as repository
addresses. Input bounds are sized for these path-bearing identities: one `repoId` is at most 8,192
characters (enough for a 4,096-byte POSIX canonical root, the Session identity and AEAD framing with
margin, and longer Windows paths without the body cost of 32K extended-length paths), a
`repository-sync-states` batch carries at most 64 identities (a full 50-repository discovery answer
with headroom, keeping the worst-case batch of maximal identities under the request-body cap), and
request bodies are capped at 1 MiB. The batch and body caps trade a lower ceiling than short
counter-like identities would allow, keeping path-bearing authenticated identities bounded without
paying multi-megabyte body limits for listings discovery rarely sees.

**Routes and admission.** `POST /api/dsh-git-sidepanel/rpc` and `GET`/`HEAD /api/dsh-git-sidepanel/health`.
The fence requires a loopback socket/Host, the `x-dsh-git-sidepanel: 1` header, no forwarding headers and
same-origin markers. Both routes declare `auth: 'required'`; the Host admits an owner Peer before the
handler runs, and the handler applies the local trust fence before reading a body or running Git.

**Git execution.** Git runs with argument vectors, never through a shell; literal pathspecs; inherit nothing from `GIT_*`
(case-insensitive on Windows); set `GIT_TERMINAL_PROMPT=0`, `GIT_MERGE_AUTOEDIT=no`,
`GIT_OPTIONAL_LOCKS=0`, `GIT_PAGER=cat`, `LC_ALL`/`LANG=C`; pass `--literal-pathspecs` and
`-c core.fsmonitor=false`. Local hooks, credential helpers, transports and normal Git configuration
remain trusted user configuration and are not sandboxed. Timeouts, output limits and request
cancellation stop the POSIX process group (bounded settle); failures carry structured `spawn`, `timeout`,
`output-limit`, `cancelled` or `exit` classification mapped to stable RPC codes (`git-unavailable`,
`git-timeout`, `git-output-limit`, `git-cancelled`, `git-command-failed`). Failure text and findings are
bounded and redacted for credentials and absolute paths.

**Browser loader and Slot.** The entry factory calls
`window.__ModuleLoader__.load({ id, factory })` and returns `{ inject, apply }`. It registers nothing and
touches no DOM outside `apply`; registrations use `ctx.effect` and style leases are shared across module
replacements. The platform supplies `react`; the only other runtime external is the guarded
`@deepseek-ai/dsh-client-ui-primitives` (file icon, native Toast wrappers and the settings form's
native Switch). The entry registers the
right-Sidebar tab types, titles, guide entry, optional shortcut, context-menu actions, preference source,
config-form binding and the shared base stylesheet. The keyed `sidebar.right.pane.tab` bodies for Git and
diff and the config form point at lazy wrappers rather than the real components, so startup materializes
no panel, diff or AI-settings code. `dsh.client.immediately` stays `true`; it controls the prefetch
phase, not whether a body is split into a lazy chunk. The settings wrapper renders nothing for a bundle
detail page about another bundle before it asks for its chunk, so only this plugin's own Settings tab
materializes the form.

Each lazy wrapper requests its chunk only when first mounted, using the loader-injected `require` face
and the literal `require.async('./client.panel.js')`, `./client.diff.js` or `./client.settings.js`
(typed in `src/client/lazy/require.ts`). While pending it renders a localized loading state; on rejection
it renders the localized failure message with a Retry button that starts one fresh request; a result that
settles after unmount is ignored. Each chunk entry registers with
`window.__ModuleLoader__.load({ id, chunk, deps: [], factory })` and the Host serves the chunk by its
file name on demand; the entry never imports the feature source or feature CSS directly. A chunk exports
the real component together with the CSS text of its feature styles. `ChunkBoundary` installs that CSS
under the `panel`, `diff` or `settings` lease key for as long as the loaded component is mounted and
releases it on unmount. Chunks keep the same externals and classic JSX transform as the entry.

`props.useContextMenu` is bound once in `useMemo`; classes are CSS Modules scoped; visible copy comes
from the bound `gitSidepanel` dictionaries.

**Output channels.** Per plugin instance, Session label and channel (`git`, `commit`, `plugin`; default
`git`), capped at 1,000 entries each. Reads use a cursor and clear only the named Session's channel. Every
retained entry carries a Session label; entries without one are dropped. Git entries log redacted command
lines, duration, exit code and the first stderr line (never stdout); commit entries log route, counts,
timing and failures; plugin entries log a stage and reason code/size, never headers or bodies. Watcher
failures are recorded once per subscribed Session with known repository paths replaced. A repository
whose watcher is unavailable stays on the fallback state for its current subscriptions, so later polls
do not repeat discovery, setup or warnings until the last subscription ends.

**Plugin and AI commit settings.** The Host exports the loader row's schemastery `Config`; `aiCommit`
resolves to a stable reference read once per request, so saved changes reach the next request without
reapplying. The browser exports no `Config`. When the Host exposes `configForms`, the browser half
registers the form in the bundle detail page's Settings tab through the `plugins.bundle.settings` list
slot with the bundle subject; an older Host without that slot keeps the `plugins.row.config`
registration under `<package>#<row id>`. A Host with the Settings tab declares both slots together and
the form drops the row fallback, so the form appears only in the Settings tab. It edits both the
`aiCommit` section and the volatile `diff.lineWrap` switch; open diff tabs subscribe to the same
settings form through their line-wrap preference source. `ai-commit-prompt` and `ai-commit-models`
answer without a repository or model call. Streaming generation has a hard deadline and a
32,000-character output cap. The line-wrap switch is the host's native `Switch`; the rest of the
form keeps the plugin's own controls and layout.

**Supported DSH lines.** `engines.dsh` is
`>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`; the 0.4 branch states the
prerelease lower bound explicitly because SemVer excludes a prerelease unless a
comparator names its major.minor.patch. Peer React is `^19.3.1`; the optional
primitives peer shares the same DSH range and is declared in `dsh.client.external`
so the loader orders its row first. The 0.4.0-alpha.1 upgrade changes Agent
scoped dispatch, auxiliary model settings, workspace environments and Cordis
listener and service-key forms, none of which this bundle uses; the Host and
browser services it reads keep their contracts. JSX uses the classic
`React.createElement`/`Fragment` transform. The Host reads projections through
`getProjections`.

## Styles

Standard CSS Modules are compiled by Lightning CSS through `scripts/css-modules-plugin.ts`; each
`.module.css` exports scoped CSS text and a class map. `src/client/styles/index.ts` concatenates only the
shared base modules (foundation, controls, chrome, menus, forms, states, overlays) in cascade order; the
entry installs that text under the `base` lease key through `ctx.effect`. Feature styles sit beside their
component and are assembled by the owning chunk entry in `src/client/chunks/*`: the panel chunk carries
commit box, commit details, picker, sync status, repositories, output and graph styles, while the diff
and settings chunks carry their panel styles. A chunk exports its feature CSS text, and `ChunkBoundary`
installs it under the `panel`, `diff` or `settings` key while the real component is mounted, releasing it
on unmount. `styles.ts` keeps one keyed `<style data-plugin="dsh-git-sidepanel" data-style-key="...">`
lease per document and owner key, refcounted and shared across module replacements (a table left by the
older single-stylesheet build is adopted as the `base` lease); a tag is removed only after its last hold
and only when created by the plugin. Shared primitives live under `src/client/styles/`. See
[the style guide](STYLE.md) for authoring rules and manual verification.

## Build and quality gates

TypeScript is strict, no-emit and includes source, scripts, tests and browser TSX.
esbuild targets ES2022 and emits self-contained ESM for the Host and a CJS loader wrapper for the browser
entry and each lazy chunk. Every artifact keeps its source map beside it in the checkout, ignored by Git,
while published artifacts strip the map link and the package excludes maps. `@deepseek-ai/schemastery` is
the Host entry's only non-builtin external and is a peer dependency supplied by DSH (with a dev dependency
for local builds and tests); React and the UI primitives stay external on the browser half, including in
chunks.

`scripts/build.ts` builds the three chunks first, validates each registration (`chunk` name, empty
`deps`, real component and `CSS` exports, required feature sources, no repeated base CSS), and hashes
each published chunk artifact with SHA-256. The ordered digest is written into the `client.js` banner
before the entry builds, so any chunk change produces a new entry revision; the Host's chunk route serves
the chunk files on demand and the new entry never points at a chunk that is not written yet (publishing
writes chunks before the entry). Entry validation rejects literal `require.async` calls that are missing,
bundled feature sources from `panel/views`, `panel/hooks`, `diff` or `settings`, leaked feature CSS text
and undeclared host externals. `build.ts --check` compares every entry and chunk artifact read-only
without rewriting stale output; `--watch` serializes complete pipeline rebuilds (chunks, digest, entry,
Host) and publishes only a full validated set. The build also validates wrappers, externals, source maps
and the classic JSX transform.

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm check        # typecheck, Biome, test:run, build --check (does not rebuild)
pnpm test         # build, then the node:test suite
```

- **Tests**: a small local `node:test` suite, with no DOM or browser environment:
  `test/git-rules.test.ts` covers pure Git parsing and commit-graph rules; `test/host.test.ts`
  drives the main Host flows over the loopback RPC route with real temporary Git repositories;
  `test/safety.test.ts` locks the trust fence, Session/repository identity scoping, Git process
  isolation, option-shaped input, redaction and bounded failure text. Panel behavior is covered by
  pure-model and in-process runtime tests: `test/panel-state.test.ts` covers the store surface,
  pure transitions, the single busy lock, repository-switch resets, confirmation flow and runtime
  scope/abort/disposal; `test/panel-read-state.test.ts` covers discovery/status/history/live and
  branch-list model transitions and read-runtime queue, retry and stale-answer lifecycles;
  `test/panel-write-state.test.ts` covers write intent/result transitions, commit decisions,
  confirmations, branch checkout and reference-form decisions, suggestions and write-runtime
  scope; `test/panel-view-state.test.ts` asserts
  narrow selectors return the same slice or primitive for the same state and covers view intent
  events; `test/panel-remote-state.test.ts`, `test/panel-scm-forms.test.ts` and
  `test/panel-scm-commands.test.ts` cover remote reads/writes, Source Control forms and the
  Source Control menu's guards, confirmations, inherited remote/checkout mappings and runtime
  scope; `test/panel-scm-lists.test.ts` covers the Source Control menu lazy-list slice, its
  open-edge/identity/reload triggers, cancellation, retries and read-runtime scope;
  `test/panel-repository-sync.test.ts` covers repository-row sync states and the
  read-runtime abort/stale-answer lifecycle; `test/panel-card-reads.test.ts` covers commit-details,
  commit-expansion file-list reads (sorting, truncation, collapse/retry/switch/dispose abort,
  stale-effect drops and hook boundaries) and output-channel read/poll/clear lifecycles;
  `test/panel-multi-repository.test.ts` covers multi-selection rules and normalization, multi-select
  discovery/workspace entry reconciliation, per-repository Workspace status lifecycle, scoped
  drafts/writes/commit-all confirmations, scoped post-write refresh, non-active identity recovery,
  mid-write deselection lock release and suggestion abort on deselection;
  `test/panel-architecture.test.ts` guards the pure model's imports and side-effect
  freedom, the three-method store surface and slice identity contract, the removed
  request/presentation factories, aggregate feature hooks and write adapters, GitPanel's import
  boundary, the top-level views' narrow selectors/feature contexts without runtime/scm props,
  the views' no-runtime/no-RPC boundary, and the hooks' no-direct-RPC/removed-guards boundary.
  `test/support/git-repo.ts` and
  `test/support/host.ts` are the only shared helpers; tests clean up in `after()`. Keep test
  doubles out of the main paths.
- **Manual checks**: UI, live refresh, AI commit messages and browser appearance are checked by hand
  in an installed DSH when the interface or its interactions change, and before a release; they are
  not part of the fixed PR gate; the checklist includes first-open chunk requests, retry after a failed
  chunk load and chunk-change reload verification. Follow the
  [manual checklist in CONTRIBUTING](CONTRIBUTING.md#tests).
- **CI**: `.github/workflows/check.yml` runs a frozen install, `pnpm build` and `pnpm check` in a
  single Ubuntu job on Node 24. Failures block the run.
- **Release**: `prepublishOnly` runs `pnpm build && pnpm check`. Publishing is a manual `pnpm publish`
  (stable `X.Y.Z` under `latest`, previews `X.Y.Z-dev.N` under `dev`), followed by pushing `vX.Y.Z`;
  `release.yml` reruns the build, check and notes composition, then creates or refreshes the GitHub
  Release. No registry credentials live in CI; internal guides, source, tests and maps never ship.

## Adding code

### Adding an interaction

Move stateful panel behavior through the single store loop rather than adding local state to a view
or request logic to a hook:

1. **Add the event union:** extend `PanelEvent` in `panel/model/events.ts` (re-exported by
   `panel-model.ts`) with the intent or result event and its typed fields.
2. **Add the pure transition:** handle the event in the owning slice's transition. Check guards
   first (busy lock, repository key/epoch, request id, operation id), return the unchanged state
   when rejected, update only that slice when accepted, and return the effects the runtime must run.
3. **Execute the effect in the runtime:** run it in `panel-read-runtime.ts` or
   `panel-write-runtime.ts` (with `panel-runtime.ts` bookkeeping for abort tracking/scope). Carry
   the scope (`repoKey`, `epoch`, request id and `operationId` when a write holds the lock), own the
   RPC call, AbortController, timer and promise queue there, and validate the scope before
   dispatching a result event.
4. **Return the result event:** use the same ids. The pure transition accepts only current results
   (dropping stale generation, request or operation answers) and atomically performs the follow-up
   state change and effects, such as releasing the busy lock or refreshing status and history.
5. **Bind the view narrowly:** read only the needed slice with `usePanelSelector`/a selector hook
   and dispatch with `usePanelDispatch`, a surface binding or the feature's narrow context hook. If
   the interaction needs a feature binding with side effects or browser-owned state, add that
   binding once in `usePanelRuntime`, wrap it in its own provider in `GitPanel` and consume it
   through `panel-feature-context.tsx`; never add a combined runtime/scm prop. Keep derived display
   data (rows, trees, filtered lists) in `useMemo` over selected slices, not inside selectors.

Boundaries:

- **DOM, focus, scroll and input-only state do not enter the store.** Hover, focus origin and
  restoration, scroll positions and input values that never cross views stay in refs, components
  and hooks. The store holds model state transitions need (surfaces/prompts, selected repository,
  drafts, busy lock, failures, cached read slices).
- **Selectors return an existing slice or a primitive.** Never build a new array, object, map or
  set per selector call, or `useSyncExternalStore` re-renders every time. There are currently no
  selector functions that return new derived arrays; derive lists in hooks.
- **Do not add parameter-bag hooks, aggregate feature hooks or a god store.** Add a small slice,
  selector and transition plus a narrow controller. Feature providers hold one feature's value
  only; never pass a whole `PanelState`/runtime or a cross-feature bundle. The public store remains
  only `getState`, `subscribe` and `dispatch`.
- **Keep the model pure.** `panel-model.ts` and `panel/model/*` import no React, caller, locale,
  timer, hook or store; effects are data executed by the runtime. `data/caller.ts` remains the only
  `fetch` site, views never import runtimes or call RPC, and visuals live in views.
- **Do not reintroduce hook-side reads or state copies.** All panel read/write slices (including
  commit details, commit expansion and output channels) run through the model/runtime loop; do not
  copy a direct-caller pattern, AbortController, request counter or read-result mirror into hooks
  or views. Add new work with the recipe above, and never reintroduce a hook-side write wrapper or
  a busy/confirm ref mirror.

Other conventions:

- New pure rules get a focused test; graph changes keep the Code OSS graph rules covered in
  `test/git-rules.test.ts`. Add a focused panel test for a new slice, transition, runtime path or
  architecture boundary (`test/panel-*.test.ts`).
- Menu commands are model events plus view rows; `panel/commands/*` holds only pure vocabulary
  and notice keys, while the model owns guards, busy lock, notices and refresh effects.
- Keep async scope checks, request counters and aborts in the read/write runtimes; hooks only
  dispatch intents or call runtime services for browser lifecycle. Keep an eye on errors, abort
  paths and stale-repository answers. `panel/async-guard.ts` stays a pure helper for the settings
  page, not a hook-side async guard layer.
- Add a component stylesheet beside it and shared primitives under `src/client/styles/`; route
  feature CSS through the owning chunk entry under `src/client/chunks/*` rather than the base
  index, and give a new heavy surface a chunk entry plus lazy wrapper. Verify visual and loading
  changes by hand in an installed DSH, including the chunk's first open and failure/retry states.
- Extend shared DTOs and validate Host inputs before adding an RPC operation; run
  `pnpm build && pnpm check`, plus the manual checklist in
  [CONTRIBUTING](CONTRIBUTING.md#tests) when registration, menus or other interactions change.
