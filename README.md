# dsh-git-sidepanel

[![AI-DECLARATION: copilot](https://img.shields.io/badge/䷼%20AI--DECLARATION-copilot-fee2e2?labelColor=fee2e2)](https://ai-declaration.md)
[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
[![License: MIT](https://img.shields.io/badge/license-MIT-3da639?labelColor=555)](LICENSE)

**English** · [中文](README.zh.md)

![The Source control panel in the right Sidebar, and the commit graph beside it](assets/cover.svg)

A Git sidebar in the style of VS Code-family editors, with the workflow you
already know 😉.

## Features

- **Polished UI**: a Code OSS Git graph, the Host's file icons, near-native
  styling, native toasts, and floating panels with frosted-glass backdrops plus
  enter/leave animations.
- **AI commit messages**: one click writes a commit message from the changes,
  and the page behind the component's name on DSH's Plugins page configures
  the language, model, described changes and extra instructions, with a live
  prompt preview.
- **Restrained on purpose**: Git runs on the Host's RPC route: no shell, no
  saved credentials. Lean by design — it does the necessary parts well.

## Screenshots

![Whole layout](assets/full-ui-preview.png)

*The Source control tab in the right sidebar: workspace changes, the commit box,
and a commit graph with branch and tag badges.*

![Panel detail](assets/panel-ui-preview.png)

*The panel on its own — branch header, commit box, staged and changes groups,
and a Code-style commit graph.*

## Install and open

### From a source checkout

Clone this repository, then install and build it with the pinned pnpm
(`pnpm install --frozen-lockfile && pnpm build`) before adding that directory
through **Plugins → Add plugin** in DSH, or `install_bundle` with the directory.
The generated entries are not tracked, so an unbuilt checkout cannot load; the
published package ships them, so installing from npm needs no build. The plugin
needs DSH `>=0.2.2-rc.5 <0.4.0-0`. Open it from the right Sidebar's guide, or
with `Ctrl+Shift+G` (`Cmd+Shift+G` on macOS) in the desktop app and the
Windows/macOS Web interface; Linux Web browsers have no default shortcut, so
assign one in DSH's keyboard settings.

After changing sources, rebuild the artifacts. Host changes take effect only
after a Host restart; browser update behavior depends on the running DSH Web
development/reload setup. If the open page does not update, refresh it and verify
the served artifact rather than starting another server.

### DSH Market

Search and install `dsh-git-sidepanel` in
[dshmarket](https://github.com/dsh-market/dsh-market) plugin, need install
the market plugin first.

### DSH built-in manager
Click Plugin button on right sidebar of DSH and choose `Add plugin` on
top right of the page, type `dsh-git-sidepanel` in the input box and confirm.

### Preview builds

Previews are prereleases of the same package, published under the `dev`
dist-tag (for example `1.2.0-dev.1`). Give the exact version in **Add plugin**,
`dsh-git-sidepanel@1.2.0-dev.1`, or pick it from the Discover tab's version
list. Once a registry copy is installed, its page's **Versions** section lists
newer prereleases after **Show prereleases** is on.
`npm view dsh-git-sidepanel dist-tags` shows which tag the newest preview sits
under. A preview usually targets one DSH line; the manager refuses a version
whose `engines.dsh` excludes your Host, and pnpm may hold back a release younger
than its 24-hour window, so a build published minutes ago can fail to resolve —
retry later or install from a checkout.

## What's in the panel

- **Branch header** — current branch, detached HEAD or no-commit state, upstream
  tracking and ahead/behind counts. Click it to switch to another local or
  remote-tracking branch.
- **Source Control menu** — the Workspace section header's **More actions...**
  menu is the complete VS Code/Code OSS SCM menu: view and sort, pull, push,
  clone, checkout to a branch, remote, tag or commit, fetch variants, commit
  variants (including staged, all, amend, signed-off and undo), changes, branch
  merge/rebase/create/rename/delete, remotes, stashes and tags. The branch
  toolbar keeps a **More actions...** menu with **Show Output**.
- **Commit box** — a growing multi-line message field, `Ctrl+Enter` to commit,
  a menu for **Commit**, **Commit (Amend)**, **Commit and Push** and **Commit
  and Sync**, and a sparkle control that writes the message with the Session's
  AI.
- **Workspace** — merge, staged and unstaged groups as flat lists ordered by
  path, name or status, or folder trees, each with its own counts, bulk actions
  and context menus, in a pane that splits against the graph at an adjustable
  ratio.
- **Commit graph** — recent commits across local branches, tags and
  remote-tracking branches, 60 at a time with **Load earlier commits**; commits
  expand in place to list the files they changed.
- **Commit details and diffs** — a glass details card with the message, author
  and a folder tree of changed files, plus unified diff tabs in the regular dock
  area.
- **Output log** — **Show Output**, the only row of the branch toolbar's **More
  actions...** menu, opens one card with **Git**, **AI Commit**
  and **Plugin** tabs: this
  Session's Git commands and discovery notes, each commit-message generation's
  model route, prompt shape, stream timing, answer length and bounded failure
  reason, plus the plugin's own refusals, dispatch crashes and watcher
  failures. Each tab keeps its own rows and Clear control, and the card stays
  live while it is open.
- **Remotes, branches and tags** — fetch (plain, prune or every remote), pull,
  pull from a remote branch, push, push to a remote, sync, publish, new and
  renamed branches, merge and rebase, local and remote branch deletion, remote
  add/remove, and creating, deleting or pushing tags.
- **Context menus** — on change rows, commit rows, group headers and diff
  headers, for viewing, staging, discarding, adding to `.gitignore` and copying
  paths.
- **AI commit settings** — the page of the plugin's component on DSH's Plugins
  page (Plugins → the plugin → the component's name under Components) carries
  the AI commit settings: language (follow recent commits, Simplified Chinese
  or English), model route (this session's model, the profile default, or a
  provider and model you pick from the routes the Host advertises), the changes
  to describe (everything uncommitted or staged changes only) and extra
  instructions. The page previews the prompt your values produce, without any
  repository content, and only **Save** writes the profile; a saved change
  applies to the next generation without restarting the plugin. **Restore
  defaults** drops the stored section again.

The menu deliberately stays within these workflows: no worktrees, force push,
cherry-pick, merge abort, cherry-pick abort, or remote tag listing.

## Under the hood

- Host source: `src/host-entry.ts` + `src/host/**`, a guarded local Git RPC route.
- Browser source: `src/client-entry.ts` + `src/client/**`, the React panel and
  right-Sidebar registrations. React is supplied by DSH, never bundled.
- Shared wire types: `src/shared/git.ts`, erased from runtime output.
- Tests: checked TypeScript on Node's built-in test runner, with real Git and
  loopback fixtures, pure unit tests, loader tests and a tiny React renderer.
- One runtime dependency, `@deepseek-ai/schemastery`: DSH validates a plugin's
  exported `Config` with it, and the AI commit settings are that configuration.
  The package manager installs it beside the plugin and the bundle contains
  none of its code. The two host modules the client bundle requires, `react`
  and `@deepseek-ai/dsh-client-ui-primitives`, are declared as peers (the
  primitives entry optional) because DSH supplies them; `react` admits both
  the 18.3 and 19.3 lines a supported Host can put in its module table.
  A 0.3 Host supplies the primitives as a plugin package row rather than from
  its page shell, so the manifest also names that row in `dsh.client.external`;
  that declaration is what makes the loader arrive the row before this plugin's
  factory.
  TypeScript, tsx, esbuild and Biome are development-only.

## Development

For development, use Node ≥ 24.21 and the pnpm version pinned in
`packageManager` (12.26.0). That floor is not a development preference: every
supported Host runs Node 24 — the 0.2.2 line bundles 24.21.0 and the 0.2.3 line
24.22.3, as does the 0.3 line — and `engines.node` states the same range, so the
Node that can load the plugin can also build it. If the machine has no pnpm
yet, install the pinned version once with `npm i -g pnpm@12.26.0`; the
`packageManager` pin keeps every later command on 12.26.0.

```bash
pnpm install --frozen-lockfile  # install exactly the committed dependency graph
pnpm build                     # generate both Host and browser artifacts
pnpm test                      # build, then run every regression test
pnpm check                     # read-only quality gate: types, Biome, tests, freshness
pnpm lint:fix                  # apply safe Biome lint/import/format fixes
pnpm format                    # formatting only
pnpm dev                       # watch both halves; Host changes still need restart
pnpm verify:contract           # extra integration gate against a real DSH installation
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

`pnpm check` deliberately does **not** build first: missing or stale generated
artifacts must fail rather than silently repair themselves. CI runs
`pnpm build` and then the same gate on Node 24 and 26 after a frozen
installation: 24 is the line every supported Host runs, and 26 is the newer
line a 0.2.3 Host admits. `pnpm verify:contract` is
separate because CI does not ship DSH; override its installation with
`--dsh-root <directory>` or `DSH_ROOT`. The same gate checks unused
declarations and the runtime import graph: Host/browser isolation, shared
type-only contracts, pure-module boundaries, cycles and unreachable executable
production modules. Architecture tests include intentional violations so these
rules cannot silently become no-ops.

Styles are CSS modules with one owning file per class; feature styles sit beside
their component and shared primitives under `src/client/styles/`. See
[Style architecture](<docs/STYLE.md>); `pnpm check` runs its ownership and
scoping gate.

`index.js`, `index.js.map`, `client.js` and `client.js.map` are generated by
`pnpm build`, ignored by Git, and included in the published package. Never
hand-edit them. A source checkout must build before testing or installing it;
installing the published package needs no build, TypeScript loader or development
dependencies. Development dependencies do not run install scripts; platform
binary packages provide esbuild and Biome directly.

See [Architecture](<docs/ARCHITECTURE.md>) for module boundaries, loader
contracts and the build and quality gates, [Contributing](<CONTRIBUTING.md>) /
[中文](<CONTRIBUTING.zh.md>) for the contributor path and review rules, and
[Changelog](<CHANGELOG.md>) for released changes.

## License

MIT — see [LICENSE](<LICENSE>). Third-party components and their licenses are
listed in [THIRD-PARTY-NOTICES.md](<THIRD-PARTY-NOTICES.md>).
