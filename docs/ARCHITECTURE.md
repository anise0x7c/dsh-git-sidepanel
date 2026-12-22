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
`cordis.patch.yml`, `icon.svg`, `locale/*.json`, both READMEs and their `assets/` images, the localized
plugin detail documents and preview images under `docs/`, `LICENSE` and `THIRD-PARTY-NOTICES.md`. It
excludes source, tests, internal contributor guides (`docs/ARCHITECTURE.md`, `docs/STYLE.md`,
`.spec-driven-dev/`), scripts and source maps.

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
    repositories.ts, repository-directory.ts    filesystem discovery and per-instance authenticated repository identities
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
    host-file-icon.tsx, icons.tsx, toast/, settings/            guarded host primitives, icons, notice store, AI settings page
    panel/GitPanel.tsx              Slot body; thin assembly over hooks and views
    panel/hooks/, guards.ts         state/requests/live updates/menus/layout; shared async guards
    panel/views/, commands/         surfaces and feature CSS modules; pure command tables/runner
    panel/*.ts                      pure rules: surfaces, split, scroll, autosize, change grouping,
                                    picker filter, repository tree, dialogs, preferences
    panel/{controls,rows,Section,FloatingPanel,menu-popover}.tsx    shared presentational primitives
    diff/                           diff panel, pure line rendering, stylesheet
scripts/
  build.ts, css-modules-plugin.ts  entry/chunk targets, chunk digest, watch/read-only check; Lightning CSS adapter
test/
  git-rules.test.ts                 pure Git parsing and commit-graph rules
  host.test.ts                      main Host flows over the loopback route with real temporary Git repos
  safety.test.ts                    trust fence, identity scoping, Git isolation, redaction
  support/{git-repo,host}.ts        temporary Git repositories and minimal loopback Host helpers
```

## Dependency direction

- Host and browser code never import each other at runtime. `src/shared/git.ts` is imported type-only;
  `src/shared/failure-text.ts` is a pure, Node/DOM-free runtime module bundled independently into each
  half (the Host supplies options, the browser uses defaults). Pure client modules (`git/format`,
  `git/list`, `git/tree`, `git/repository-tree`, `git/graph`, `menu/anchor`, `panel/split`, `panel/scroll`,
  `panel/autosize`, `panel/change-*`, `panel/picker-filter`, `panel/repository-tree-state`, command tables,
  dialog vocabularies) import no React, no `ctx` and no request layer.
- Views render and dispatch; hooks own requests and state; only `data/caller.ts` calls `fetch`. The Host
  validates untrusted request fields at the boundary instead of relying on TypeScript types.
- The trust fence, body reader, Session resolution, failure text and request-signal
  scope stay leaves with optional reporters rather than importing the output module. DSH interfaces are
  local structural subsets of the installed API, not runtime imports; type-only view/hook contracts are fine.

## Data flow

1. The keyed `sidebar.right.pane.tab` Slot supplies Session identity, translation, tab-info and
   context-menu hooks. The panel gets a Session-addressed caller for `/api/dsh-git-sidepanel/rpc`.
2. On open, `repositories` discovery returns the containing repository and bounded descendants (four
   levels, 50 repositories / 5,000 directories; no symlinks, hidden directories, `.git` or `node_modules`).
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
   original failure. A late failure from a repository the user already left neither rediscovers nor
   changes the current selection. Selection falls back to the containing repository or first sorted
   entry — reporting the repository unavailable at most once per selection — only when the root is
   actually absent from discovery.
3. Each mounted panel draws a random `git-panel-<token>` identity, so tabs and remounts never collide.
   `useLiveUpdates` subscribes the selected `repoId` to the Host watch registry, polls working-tree/index
   and reference counters about every 700 ms while visible (at most one poll and its refresh in flight),
   and falls back to the 5-second status check while watching is unavailable. Hiding, switching or
   unmounting aborts pending polls; a rediscovered identity refreshes the subscription target and
   unmount releases the current one.
4. Status reads are serialized and report merge, rebase, cherry-pick or revert state. A full untracked
   listing over the output bound retries in collapsed-directory form and marks the payload so the UI can
   explain it; staging or discarding a collapsed directory stays safe and keeps ignored files. History
   loads 60 commits per page under a 600-commit total bound; reaching the end of the graph pane asks for
   the next page. The client tags history by canonical repository root and identity, aborts superseded
   reads and drops late answers on switches.
5. The commit graph is a Code OSS `scmHistory.ts` port in `git/graph.ts`, covered by focused pure-rule
   tests in `test/git-rules.test.ts`. The full list draws one path layer per color and stroke width; rows
   carry nodes and expanded change-row padding. Commit metadata and files load lazily for the details
   card and expanded commits.
6. Change actions share one busy lock, confirmation, failure handling and post-write status refresh.
   Staging, unstaging and discarding send literal repository-relative `{ path, origPath? }` entries;
   `discard` also names `side: 'worktree' | 'index'`. Worktree discard restores tracked files from the
   index and removes only Git-verified untracked paths; index discard restores from `HEAD` without
   touching working files. Multi-entry discard validates everything first, continues past per-entry
   failures and reports partial completion.
7. Menus capture target values; actions travel through the menu bus guarded by Session id, panel id, busy
   state and repository generation. Panel dropdowns share `panel/menu-popover.tsx` (opening focus on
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
invalidated by branch/remote/ref writes and a filesystem fingerprint.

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
`@deepseek-ai/dsh-client-ui-primitives` (file icon and native Toast wrappers). The entry registers the
right-Sidebar tab types, titles, guide entry, optional shortcut, context-menu actions, preference source,
config-form binding and the shared base stylesheet. The keyed `sidebar.right.pane.tab` bodies for Git and
diff and the config form point at lazy wrappers rather than the real components, so startup materializes
no panel, diff or AI-settings code. `dsh.client.immediately` stays `true`; it controls the prefetch
phase, not whether a body is split into a lazy chunk.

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
failures are recorded once per subscribed Session with known repository paths replaced.

**AI commit settings.** The Host exports the loader row's schemastery `Config`; `aiCommit` resolves to a
stable reference read once per request, so saved changes reach the next request without reapplying. The
browser exports no `Config`. When the Host exposes `configForms`, the page registers at `plugins.row.config`
under `<package>#<row id>`; `ai-commit-prompt` and `ai-commit-models` answer without a repository or model
call. Streaming generation has a hard deadline and a 32,000-character output cap.

**Supported DSH lines.** `engines.dsh` is `>=0.3.0-rc.4 <0.4.0-0`; peer React is `^19.3.1`; the optional
primitives peer shares the same DSH range and is declared in `dsh.client.external` so the loader orders
its row first. JSX uses the classic `React.createElement`/`Fragment` transform. The Host reads
projections through `getProjections`.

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
the only runtime dependency and the Host entry's only non-builtin external; React and the UI primitives
stay external on the browser half, including in chunks.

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

- **Tests**: a small local `node:test` suite:
  `test/git-rules.test.ts` for pure Git parsing and commit-graph rules, `test/host.test.ts` for the
  main Host flows over the loopback RPC route with real temporary Git repositories, and
  `test/safety.test.ts` for the trust fence, Session/repository identity scoping, Git process
  isolation, option-shaped input, redaction and bounded failure text. `test/support/git-repo.ts`
  and `test/support/host.ts` are the only shared helpers; tests clean up in `after()`. Keep test
  doubles out of the main paths.
- **Manual checks**: UI, live refresh, AI commit messages and browser appearance are checked by hand
  in an installed DSH when the interface or its interactions change, and before a release; they are
  not part of the fixed PR gate; the checklist includes first-open chunk requests, retry after a failed
  chunk load and chunk-change reload verification. See the [manual checklist](../CONTRIBUTING.md#tests).
- **CI**: `.github/workflows/check.yml` runs a frozen install, `pnpm build` and `pnpm check` in a
  single Ubuntu job on Node 24. Failures block the run.
- **Release**: `prepublishOnly` runs `pnpm build && pnpm check`. Publishing is a manual `pnpm publish`
  (stable `X.Y.Z` under `latest`, previews `X.Y.Z-dev.N` under `dev`), followed by pushing `vX.Y.Z`;
  `release.yml` reruns the build, check and notes composition, then creates or refreshes the GitHub
  Release. No registry credentials live in CI; internal guides, source, tests and maps never ship.

## Adding code

- New pure rules get a focused test; graph changes keep the Code OSS graph rules covered in
  `test/git-rules.test.ts`.
- New state/request logic belongs in a hook; new rendering belongs in a view. Menu commands are entries
  in `panel/commands/*` plus view rows, reusing the shared runner, guards, busy lock and notice path.
- Take async guards from `panel/hooks/guards.ts`; keep an eye on errors, abort paths and stale-repository
  answers.
- Add a component stylesheet beside it and shared primitives under `src/client/styles/`; route feature
  CSS through the owning chunk entry under `src/client/chunks/*` rather than the base index, and give a
  new heavy surface a chunk entry plus lazy wrapper. Verify visual and loading changes by hand in an
  installed DSH, including the chunk's first open and failure/retry states.
- Extend shared DTOs and validate Host inputs before adding an RPC operation; run `pnpm build && pnpm check`,
  plus the manual checklist when registration, menus or other interactions change.
