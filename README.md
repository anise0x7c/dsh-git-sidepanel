# dsh-git-sidepanel

[![AI-DECLARATION: copilot](https://img.shields.io/badge/䷼%20AI--DECLARATION-copilot-fee2e2?labelColor=fee2e2)](https://ai-declaration.md)
[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
[![License: MIT](https://img.shields.io/badge/license-MIT-3da639?labelColor=555)](LICENSE)

**English** · [中文](README.zh.md)

![The Source control panel in the right Sidebar, and the commit graph beside it](assets/cover.png)

A Git sidebar in the style of VS Code-family editors, with the workflow you
already know 😉.



## Features

- **Polished UI**: a Code OSS Git graph, the Host's file icons, near-native
  styling, native toasts, and floating panels with frosted-glass backdrops plus
  enter/leave animations.
- **Repository setup**: create a repository from a folder that is not one yet
  by confirming its initial branch and object hash algorithm (SHA-1 or SHA-256),
  with no starter files or initial commit; or clone a remote into a new folder.
- **Multiple repositories and views**: the toolbar menu can show a
  **Repositories** partition listing the Session directory's repository and
  work trees up to four levels below it, nested under their nearest enclosing
  repository with indentation only. Rows use Code OSS's repository glyph for
  ordinary repositories, its archive glyph for submodules and its worktree
  glyph for linked worktrees; a selected ordinary repository shows the tinted
  selected-repository icon, while selected submodules and worktrees keep their
  kind glyph tinted. Parent rows also offer a disclosure control
  to collapse or expand their subtree, and switch the whole panel — status,
  branch, graph, diffs and every Git action — to any discovered repository.
  The Repositories list is one roving keyboard tab stop: arrow keys move
  between rows, Left and Right collapse or expand a subtree or move to the
  parent or first child, Home and End jump to the ends, and the context-menu
  key opens that row's actions. A parent's disclosure stays available by
  pointer and keyboard while a write runs, collapsing or expanding its subtree
  without selecting a repository or running Git.
  Each repository row omits its path and places an adaptive action immediately
  left of its Source Control actions menu: the button is hidden without a
  remote, a detached HEAD or an unborn branch, runs Sync when the branch tracks
  an upstream, and runs Publish Branch otherwise, selecting that row's
   repository first when needed. The toolbar picker's branch summary and a
   tracked row's Sync action show ahead and behind with up and down arrows and
   counts; all Sync
  actions share a double-arrow icon, while Refresh keeps a single arrow. The
  menu opens from the trailing overflow control or a right-click.
  The Workspace menu and repository row menu omit Show Output, which remains
  in the toolbar menu.
  Discovery runs even while the Repositories partition is hidden, so a Session
  directory outside a repository opens on the first repository discovered
   below it instead of the no-repository state. The toolbar shows the selected
  repository and branch in one picker whose floating panel lists discovered
  repositories and the target repository's branches in two independently
  scrolling columns, stacking them when the panel is narrow. A filter narrows
  both columns, the arrow keys, Home and End move through each list while
  skipping unavailable rows, and the applied repository and current branch are
  marked. The checked-out branch row is marked current but disabled, so
  pointer and keyboard activation cannot trigger it. Choosing a repository or
  branch applies it at once while the panel stays open; Close or Escape only
  closes the panel.
  Repositories, Workspace and Commit graph can each be shown or hidden
  independently (Repositories is off by default); the choice is stored in the
  profile, and all repository operations are addressed by Host-assigned IDs.
- **AI commit messages**: one click writes a commit message from the changes,
  and the page behind the component's name on DSH's Plugins page configures
  the language, model, described changes and extra instructions.
- **Menus, prompts and keyboard access**: a dropdown menu focuses its first
  available command when it opens, moves with the arrow keys, Home/End and
  type-ahead while skipping unavailable commands, expands or collapses
  in-place groups with the arrow keys, and returns focus to its trigger on
  Escape.
  **Checkout to...** lists local and remote-tracking branches and tags directly
  under their headings, and opening one stash picker closes any other open
  stash picker so the same stash list is never repeated. Open prompts are
  modal dialogs: the panel behind them is inert and hidden from assistive
  technology, Tab and Shift+Tab stay inside the open prompt, Escape is handled
  across the document (cancelling only when idle and not during IME
  composition), and closing restores focus to the control or menu trigger that
  opened it. Each change row has a separate selection button for its diff, so
  its inline stage, unstage and discard controls activate on their own without
  opening the diff.
- **Restrained on purpose**: Git runs on the Host's RPC route with argument
  vectors, never through a shell. The plugin stores no credentials, discards
  inherited Git-specific environment variables, and disables repository
  fsmonitor commands, including during status polling. Normal local Git
  configuration still applies and remains trusted: configured hooks, credential
  helpers and transports can run commands or use stored credentials. The routes
  sit behind the Host's owner-Peer admission and the local trust fence;
  Session and repository ids are addressing and directory namespaces, not
  per-Session authentication, so any trusted local Peer that knows a Session id
  can address that Session. Do not deploy the plugin as multi-user isolation on
  a shared Host.



## Screenshots

![Whole layout](assets/full-ui-preview.png)

*The Source control tab in the right sidebar: workspace changes, the commit box,
and a commit graph with branch and tag badges.*



## Install and open

### 1. From a source checkout

Clone this repository, then install and build it with the pinned pnpm
(`pnpm install --frozen-lockfile && pnpm build`) before adding that directory
through **Plugins → Add plugin** in DSH, or `install_bundle` with the directory.
The generated entries are not tracked, so an unbuilt checkout cannot load; the
published package ships them, so installing from npm needs no build. The plugin
needs DSH `>=0.3.0-rc.4 <0.4.0-0` and runs in DSH's Web GUI on Windows, macOS and
Linux. Open it from the right Sidebar's guide, or
with `Ctrl+Shift+G` (`Cmd+Shift+G` on macOS) in the desktop app and the
Windows/macOS Web interface; Linux Web browsers have no default shortcut, so
assign one in DSH's keyboard settings.

After changing sources, rebuild the artifacts. Host changes take effect only
after a Host restart; browser update behavior depends on the running DSH Web
development/reload setup. If the open page does not update, refresh it and verify
the served artifact rather than starting another server.

### 2. DSH Market

Search and install `dsh-git-sidepanel` in
[dshmarket](https://github.com/dsh-market/dsh-market) plugin, need install
the market plugin first.

### 3. DSH built-in manager
Click Plugin button on right sidebar of DSH and choose `Add plugin` on
top right of the page, type `dsh-git-sidepanel` in the input box and confirm.



## Development

For development, use Node ≥ 24.21 and the pnpm version pinned in
`packageManager` (12.26.0). That floor is not a development preference: the
supported DSH 0.3 line runs Node 24 and `engines.node` states the same range, so
the Node that can load the plugin can also build it. If the machine has no pnpm
yet, install the pinned version once with `npm i -g pnpm@12.26.0`; the
`packageManager` pin keeps every later command on 12.26.0.

```bash
pnpm install --frozen-lockfile  # install exactly the committed dependency graph
pnpm build                     # generate both Host and browser artifacts
pnpm test                      # build, then run the portable test suite
pnpm check                     # read-only quality gate: types, Biome, tests, freshness
pnpm lint:fix                  # apply safe Biome lint/import/format fixes
pnpm format                    # formatting only
pnpm dev                       # watch both halves; Host changes still need restart
pnpm test:dsh                  # real-DSH Host integration tests (needs dedicated DSH, see below)
pnpm verify:contract           # real DSH contract gate; --profile 0.3, needs --dsh-root or DSH_ROOT
pnpm e2e:install               # download Playwright Chromium into .temp/cache/ms-playwright (once)
pnpm test:e2e                  # build, then run the real-DSH Chromium E2E smoke
```

On Linux under DSH's `workspace-write` sandbox the install is rejected with
`ERR_PNPM_STORE_DIR_OPEN_OPERATION_LOCK`: pnpm 12 keeps its store lock in
`$XDG_RUNTIME_DIR`, outside the workspace. Run it as

```bash
mkdir -p .temp/cache/runtime
XDG_RUNTIME_DIR="$PWD/.temp/cache/runtime" pnpm install --frozen-lockfile
```

instead; pnpm then keeps its store under `node_modules/`. This workaround is
Linux-only — a normal terminal, or macOS/Windows, needs the plain command. All
project scratch output (caches, logs, screenshots, probe HTML) lives under the
ignored `.temp/` folder.

The portable suite in `pnpm check` covers pure unit tests, in-process Host route
tests with real temporary Git repositories for the edge cases, error paths and
failure/race injection the real Host cannot be driven into, and jsdom rendered-UI tests that
mount the built bundle on real React 19 and ReactDOM (`createRoot` + `act`) with
real hooks, effects, context, event delegation, focus and DOM state; jsdom is a
development dependency only for that environment, and its remaining doubles
exist to inject deterministic failures and races. jsdom menu tests keep only the
minimal recorder/capture seam and plugin pure logic; real DSH menu gestures,
ordering, disabled rows, focus restoration and native Toasts are exercised in
`test/e2e/menus.spec.ts` and `test/e2e/panel.spec.ts`, while
`test/support/fixtures.ts` only supplies render inputs.

Real DSH behavior is covered by two separate gates. `pnpm test:dsh` runs
`node:test` Host integration tests, with each file starting its own dedicated
real DSH 0.3.x Web instance, using a dedicated `git-sidepanel-test` profile that
links this checkout and temporary Git repositories. `pnpm test:e2e` uses Playwright with
real Chromium against the real DSH page, theme and menus, with each spec
starting its own dedicated real DSH instance and temporary Git repositories.
Run `pnpm e2e:install` once
(network required) to put the pinned browser under the ignored
`.temp/cache/ms-playwright`; `pnpm test:e2e` rebuilds the artifacts, keeps
reports, screenshots and traces under `.temp/e2e/`, and fails with the install
command when Chromium is missing instead of skipping.

Both real-DSH suites need `DSH_TEST_INSTALL_DIR` pointing at a dedicated
read-only copy of a DSH 0.3.x installation (containing
`node_modules/@deepseek-ai/dsh/lib/bin.js`) and `DSH_TEST_HOME` pointing at a
dedicated data root. Missing variables, versions outside 0.3.x, or paths that
point at the daily installation or `~/.dsh` fail loudly with provisioning
instructions; they never fall back or skip silently. Provision a copy from an
existing installation (the source is only read):

```bash
node --import tsx scripts/dsh-test/provision.ts --bootstrap-from <dsh install root>
```

The default destination is `<DSH_TEST_HOME>/../install`; `--install`, `--home`
and `--force` override it. Optional variables are `DSH_TEST_NODE` (or
`DSH_NODE_EXECUTABLE`), `DSH_TEST_KEEP=1`, `DSH_TEST_STARTUP_TIMEOUT_MS` and
`DSH_TEST_STOP_TIMEOUT_MS`. All scratch output stays under ignored `.temp/`:
the install copy and data under `.temp/dsh-test/{install,home}` (per-run
directories live under `<DSH_TEST_HOME>/runs`), temporary Git repositories under
`.temp/dsh-test/repos`, and Playwright output under `.temp/e2e/artifacts`. CI
runs real-DSH Host integration and E2E
in separate Ubuntu jobs, provisioning a dedicated DSH 0.3.x copy in each and
caching Chromium under `.temp/cache/ms-playwright`.

`pnpm check` deliberately does **not** build first: missing or stale generated
artifacts must fail rather than silently repair themselves. `pnpm test:dsh` also
loads the built package entries, so run `pnpm build` first; `pnpm test:e2e`
rebuilds them before starting Playwright. CI runs `pnpm build` and then
`pnpm check` after a frozen installation on Ubuntu
(Node 24 and 26), Windows (Node 24) and macOS (Node 24): Node 24 is the Host
runtime line, and Node 26 is the newer line the `engines.node` range also
admits. Locally, `pnpm verify:contract` needs an installed DSH root: pass
`--dsh-root <directory>` or set `DSH_ROOT` (it never guesses an installation
path), and `--profile 0.3` selects the supported profile while installed
versions are checked against it.

The contract matrix covers the single supported 0.3 line from a committed
template: profile `0.3` installs the `0.3.0-rc.4` client registries with
React/ReactDOM `19.3.1` and pins Zod `4.6.6`. `scripts/contract/0.3/` holds the
profile's `package.json` and `package-lock.json`;
`scripts/prepare-contract.ts --profile 0.3` copies the template to
`.temp/dsh-contract/0.3` and runs `npm ci` with its cache under
`.temp/cache/npm`, so it never re-resolves versions.
`pnpm verify:contract --profile 0.3` loads the real installed registries plus
the profile's real React/ReactDOM, renders the registered Git and diff panes,
titles, settings page and Toast host, drives the context menus and right-Sidebar
registry, and exercises the 0.3 Host admission shape. Run it locally with:

```bash
node --import tsx scripts/prepare-contract.ts --profile 0.3
DSH_ROOT="$PWD/.temp/dsh-contract/0.3" pnpm verify:contract --profile 0.3
```

CI runs the 0.3 profile in a separate Ubuntu contract job, and the release
workflow requires it before creating a release; a failing contract check blocks
the run.

Styles are standard CSS Modules compiled by Lightning CSS through an esbuild
adapter; feature styles sit beside their component and shared primitives under
`src/client/styles/`. See [Styles](<docs/STYLE.md>). `test/css-modules.test.ts`
checks the compiled class map and CSS pipeline, and `pnpm test:e2e` checks real
computed styles, layout, themes, hover/focus states and reduced motion in
Chromium.

`index.js` and `client.js` are generated by `pnpm build`, ignored by Git, and
included in the published package; the source maps generated beside them stay
out of it. Never hand-edit them. A source checkout must build before testing or
installing it;
installing the published package needs no build, TypeScript loader or development
dependencies. Development dependencies do not run install scripts; platform binary packages provide esbuild, Lightning CSS and Biome directly.

Development types follow the Node 24 line (`@types/node` `^24.19.5`). A manual
`pnpm publish` runs `prepublishOnly`, which rebuilds the artifacts and runs
`pnpm check` before uploading; the Release workflow runs the same build and check
after the installed-DSH 0.3 contract profile passes, before it creates the GitHub
Release.

See [Architecture](<docs/ARCHITECTURE.md>) for module layout, loader contracts
and the build/test setup, [Contributing](<CONTRIBUTING.md>) /
[中文](<CONTRIBUTING.zh.md>) for the contributor path and review rules, and
[Changelog](<CHANGELOG.md>) for released changes.

## License

MIT — see [LICENSE](<LICENSE>). Third-party components and their licenses are
listed in [THIRD-PARTY-NOTICES.md](<THIRD-PARTY-NOTICES.md>).
