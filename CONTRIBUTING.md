# Contributing to dsh-git-sidepanel

**English** · [中文](CONTRIBUTING.zh.md)

`dsh-git-sidepanel` is the Git sidebar for the DeepSeek Harness (DSH) Web GUI. The maintainer sets direction;
open an issue before adding a setting/RPC/host service, sending content off the machine, or changing a confirmation.

## Setup and commands
Use Node ≥ 24.21 and the pinned pnpm; keep scratch under ignored `.temp/` (`.temp/cache/` for caches/browsers,
`.temp/dsh-test/` for dedicated real-DSH installs, data, run files and Playwright output). In DSH's
Linux sandbox, prefix installs with `XDG_RUNTIME_DIR="$PWD/.temp/cache/runtime"`.

```bash
pnpm install --frozen-lockfile
pnpm build          # generate index.js, client.js and local source maps (ignored)
pnpm check          # typecheck, Biome, node:test, build freshness (read-only)
pnpm test           # build, then run the portable test suite
pnpm test:dsh       # real-DSH Host + Chromium UI suite (needs dedicated DSH and Chromium)
pnpm test:dsh:install  # once: Playwright Chromium into .temp/cache/ms-playwright
```

`pnpm check` never rebuilds; run `pnpm build` first. Generated entries/maps are ignored and never hand-edited.
The real-DSH suite needs `DSH_TEST_INSTALL_DIR` (a dedicated DSH 0.3.x copy containing
`node_modules/@deepseek-ai/dsh/lib/bin.js`) and `DSH_TEST_HOME` (a dedicated data root). Provision a copy from an
existing installation with
`node --import tsx scripts/dsh-test/provision.ts --bootstrap-from <DSH install root>`; the source is only read and
the default destination is `<DSH_TEST_HOME>/../install` (`--install`, `--home` and `--force` override it). Missing
variables, versions outside 0.3.x, or paths pointing at the daily installation or `~/.dsh` fail loudly with
provisioning instructions; never fall back or skip silently. Optional variables are `DSH_TEST_NODE` (or
`DSH_NODE_EXECUTABLE`), `DSH_TEST_KEEP=1`, `DSH_TEST_STARTUP_TIMEOUT_MS` and `DSH_TEST_STOP_TIMEOUT_MS`.
`pnpm test:dsh` rebuilds the artifacts before Playwright starts.

## Where a change belongs
Host/Git code is in `src/host/`, browser code in `src/client/`, the wire contract in `src/shared/`. Read
[Architecture](docs/ARCHITECTURE.md) ([directory map](docs/ARCHITECTURE.md#directory-map),
[dependency direction](docs/ARCHITECTURE.md#dependency-direction)) before moving logic across a boundary.
User-visible behavior belongs in the [project spec](.spec-driven-dev/dsh-git-sidepanel/spec.md) and README.

## Code conventions
- Two-space indent, single quotes, no semicolons, English comments, concise JSDoc. Every visible string
  uses `ctx.locale.bind('gitSidepanel')`; keep keys and placeholders in sync in `en.ts` and `zh.ts`.
- Use standard CSS Modules compiled by Lightning CSS ([style guide](docs/STYLE.md)): keep
  `<Component>.module.css` beside its component, shared primitives under `src/client/styles/`, resolve
  classes with `cx`, use host `--dsw-*` tokens and `.row` geometry, keep menu triggers keyboard-reachable.
- Keep `@deepseek-ai/schemastery` as the only runtime dependency, imported only by `src/host/config.ts`;
  do not rename `./client` or other entry points. Check `engines.dsh` and module-table limits before a
  client external.
- Never write a ref's `current` in a component or hook render body; take async guards from `src/client/panel/hooks/guards.ts`.

## Tests
The portable and jsdom suites use `node:test`; the real-DSH suite uses Playwright Test (`@playwright/test`)
with real Chromium. Pure unit tests need no build, DOM or Git; route tests use real
temporary Git repositories cleaned up in `after()`. Prefer a failing regression test and never weaken an
assertion. Portable in-process route tests keep only edge cases, error paths and failure/race injection
the real Host cannot be driven into; do not duplicate behavior covered by `test/dsh`. The suite has three
layers:

- **Pure unit** tests cover rules with no build, DOM or Git process.
- **jsdom rendered UI** in `test/ui/*.test.ts` mounts the built bundle with real React 19 + ReactDOM
  (`createRoot`, `act`) in a real jsdom document. Assert roles, ARIA, focus and DOM outcomes; extend the
  shared support instead of faking React state. Keep doubles only for deterministic failure and race
  injection where the real Host cannot be driven into that state, never to replace real Host behavior.
  jsdom menu tests keep only the minimal recorder/capture seam and plugin pure logic; real Host menu
  gestures, ordering, disabled rows, focus restoration and native Toasts live in
  `test/dsh/menus.spec.ts` and `test/dsh/panel.spec.ts`. `test/support/fixtures.ts` only supplies jsdom
  render inputs.
- **Real-DSH suite** in `test/dsh/` (`pnpm test:dsh`) runs under Playwright Test, with each test file
  starting its own dedicated real DSH 0.3.x instance, a `git-sidepanel-test` profile linking this
  checkout and temporary Git repositories cleaned up in `afterAll()`. The `*.test.ts` files drive the
  Host routes over HTTP; the `*.spec.ts` files drive the real DSH page, theme and menus in real
  Chromium, with browser helpers in `test/dsh/support/{page,ui-page,ui-repo}.ts`. It needs
  `DSH_TEST_INSTALL_DIR` and `DSH_TEST_HOME` as described above plus Chromium
  (`pnpm test:dsh:install`). `pnpm test:dsh` rebuilds artifacts, keeps output under
  `.temp/dsh-test/artifacts`, and fails with the install command when Chromium is missing. Do not grep
  authored or generated CSS text in tests; `test/css-modules.test.ts` covers compilation.

CI runs `pnpm build && pnpm check` on Ubuntu (Node 24/26), Windows and macOS (Node 24), plus the
real-DSH suite on Ubuntu; keep scripts/tests working on all platforms.

## Security and privacy
Treat every path, diff, filename and model answer as untrusted input.

- **Keep the trust fence closed.** Both routes use [http/trust.ts](src/host/http/trust.ts) (bundle header,
  unproxied loopback socket, loopback Host header, same-origin markers). Never widen it with a route,
  proxy path or CORS exception.
- **Session ids are addressing, not authorization.** The Host's owner-Peer admission and local trust fence
  are the caller boundary. Session ids and repository identities are directory/log namespaces; do not
  present them as per-Session auth or offer the plugin as multi-user isolation.
- **Never accept a repository path from the browser.** Resolve repositories from the Session on the Host
  and run Git through argument vectors, never a shell. The executor discards inherited `GIT_*` variables
  and disables `core.fsmonitor`; do not bypass it. Local hooks, credential helpers and transports remain
  trusted configuration. Repository content stays local unless explicitly sent: that needs the
  maintainer's agreement, a guide line, a size cap and a local filter for obvious secret files.
- **Do not remove a confirmation without a replacement.** Discarding, staging everything or committing in
  a conflict keeps an explicit confirmation or equally visible guard; stale staging decisions fail
  closed. Report failures with stable codes and localized copy, never leaving a half-changed repository silent.

## Pull requests
- One intent per PR. State the user-visible change, failure states, verified/unverified parts and commands run.
- Conventional Commits with an imperative subject (`feat(panel): ...`); rebase on `main`; do not bump
  versions or push tags. CI must be green; declare AI help per [AI-DECLARATION.md](AI-DECLARATION.md)
  and read translated guides end to end.
- Before opening: build artifacts with `pnpm build`; pass `pnpm check`; run `pnpm test:dsh` when
  Host routes, interactions, focus or style contracts change; keep both READMEs, the project spec and
  `CHANGELOG.md` in step.

## Releases
The maintainer cuts releases. A preview is a prerelease of the same package, never a second package,
index source or catalog entry.

- **One package name.** Only `dsh-git-sidepanel` is published; no `-dev` package or second plugin-index
  entry. `main` is the only long-lived branch; short-lived branches are deleted after merge.
- **Stable releases use `X.Y.Z`.** Bump `version` and update [CHANGELOG.md](CHANGELOG.md) together,
  regenerate ignored artifacts, publish by hand with `pnpm publish` (`prepublishOnly` runs
  `pnpm build && pnpm check`), then push `vX.Y.Z`. The
  [Release workflow](.github/workflows/release.yml) reruns the build and `pnpm check`, then creates the
  GitHub Release from the changelog; failure stops it. Do not create the release by hand. Keep
  [LICENSE](LICENSE) and [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) current.
- **Previews use `X.Y.Z-dev.N`**, published with `pnpm publish --tag dev` and tagged `vX.Y.Z-dev.N`; the
  workflow marks it pre-release. `latest` stays on the newest stable — check with
  `npm dist-tag ls dsh-git-sidepanel` after publishing; never retag or republish, bump `N` instead. The
  workflow needs no registry credentials; retry from Actions against an existing tag to refresh the body.
- **`engines.dsh` describes the Host line the version runs on.** Do not advertise an unreleased DSH
  preview in the manager or Discover; point readers at a checkout instead. The install section must say
  how to reach a preview (version list or exact version in the install spec).
