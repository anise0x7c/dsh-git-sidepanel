# AGENTS.md

`dsh-git-sidepanel` adds a Code OSS-style Git source-control sidebar to the
DeepSeek Harness (DSH) Web GUI.

## Where to look

- **User-visible behavior:** the [project spec](.spec-driven-dev/dsh-git-sidepanel/spec.md).
  Check the relevant requirement before changing an interaction or its failure states.
- **Module layout and runtime contracts:** [Architecture](docs/ARCHITECTURE.md).
- **Styles:** [the style guide](docs/STYLE.md).
- **Host trust and Git execution:** [Host trust and execution](.spec-driven-dev/dsh-git-sidepanel/requirements/host-trust-and-execution.md).
- **Contributor policy:** [Contributing](CONTRIBUTING.md).

## Commands

```bash
pnpm install --frozen-lockfile  # Linux sandbox prefix: XDG_RUNTIME_DIR="$PWD/.temp/cache/runtime"
pnpm build                      # generate index.js and client.js (ignored by Git)
pnpm check                      # typecheck, Biome, node:test, build freshness (read-only)
pnpm test                       # build, then run the portable test suite
pnpm test:dsh                   # real-DSH Host integration (needs dedicated DSH, see below)
pnpm e2e:install                # once: Chromium into .temp/cache/ms-playwright
pnpm test:e2e                   # rebuild artifacts, then real-DSH Chromium E2E
pnpm verify:contract --profile 0.3   # needs --dsh-root <path> or DSH_ROOT
```

`pnpm check` never rebuilds, so run `pnpm build` first. After a registration,
context-menu or Slot change, prepare the 0.3 profile with
`node --import tsx scripts/prepare-contract.ts --profile 0.3` and point
`DSH_ROOT` at `.temp/dsh-contract/0.3`. Report a check you could not run as
unverified.

`pnpm test:dsh` and `pnpm test:e2e` run against a dedicated real DSH 0.3.x
installation and need `DSH_TEST_INSTALL_DIR` (dedicated read-only 0.3.x copy
containing `node_modules/@deepseek-ai/dsh/lib/bin.js`) and `DSH_TEST_HOME`
(dedicated data root). Provision a copy from an existing installation; the
source is only read and the default destination is `<DSH_TEST_HOME>/../install`:

```bash
node --import tsx scripts/dsh-test/provision.ts --bootstrap-from <DSH install root>
```

`--install`, `--home` and `--force` override the copy location or replace a
provisioned copy. Missing variables, a version outside 0.3.x, or paths pointing
at the daily installation or `~/.dsh` must fail loudly with instructions; never
fall back or skip silently, and never point either variable at the daily
installation or `~/.dsh`. Optional variables are `DSH_TEST_NODE` (or
`DSH_NODE_EXECUTABLE`), `DSH_TEST_KEEP=1`,
`DSH_TEST_STARTUP_TIMEOUT_MS` and `DSH_TEST_STOP_TIMEOUT_MS`. Keep scratch
output under `.temp/` (`.temp/cache/`, `.temp/dsh-test/{install,home,repos}` with
per-run directories under `<DSH_TEST_HOME>/runs`, `.temp/e2e/`).

## Code conventions

- Two-space indent, single quotes, no semicolons, English comments; bind every
  visible string through `ctx.locale.bind('gitSidepanel')` and keep both
  dictionaries and placeholders in sync.
- Never hand-edit `index.js`, `client.js` or their maps. Keep the `./client`
  export and `@deepseek-ai/schemastery` as the only runtime dependency (imported
  only by `src/host/config.ts`). Do not add `GIT_*` passthrough or shell-based
  Git calls; preserve the trust fence and existing confirmations.
- Styles are standard CSS Modules compiled by Lightning CSS through
  `scripts/css-modules-plugin.ts`: `<Component>.module.css` beside its component,
  shared primitives under `src/client/styles/`, camelCase local classes from the
  imported map with `cx`, stable data attributes or semantic hooks for
  cross-module context, `:global` only for `.dshgg-root` and the host theme
  attribute, and `--dsw-*` host tokens. See [the style guide](docs/STYLE.md).
- Never write a ref's `current` in a component or hook render body; commit
  latest-value refs and generations in layout effects. Use the shared async
  guards in `src/client/panel/hooks/guards.ts`, and keep menu triggers
  keyboard-accessible.
- Verify changed interactions in the existing Web GUI instead of starting
  another server. When a refresh shows stale behavior, inspect the authenticated
  `pluginEvents/follow` stream; `/plugins/events` returns 404 on DSH 0.3.0-rc.4.
  Use `pluginInventory/list` to confirm the plugin's loaded entry. Do not log
  repository contents or send them off the machine.

## Tests

- Use `node:test`; do not add another test runner. The suite has four layers:
  - **Pure unit:** no build, DOM or Git process. Portable Host-route tests run the
    route in-process with real temporary Git repositories and clean up in
    `after()`. They keep only edge cases, error paths and failure/race injection
    that the real Host cannot be driven into; do not duplicate behavior already
    covered by `test/dsh/*.test.ts`.
  - **jsdom rendered UI:** `test/ui/*.test.ts` mounts the built bundle with real
    React 19 + ReactDOM (`createRoot`/`act`) in a real jsdom document. Assert
    roles, ARIA, focus and DOM behavior, not source text. Keep test doubles only
    for deterministic failure and race injection where the real Host cannot be
    driven into the state on demand; do not fake React state or use doubles to
    replace real Host behavior. jsdom menu tests keep only the minimal
    recorder/capture seam and plugin pure logic; real Host menu gestures,
    ordering, disabled rows, focus restoration and native Toasts are covered by
    `test/e2e/menus.spec.ts` and `test/e2e/panel.spec.ts`.
    `test/support/fixtures.ts` only supplies render inputs for jsdom tests.
  - **Real-DSH Host integration:** `test/dsh/*.test.ts` (`pnpm test:dsh`) runs
    `node:test`, with each test file starting its own dedicated real DSH 0.3.x
    instance, a `git-sidepanel-test` profile linking this checkout, and real
    temporary Git repositories cleaned up in `after()`. It needs the required
    dedicated-DSH variables above and must run after `pnpm build`.
  - **Real-DSH end-to-end:** `test/e2e/*.spec.ts` (`pnpm test:e2e`) drives the
    real DSH page, theme and menus in Playwright with real Chromium; each spec
    starts its own dedicated DSH instance and temporary Git repositories. Cover
    layout, computed styles, hover/focus, reduced motion and native
    interactions there instead of grepping CSS; CSS Module compilation stays in
    `test/css-modules.test.ts`.
- Contract profile `0.3` lives in `scripts/contract/0.3/` as committed
  `package.json` and `package-lock.json` templates; update the profile and its
  lockfile together. Keep scripts and tests working on Linux, Windows and macOS.
- Prefer a failing regression test first, and do not weaken behavioral assertions.
  Do not commit, push or bump versions unless explicitly asked.

## Spec-driven development

This project records its working agreements and current behavior under
`.spec-driven-dev/`:

- `.spec-driven-dev/spec-workflow/spec.md` — how we work; read it before
  changing behavior.
- `.spec-driven-dev/dsh-git-sidepanel/spec.md` — the project's current
  observable behavior, indexed into `requirements/`.
- **MUST** read both specs before changing observable behavior and maintain the
  project spec directly in the same change, so it stays true.
- **MUST** update the workflow spec and this section in the same change whenever
  the way we work changes.
- Do not require change directories, proposals, task lists, deltas or archives.
- no fixed step order is required, but only the spec documents remain in the end.
