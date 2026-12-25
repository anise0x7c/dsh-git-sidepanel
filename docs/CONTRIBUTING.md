# Contributing to dsh-git-sidepanel

**English** · [中文](CONTRIBUTING.zh.md)

`dsh-git-sidepanel` is the Git sidebar for the DeepSeek Harness (DSH) Web GUI. The maintainer sets direction;
open an issue before adding a setting/RPC/host service, sending content off the machine, or changing a confirmation.

## Setup and commands
Use Node ≥ 24.21 and the pinned pnpm; keep scratch under ignored `.temp/` (`.temp/cache/` for caches).
If pnpm is missing, install the pinned version once with `npm i -g pnpm@12.26.0`.
In DSH's Linux sandbox, prefix installs with `XDG_RUNTIME_DIR="$PWD/.temp/cache/runtime"`.

```bash
pnpm install --frozen-lockfile
pnpm build          # generate index.js, client.js, client.*.js chunks and local source maps (ignored)
pnpm check          # typecheck, Biome, node:test, build freshness (read-only)
pnpm test           # build, then run the node:test suite
pnpm dev            # watch and rebuild chunks + entries serially; Host changes still need restart
```

`pnpm check` never rebuilds; run `pnpm build` first. Generated entries, chunks and maps are ignored and
never hand-edited.
After changing sources, rebuild with `pnpm build`. Host changes take effect only after a Host restart;
browser updates depend on the running DSH Web reload setup. If an open page is stale, refresh it and
check the served entry and chunk artifacts rather than starting another server. A chunk change changes
the digest stamped into `client.js`, so reloading the entry is how a stale page picks up new chunks.

## Where a change belongs
Host/Git code is in `src/host/`, browser code in `src/client/`, and type-only wire contracts plus pure
shared runtime modules (such as bounded failure-text redaction) in `src/shared/`. Read
[Architecture](ARCHITECTURE.md) ([directory map](ARCHITECTURE.md#directory-map),
[dependency direction](ARCHITECTURE.md#dependency-direction)) before moving logic across a boundary.
User-visible behavior belongs in the [project spec](../.spec-driven-dev/dsh-git-sidepanel/spec.md) and README.

## Code conventions
- Two-space indent, single quotes, no semicolons, English comments, concise JSDoc. Every visible string
  uses `ctx.locale.bind('gitSidepanel')`; keep keys and placeholders in sync in `en.ts` and `zh.ts`.
- Use standard CSS Modules compiled by Lightning CSS ([style guide](STYLE.md)): keep
  `<Component>.module.css` beside its component, shared primitives under `src/client/styles/`, resolve
  classes with `cx`, use host `--dsw-*` tokens and `.row` geometry, keep menu triggers keyboard-reachable.
- Keep `@deepseek-ai/schemastery` as a peer dependency supplied by DSH (with a dev dependency for local
  checks), imported only by `src/host/config.ts`; do not rename `./client` or other entry points. Check
  `engines.dsh` and module-table limits before a client external.
- Never write a ref's `current` in a component or hook render body; panel reads, writes, aborts and stale-answer checks belong to the read/write runtimes, not hooks.

## Tests
The suite is deliberately small and local: `node:test` files run by `pnpm test` and `pnpm check`,
with no browser, DSH installation or extra test framework. Prefer a failing regression test first
and never weaken an assertion.

- `test/git-rules.test.ts` covers the pure Git parsing and commit-graph rules easiest to get subtly
  wrong.
- `test/host.test.ts` drives the main Host flows — discovery, status, staging, commit, history and
  diffs, branches and tags, stash, remotes, fetch/pull/push/sync, init and clone — over the loopback
  RPC route with real temporary Git repositories.
- `test/plugin-settings.test.ts` covers the plugin settings save/reset rules and the diff line-wrap
  preference source.
- `test/safety.test.ts` locks down the key safety boundaries: the trust fence, Session and repository
  identity scoping, Git process isolation, option-shaped input, redaction and bounded failure text.
- `test/support/git-repo.ts` and `test/support/host.ts` are the only shared helpers: temporary Git
  repositories and the minimal loopback Host. Tests clean up in `after()`.

Keep the suite at this scale. Add tests that protect core Host behavior, a safety boundary or a small
pure rule; do not add UI, live-refresh, AI-commit or browser tests to the fixed PR gate.

**Manual checks.** When a change touches the interface or its interactions, or before a release,
check the installed DSH by hand:

- open the panel and check the theme and language;
- open the Git tab, a diff tab and the plugin detail page's Settings tab for the first time and confirm
  each surface requests only its own chunk on demand (not at plugin startup) and shows its localized
  loading state before the content appears;
- make one chunk load fail (for example block or temporarily remove its file, or interrupt its request),
  confirm the localized failure message and Retry button appear while other tabs, the guide entry,
  shortcuts and menus stay usable, then restore the chunk and retry;
- close a surface before its chunk finishes loading and confirm the late result is ignored;
- after editing a panel, diff or settings source or stylesheet, let `pnpm build` (or a full `pnpm dev`
  rebuild) finish, reload or hot-update the existing page, and confirm the browser requests the changed
  chunk and the updated `client.js` revision and the change appears;
- switch repositories;
- stage, discard and commit a change;
- view the diff and the commit graph;
- open a long-line diff, toggle the Settings tab's line-wrap switch, save, and confirm the open
  diff tab wraps and unwraps without reloading its content;
- open the branch and remote menus and try one sync;
- change a file outside the plugin and confirm the panel updates (use Refresh if needed).

CI runs `pnpm build && pnpm check` in a single Ubuntu job on Node 24; keep scripts and tests working
on Linux, Windows and macOS.

## Security and privacy
Treat every path, diff, filename and model answer as untrusted input.

- **Keep the trust fence closed.** Both routes use [http/trust.ts](../src/host/http/trust.ts) (bundle header,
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
- Before opening: build artifacts with `pnpm build`; pass `pnpm check`; run the manual checks above
  when the interface, interactions or release artifacts change; keep both READMEs, the project spec
  and `CHANGELOG.md` in step.

## Releases
This repository does not follow SemVer or any other versioning policy. The maintainer chooses version
numbers and release timing by feel; major/minor/patch numbers carry no compatibility promise and say
nothing about the size of a change. Only the version string shapes and release mechanics below are
fixed.

The maintainer cuts releases. A preview is a prerelease of the same package, never a second package,
index source or catalog entry.

- **One package name.** Only `dsh-git-sidepanel` is published; no `-dev` package or second plugin-index
  entry. `main` is the only long-lived branch; short-lived branches are deleted after merge.
- **Stable releases use `X.Y.Z`.** Bump `version` and update [CHANGELOG.md](CHANGELOG.md) together,
  regenerate ignored artifacts, publish by hand with `pnpm publish` (`prepublishOnly` runs
  `pnpm build && pnpm check`), then push `vX.Y.Z`. The
  [Release workflow](../.github/workflows/release.yml) reruns the build and `pnpm check`, then creates the
  GitHub Release from the changelog; failure stops it. Do not create the release by hand. Keep
  [LICENSE](../LICENSE) and [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) current.
- **Previews use `X.Y.Z-dev.N`**, published with `pnpm publish --tag dev` and tagged `vX.Y.Z-dev.N`; the
  workflow marks it pre-release. `latest` stays on the newest stable — check with
  `npm dist-tag ls dsh-git-sidepanel` after publishing; never retag or republish, bump `N` instead. The
  workflow needs no registry credentials; retry from Actions against an existing tag to refresh the body.
- **`engines.dsh` describes the Host line the version runs on.** Do not advertise an unreleased DSH
  preview in the manager or Discover; point readers at a checkout instead. The install section must say
  how to reach a preview (version list or exact version in the install spec).
