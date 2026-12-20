# Contributing to dsh-git-sidepanel

**English** · [中文](CONTRIBUTING.zh.md)

`dsh-git-sidepanel` is the Git source-control sidebar for the DeepSeek Harness
(DSH) Web GUI. The maintainer sets direction and accepts the result. Setup,
commands and what each gate checks live in
[Development](README.md#development); this guide is the policy on top of them.

## Ask first

Open an issue rather than a finished patch for:

- a new setting, RPC operation or host service;
- anything that sends repository content off the machine;
- anything that removes or changes a confirmation.

## Where a change belongs

Read [Architecture](docs/ARCHITECTURE.md) before moving logic across a module
boundary; its [directory map](docs/ARCHITECTURE.md#directory-map) and
[dependency direction](docs/ARCHITECTURE.md#dependency-direction) decide where
new code goes. Host and file operations live in `src/host/`, browser code in
`src/client/`, the wire contract in `src/shared/`. What users see belongs in
the [project spec](.spec-driven-dev/dsh-git-sidepanel/spec.md) and the README
overview — never in `docs/ARCHITECTURE.md`.

## The change loop

1. **Change the owning module.** Follow the conventions below; do not hop a
   runtime boundary to avoid a test.
2. **Regenerate the artifacts** with `pnpm build`. They are generated, ignored
   by Git, and shipped in the npm package — never hand-edit them, and never
   rename the entry points.
3. **Update the docs in pairs.** [README.md](README.md) with
   [README.zh.md](README.zh.md) and the
   [project spec](.spec-driven-dev/dsh-git-sidepanel/spec.md), plus an entry in
   [CHANGELOG.md](CHANGELOG.md).
4. **Run `pnpm check`**, and `pnpm verify:contract` as well when you touch
   registration, a context menu or a Slot contract. Pass an explicit
   `--dsh-root <path>` or set `DSH_ROOT`; the check never guesses an installation.
   CI installs the pinned public DSH registries into `.temp/dsh-contract` and
   runs the same contract check after the portable gate, and a failure blocks
   the run. If you cannot run the second one locally, say so instead of
   reporting it as verified.

## Verify in the running GUI

A green gate does not prove the panel renders. Use the existing Web GUI, not a
second server, and check that the served bundle is yours: `/plugins/events`
lists this plugin in `graph.entries` with the `url` and `rev` to compare.

Smoke-test the changed interaction and its neighbor — for a menu, pointer and
keyboard invocation, the action on the selected row, and focus after dismissal.
If you cannot drive the page, report what you have (served artifact, Slot state,
contract check) and leave the click-through to the reviewer.

## Code conventions

- Two-space indent, single quotes, no semicolons or tabs, English comments,
  concise JSDoc on exports.
- Every visible string goes through `ctx.locale.bind('gitSidepanel')`, with the
  key in both `en.ts` and `zh.ts` and matching placeholders. No raw English, no
  bare error code, no absolute path reaches the panel.
- Style with `--dsw-*` tokens; `.dshgg-row` owns row height, padding, hover and
  focus ring. Menu triggers stay keyboard-reachable.
- Keep runtime dependencies to `@deepseek-ai/schemastery` alone: DSH validates
  a plugin's exported `Config` with it, and only `src/host/config.ts` may import
  it (the architecture gate enforces both). Check `engines.dsh` and the
  module-table limits before adding a client external.

## Tests

Use `node:test` only — no third-party runner, no DOM library.

- Pure rules: unit tests that need no build, DOM or Git process.
- Host behavior: real Git fixtures, cleaned up from a module-level `after()`.
- Rendered behavior: `test/ui/<surface>.test.ts` mounted through
  [ui-panel](test/support/ui-panel.ts); extend
  [mini-react](test/support/mini-react.ts) instead of reaching into internals.
- Doubles mirror the real Host's payloads and ordering, starting from the
  [fake context](test/support/fake-ctx.ts).

Prefer a failing regression test first, and never weaken an assertion or a
deliberate architecture violation to make a change pass. Cover the failure
states: a new operation needs its error codes, its abort path and its empty or
oversized inputs; a new interaction needs the state it disables and the state it
must not overwrite.

## Security and privacy

Treat every path, diff, filename and model answer as untrusted input.

- **Keep the trust fence closed.** Both routes are guarded by
  [http/trust.ts](src/host/http/trust.ts): the bundle header, an unproxied
  loopback socket, a loopback Host header and same-origin markers. Never add a
  route, proxy path or CORS exception that widens it.
- **Session ids are addressing, not authorization.** The Host's owner-Peer
  admission and the local trust fence are the caller boundary. Session ids and
  Host-assigned repository identities are directory and log namespaces; a
  trusted local Peer can address any Session it knows, so do not describe them
  as per-Session authentication or offer the plugin as multi-user isolation on
  a shared Host. Session labels still separate output rows, watch
  subscriptions and repository identities to prevent accidental cross-panel
  interference.
- **Never accept a repository path from the browser.** The Host resolves the
  repository from the Session, and Git runs through argument vectors, never a
  shell. The executor discards inherited `GIT_*` variables and disables
  `core.fsmonitor`; do not add a Git-spawning path that bypasses it. Local
  hooks, credential helpers and transports remain trusted user configuration.
- **Repository content stays local** unless the feature is explicitly about
  sending it. That needs the maintainer's agreement, a line in the guides, a
  size cap and a local filter for obvious secret files; the excerpt may leave
  only toward the configured model provider.
- **Do not remove a confirmation without a replacement.** Staging everything,
  discarding, or committing during a merge conflict keeps an explicit
  confirmation or an equally visible guard. A stale staging decision must fail
  closed.
- **Report failures with stable codes and localized copy**, and never leave the
  repository half-changed without saying so.

## Pull requests

- One intent per pull request. A feature, a changed default and a removed
  confirmation are three pull requests.
- State the user-visible change, its failure states, what you verified and what
  you could not. Include the commands you ran.
- Conventional Commits with an imperative subject, for example
  `feat(panel): add a More actions menu to the branch toolbar`; rebase on
  `main`. Do not bump the version or push a tag.
- CI must be green before review.
- AI-assisted work is welcome and must be declared per
  [AI-DECLARATION.md](AI-DECLARATION.md). Machine-translated guides must be read
  end to end: a translation that changes a documented behavior is a defect.

### What review looks at

| Area | The question |
| --- | --- |
| Scope | Does it do exactly one thing? |
| Behavior | Are the change and its failure states described? |
| Security | Does it widen the fence, send content off the machine, or drop a guard? |
| Tests | Failure states covered, not only the happy path? |
| Docs | Both guides and the changelog in step with the code? |
| Artifacts | Regenerated from source, passing `pnpm check`? |
| Conventions | Locale keys, `--dsw-*`, `.dshgg-row`, keyboard access? |

## Releases

The maintainer cuts releases. A preview is a prerelease of the same package,
never a second package, index source or catalog entry.

- **One package name.** `dsh-git-sidepanel` is the only package published. Do
  not publish a `-dev` package or a second plugin-index entry: an index is keyed
  by package name, so a second entry would read as a second plugin.
- **`main` is the only long-lived branch.** Work lands on short-lived branches
  that are deleted once they reach `main`. A `dev/*` branch that `main` only
  fast-forwards onto carries no commit of its own; the tags and the changelog
  already say which release contains what.
- **Stable releases use `X.Y.Z` and ship from a pushed tag.** Bump `version`
   and write the [CHANGELOG.md](CHANGELOG.md) entry in the same change,
   regenerate the artifacts (they are not tracked), publish by hand with
   `pnpm publish` (`prepublishOnly` rebuilds the entries and runs `pnpm check`,
   so the registry copy is the tagged state), then push `vX.Y.Z`. The
   [Release workflow](.github/workflows/release.yml) takes over: frozen install,
   build, `pnpm check`, preparation of the pinned public DSH registry root and
   `pnpm verify:contract`, then a GitHub Release whose notes are that changelog
   section; a failing gate or contract check stops the release. Do not create
   the release by hand. [LICENSE](LICENSE) and
  [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) stay current in the same
  change that changes what ships.
- **Previews use a prerelease of the next stable version** — `X.Y.Z-dev.N` —
  published by hand with `pnpm publish --tag dev` and tagged `vX.Y.Z-dev.N`; the
  same workflow marks the GitHub Release a pre-release. `latest` keeps pointing
  at the newest stable: confirm with `npm dist-tag ls dsh-git-sidepanel` after
  every publish, and never retag or republish a version — bump `N` instead.
- **The workflow needs no registry credentials.** It only creates the GitHub
  Release with the job's own token; npm publishing stays local. Run the workflow
  from the Actions tab against an existing tag to retry: the release body is
  refreshed in place.
- **`engines.dsh` describes the Host line the version really runs on.** The
  built-in manager and the Discover tab refuse a version whose range excludes
  the running Host, so a preview written for an unreleased DSH line cannot be
  installed from either; do not advertise it there, and point readers at a
  checkout instead.
- **The install section says how to reach a preview** — the plugin's version
  list or an exact version in the install spec. Keep that sentence true when the
  dist-tag or the spec form changes.

## Before you open the pull request

- [ ] `pnpm check` passes; `pnpm verify:contract` too if a boundary moved,
  with an explicit `--dsh-root` or `DSH_ROOT`.
- [ ] Artifacts came from `pnpm build`.
- [ ] Both guides, the changelog and the code agree.
- [ ] Failure states are tested; no guard was removed without a replacement.
- [ ] AI assistance is declared.
