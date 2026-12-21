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
pnpm test                       # build, then unit/UI/Host tests
pnpm e2e:install                # once: Chromium into .temp/cache/ms-playwright
pnpm test:e2e                   # rebuild artifacts/harness, then Playwright Chromium E2E
pnpm verify:contract --profile 0.2.2   # needs --dsh-root <path> or DSH_ROOT; also 0.3
```

`pnpm check` never rebuilds, so run `pnpm build` first. After a registration,
context-menu or Slot change, prepare each profile with
`node --import tsx scripts/prepare-contract.ts --profile <id>` and point
`DSH_ROOT` at `.temp/dsh-contract/<id>`. Report a check you could not run as
unverified. Keep scratch output under `.temp/` (`.temp/cache/`, `.temp/e2e/`).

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
- Verify changed interactions in the existing Web GUI; inspect `/plugins/events`
  when a refresh shows stale behavior instead of starting another server. Do not
  log repository contents or send them off the machine.

## Tests

- Use `node:test`; do not add another test runner. Pure unit tests need no build,
  DOM or Git process. Host tests use real temporary Git repositories and clean up
  in `after()` hooks.
- Rendered-UI tests mount the built bundle with real React 19 + ReactDOM
  (`createRoot`/`act`) in a real jsdom document through
  [ui-panel](test/support/ui-panel.ts) and
  [react-harness](test/support/react-harness.ts); extend those helpers instead of
  faking React state. Assert roles, ARIA, focus and DOM behavior, not source text.
- Real-browser layout, computed styles, themes, hover/focus, reduced motion and
  native interactions live in Playwright `test/e2e/*.spec.ts`; add assertions
  there instead of grepping CSS. CSS Module compilation is covered by
  `test/css-modules.test.ts`.
- Contract profiles live in `scripts/contract/<profile>/` as committed
  `package.json` and `package-lock.json` templates; update a profile and its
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
