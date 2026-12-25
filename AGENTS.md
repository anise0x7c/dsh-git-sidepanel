# AGENTS.md

`dsh-git-sidepanel` adds a Code OSS-style Git source-control sidebar to the
DeepSeek Harness (DSH) Web GUI.

## Where to look

- **User-visible behavior:** the [project spec](.spec-driven-dev/dsh-git-sidepanel/spec.md).
  Check the relevant requirement before changing an interaction or its failure states.
- **Module layout and runtime contracts:** [Architecture](docs/ARCHITECTURE.md).
- **Styles:** [the style guide](docs/STYLE.md).
- **Host trust and Git execution:** [Host trust and execution](.spec-driven-dev/dsh-git-sidepanel/requirements/host-trust-and-execution.md).
- **Contributor policy:** [Contributing](docs/CONTRIBUTING.md).

## Commands

```bash
pnpm install --frozen-lockfile  # Linux sandbox prefix: XDG_RUNTIME_DIR="$PWD/.temp/cache/runtime"
pnpm build                      # generate index.js, client.js, client.*.js and maps (ignored by Git)
pnpm check                      # typecheck, Biome, node:test, build freshness (read-only)
pnpm test                       # build, then run the node:test suite
```

`pnpm check` never rebuilds, so run `pnpm build` first. Report a check you could
not run as unverified.

## Code conventions

- Two-space indent, single quotes, no semicolons, English comments; bind every
  visible string through `ctx.locale.bind('gitSidepanel')` and keep both
  dictionaries and placeholders in sync.
- Never hand-edit `index.js`, `client.js`, `client.*.js` or their maps. Keep the `./client`
  export; `@deepseek-ai/schemastery` is a peer dependency supplied by DSH and a
  dev dependency for local checks (imported only by `src/host/config.ts`). Do
  not add `GIT_*` passthrough or shell-based Git calls; preserve the trust fence
  and existing confirmations.
- Styles are standard CSS Modules compiled by Lightning CSS through
  `scripts/css-modules-plugin.ts`: `<Component>.module.css` beside its component,
  shared primitives under `src/client/styles/`, camelCase local classes from the
  imported map with `cx`, stable data attributes or semantic hooks for
  cross-module context, `:global` only for `.dshgg-root` and the host theme
  attribute, and `--dsw-*` host tokens. See [the style guide](docs/STYLE.md).
- Never write a ref's `current` in a component or hook render body; commit
  latest-value refs and generations in layout effects. Panel reads, writes,
  aborts and stale-answer checks belong to the read/write runtimes rather than
  hooks; keep menu triggers keyboard-accessible.
- Verify changed interactions in the existing Web GUI instead of starting
  another server. When a refresh shows stale behavior, inspect the authenticated
  `pluginEvents/follow` stream; `/plugins/events` returns 404 on DSH 0.3.0-rc.4.
  Use `pluginInventory/list` to confirm the plugin's loaded entry. Do not log
  repository contents or send them off the machine.

## Tests

- The suite is small and local: `node:test` files run by `pnpm test` and
  `pnpm check`. `test/git-rules.test.ts` covers the pure Git
  parsing and commit-graph rules easiest to get subtly wrong;
  `test/host.test.ts` drives the main Host flows over the loopback RPC route
  with real temporary Git repositories; `test/safety.test.ts` locks down the key
  safety boundaries (trust fence, Session and repository identity scoping, Git
  process isolation, option-shaped input, redaction and bounded failure text).
  `test/support/git-repo.ts` and `test/support/host.ts` are the only shared
  helpers: temporary Git repositories and the minimal in-process Host server.
- Stay at this scale. Host flows use real Git; keep test doubles out of the main
  paths. Do not add a browser DOM environment, a real DSH installation or other
  heavy test infrastructure.
- UI, live refresh, AI commit messages and browser appearance are verified by
  hand in an installed DSH when a change touches the interface or its
  interactions, and before a release, not as a fixed PR gate. The
  [manual checklist](docs/CONTRIBUTING.md#tests) covers the steps.
- Prefer a failing regression test first, and do not weaken behavioral assertions.
  Do not commit, push or bump versions unless explicitly asked. The project has
  no SemVer or other versioning policy; the maintainer picks version numbers by
  feel, with no compatibility promise.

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
