# Architecture

`dsh-git-sidepanel` is one DSH bundle with two runtime halves and shared **type-only** wire contracts:

- **Host**: `src/host-entry.ts` + `src/host/**`, bundled to Node ESM `index.js`.
- **Browser**: `src/client-entry.ts` + `src/client/**`, bundled to the wrapped DSH artifact `client.js`.
  React stays external and comes from the platform.
- **Wire types**: `src/shared/git.ts`; type-only imports disappear from both builds, so the browser never
  imports Host execution code.

`pnpm build` generates both entries and their source maps; Git ignores them. The npm package ships the
JavaScript entries without maps or a map link, plus `cordis.patch.yml`, `icon.svg`, `locale/*.json`, both
READMEs and their `assets/` images, `LICENSE` and `THIRD-PARTY-NOTICES.md`. It excludes source, tests,
internal guides (`docs/`, `.spec-driven-dev/`), scripts and source maps.

## Directory map

```text
src/
  host-entry.ts, shared/git.ts    guarded routes/envelopes; type-only wire DTOs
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
    output.ts, failure-text.ts, errors.ts, request-signal.ts    Session-keyed logs, redaction, typed failures, cancellation
    ai-commit-{settings,models}.ts, suggest.ts                  AI settings, model routes, prompt/streaming
  client-entry.ts                   browser exports only
  client/
    plugin.ts, titles.tsx, constants.ts, locale/{en,zh}.ts      registrations, Sidebar tabs/guide/shortcut/menus, limits, dictionaries
    styles.ts, styles/              stylesheet lease, shared modules, cascade order, cx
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
  build.ts, css-modules-plugin.ts  esbuild targets/watch/read-only check; Lightning CSS adapter
  contract-profiles.ts, contract/<profile>/, prepare-contract.ts, verify-contract.ts
                                   supported DSH profile pins, locked templates, prepare/verify
  dsh-test/{config,provision,instance}.ts
                                   real-DSH environment validation, provisioning, isolated instance
  e2e.ts                            Playwright wrapper with workspace browser cache
test/
  *.test.ts, unit/, ui/             Host-route edge cases, tooling, pure unit and jsdom rendered-UI behavior
  dsh/                              real-DSH Host integration specs and support
  e2e/                              real-DSH Chromium specs and support
  support/                          failure/race doubles, fixtures, shared support, graph oracle
```

## Dependency direction

- Host and browser code never import each other at runtime; `src/shared/` is imported type-only. Pure
  client modules (`git/format`, `git/list`, `git/tree`, `git/repository-tree`, `git/graph`, `menu/anchor`,
  `panel/split`, `panel/scroll`, `panel/autosize`, `panel/change-*`, `panel/picker-filter`,
  `panel/repository-tree-state`, command tables, dialog vocabularies) import no React, no `ctx` and no
  request layer.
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
5. The commit graph is a Code OSS `scmHistory.ts` port in `git/graph.ts`, checked against a literal
   transcription in test support. The full list draws one path layer per color and stroke width; rows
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

**Browser loader and Slot.** The factory calls `window.__ModuleLoader__.load({ id, factory })` and returns
`{ inject, apply }`. It registers nothing and touches no DOM outside `apply`; registrations use
`ctx.effect` and style leases are shared across module replacements. The platform supplies `react`; the
only other runtime external is the guarded `@deepseek-ai/dsh-client-ui-primitives` (file icon and native
Toast wrappers). The bundle registers the right-Sidebar tab types and keyed `sidebar.right.pane.tab`
bodies/titles for Git and diff, a guide entry, and optional shortcut, context-menu and config-form
bindings. `props.useContextMenu` is bound once in `useMemo`; classes are CSS Modules scoped; visible copy
comes from the bound `gitSidepanel` dictionaries.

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
`.module.css` exports scoped CSS text and a class map. `src/client/styles/index.ts` concatenates modules
in cascade order and `styles.ts` injects one stylesheet per document under a refcounted lease. Feature
styles sit beside their component; shared primitives live under `src/client/styles/`. See
[the style guide](STYLE.md) for authoring rules and tests.

## Build and quality gates

TypeScript is strict, no-emit and includes source, scripts, tests, browser TSX and `playwright.config.ts`.
esbuild targets ES2022 and emits self-contained ESM for the Host and a CJS loader wrapper for the browser;
both maps embed sources but the published artifacts strip the map link. `@deepseek-ai/schemastery` is the
only runtime dependency and the Host entry's only non-builtin external; React and the UI primitives stay
external on the browser half. The build validates wrappers, externals, source maps and the classic JSX
transform, and `build.ts --check` verifies freshness without writing.

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm check        # typecheck, Biome, test:run, build --check (does not rebuild)
pnpm test         # build, then unit and jsdom UI tests
pnpm test:dsh     # real-DSH Host integration (needs dedicated DSH and DSH_TEST_* below)
pnpm e2e:install  # once: Chromium under .temp/cache/ms-playwright
pnpm test:e2e     # rebuild artifacts, then real-DSH Chromium E2E
node --import tsx scripts/prepare-contract.ts --profile 0.3
DSH_ROOT="$PWD/.temp/dsh-contract/0.3" pnpm verify:contract --profile 0.3
node --import tsx scripts/dsh-test/provision.ts --bootstrap-from <dsh install root>
```

- **Tests**: `node:test` across `test/*.test.ts`, `test/unit/*.test.ts` and `test/ui/*.test.ts`. Pure unit
  tests need no build, DOM or Git; portable Host-route tests use real temporary Git repositories and
  clean up in `after()`. They keep only edge cases, error paths and failure/race injection the real Host
  cannot be driven into; do not duplicate behavior covered by `test/dsh/*.test.ts`. jsdom rendered-UI tests mount the built bundle with real React 19 +
  ReactDOM (`createRoot`/`act`) in a real jsdom document; their remaining doubles exist only for
  deterministic failure and race injection where the real Host cannot be driven into the state.
  `test/css-modules.test.ts` covers Lightning CSS compilation, scoping, `:global` and `composes`, and
  ref writes stay out of render. jsdom menu tests keep only the minimal recorder/capture seam and
  plugin pure logic; real Host menu gestures, ordering, disabled rows, focus restoration and native
  Toasts live in `test/e2e/menus.spec.ts` and `test/e2e/panel.spec.ts`; `test/support/fixtures.ts`
  only supplies render inputs for jsdom tests.
- **Real-DSH Host integration**: `test/dsh/*.test.ts` (`pnpm test:dsh`) runs `node:test`, with each test
  file starting a dedicated real DSH 0.3.x instance, a `git-sidepanel-test` profile linking this checkout and
  temporary Git repositories. It covers smoke loading, trust fence/admission, Sessions, repositories,
  configuration, mutations, watching and output channels; see [Real-DSH test infrastructure](#real-dsh-test-infrastructure).
- **E2E**: `@playwright/test` + real Chromium against the real DSH page, theme and menus, with each spec
  starting its own dedicated DSH instance and temporary Git repositories. Coverage includes
  DOM/focus/keyboard, real Git state, live tabs, themes, computed
  layout/styles and reduced motion. Reports, traces and screenshots stay under `.temp/e2e/artifacts`; a
  missing browser fails with the install command. CI runs it in its own Ubuntu job.
- **Contract profile**: `scripts/contract/0.3/` commits `package.json` and `package-lock.json` for 0.3
  only: DSH client registries `0.3.0-rc.4` with React/ReactDOM `19.3.1` and Zod `4.6.6`.
  `prepare-contract.ts --profile 0.3` copies the template to `.temp/dsh-contract/0.3` and runs
  `npm ci --ignore-scripts` with the npm cache under `.temp/cache/npm`. `verify-contract` needs an
  explicit `--dsh-root` or `DSH_ROOT`, validates installed versions, renders registered components with
  the profile's real React/ReactDOM and checks the 0.3 Host admission shape.
- **CI**: `.github/workflows/check.yml` runs `pnpm build` + `pnpm check` on Ubuntu Node 24/26, Windows
  Node 24 and macOS Node 24. Separate Ubuntu jobs run the 0.3 contract profile, the real-DSH Host
  integration suite and real-DSH Playwright E2E; the real-DSH jobs provision a dedicated DSH 0.3.x copy
  and set `DSH_TEST_INSTALL_DIR`/`DSH_TEST_HOME`. Failures block the run.
- **Release**: `prepublishOnly` runs `pnpm build && pnpm check`. Publishing is a manual `pnpm publish`
  (stable `X.Y.Z` under `latest`, previews `X.Y.Z-dev.N` under `dev`), followed by pushing `vX.Y.Z`;
  `release.yml` reruns the 0.3 contract profile, build, check and notes composition, then creates or
  refreshes the GitHub Release. No registry credentials live in CI; internal guides, source, tests and
  maps never ship.

## Real-DSH test infrastructure

- `scripts/dsh-test/config.ts` resolves and validates the dedicated real-DSH environment before any
  test process starts. `DSH_TEST_INSTALL_DIR` must name a DSH 0.3.x installation root containing
  `node_modules/@deepseek-ai/dsh/lib/bin.js`; `DSH_TEST_HOME` must name a dedicated data root outside
  the daily home (`~/.dsh`, `DSH_HOME`), daily installation and the test install copy. Missing
  variables, versions outside 0.3.x or unsafe paths throw `DshTestConfigError` with provisioning
  instructions; there is no silent skip or fallback. Optional knobs: `DSH_TEST_NODE` (or
  `DSH_NODE_EXECUTABLE`), `DSH_TEST_KEEP=1`, `DSH_TEST_STARTUP_TIMEOUT_MS` and
  `DSH_TEST_STOP_TIMEOUT_MS`.
- `scripts/dsh-test/provision.ts` copies an installation read-only with
  `node --import tsx scripts/dsh-test/provision.ts --bootstrap-from <install root>` (also exposed as
  the `dsh-test:provision` script). The destination defaults to `<DSH_TEST_HOME>/../install`;
  `--install`, `--home` and `--force` override or replace it. The copy records `install.json`, leaves
  the source untouched and refuses destinations that overlap the source, the daily home or the daily
  installation.
- `scripts/dsh-test/instance.ts` starts one isolated real DSH Web instance per run: its own
  `DSH_HOME` under `<DSH_TEST_HOME>/runs/<timestamp>-<random>`, a `git-sidepanel-test` profile linking
  this checkout, a `token`→cookie exchange, plugin RPC and DSH Remote API clients, and cleanup unless
  `DSH_TEST_KEEP=1`. `test/dsh/` uses it with temporary Git repositories under
  `.temp/dsh-test/repos`; `test/e2e/` uses the same instance for Playwright against the real page.
  Scratch layout is `.temp/dsh-test/{install,home,repos}` with per-run directories under
  `<DSH_TEST_HOME>/runs`, plus `.temp/e2e/artifacts`.

## Adding code

- New pure rules get a unit test; graph changes keep the Code OSS equivalence oracle green.
- New state/request logic belongs in a hook; new rendering belongs in a view. Menu commands are entries
  in `panel/commands/*` plus view rows, reusing the shared runner, guards, busy lock and notice path.
- Take async guards from `panel/hooks/guards.ts`; keep an eye on errors, abort paths and stale-repository
  answers.
- Add a component stylesheet beside it and shared primitives under `src/client/styles/`; verify visual
  changes in `pnpm test:e2e`.
- Extend shared DTOs and validate Host inputs before adding an RPC operation; run `pnpm build && pnpm check`,
  plus the 0.3 contract profile and the real-DSH Host integration/E2E suites when registration or menu
  boundaries change.
