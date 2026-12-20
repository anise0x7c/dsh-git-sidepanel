# AGENTS.md

`dsh-git-sidepanel` adds a Code OSS-style Git source-control sidebar to
the DeepSeek Harness (DSH) Web GUI. This file covers the contributor workflow;
use the linked docs for behavior and implementation details.

## Where to look

- **User-visible behavior:** the [project spec](.spec-driven-dev/dsh-git-sidepanel/spec.md).
  Check the relevant requirement before changing an interaction or its failure states.
- **Module ownership:** use the [directory map](docs/ARCHITECTURE.md#directory-map)
  to find the owner, then check [dependency direction](docs/ARCHITECTURE.md#dependency-direction)
  before introducing an import or moving logic between modules.
- **Host RPC and file operations:** read
  [Host trust and execution](.spec-driven-dev/dsh-git-sidepanel/requirements/host-trust-and-execution.md)
  alongside the [runtime contracts](docs/ARCHITECTURE.md#runtime-contracts).
  For remote operations, also check [Remote data flow](docs/ARCHITECTURE.md#remote-data-flow).
- **Browser integration:** use the [runtime contracts](docs/ARCHITECTURE.md#runtime-contracts)
  for loader exports, Slot props, and host primitives. For the context-menu
  resolver's callback payload, see item 7 under [Data flow](docs/ARCHITECTURE.md#data-flow).

## Development workflow

1. Follow the [README setup](README.md#development) for Node, pinned pnpm, and
   frozen installation. Build with `pnpm build` before testing or installing a
   checkout; the generated entries are not tracked. Use its Linux sandbox
   workaround only when the pnpm store lock is blocked. For bundle installation,
   see [Install and open](README.md#install-and-open).
2. Make changes in the owning source module. Follow the architecture guide's
   [Adding code](docs/ARCHITECTURE.md#adding-code) checklist for new hooks,
   views, pure rules, and RPC operations.
3. Use the [build and quality gates](docs/ARCHITECTURE.md#build-and-quality-gates)
   for the source-to-artifact workflow. If investigating stale output, check it
   before rebuilding so the rebuild does not erase the evidence.
4. For registration or context-menu changes, run the real installed-DSH
   contract check in addition to the portable gate, passing `--dsh-root <path>`
   or setting `DSH_ROOT`; the check never guesses an installation. CI installs
   the pinned public DSH registries into `.temp/dsh-contract` and runs the same
   check after the portable gate; a failure blocks the run. Report any check
   you could not run as unverified, not as a pass.

- Never hand-edit generated artifacts or rename package entry points such as
  `./client`. `index.js` and `client.js` are built by `pnpm build`, ignored by
  Git, and shipped only in the npm package; their source maps are built beside
  them, stay in the checkout for debugging, and are not published. Regenerate
  all four from source.
- Keep runtime dependencies to `@deepseek-ai/schemastery` alone: DSH validates
  a plugin's exported `Config` with it, and only `src/host/config.ts` may import
  it (the architecture gate enforces both). Before adding a client external,
  check `engines.dsh` in [package.json](package.json) and the module-table
  limits in the runtime contracts. Do not use release-age exclusions to bypass
  pnpm's 24-hour window or upgrade to a patch on its release day.
- Keep scratch output under ignored `.temp/`: caches, logs and browser profiles
  under `.temp/cache/`; screenshots and probe HTML under `.temp/preview/`.
  Don't create another root-level scratch directory or hand-edit `node_modules/`
  or tool-managed files. Tests use OS temp directories (`mkdtemp`) unless they
  specifically need a path inside the workspace.

## Verify in the running GUI

- Use the existing Web GUI, not a second server. Verify its Web build/watch setup
  before promising HMR. If a page refresh still shows old behavior, inspect
  `/plugins/events`, locate this bundle in `graph.entries`, and check the served
  artifact using its `url` and `rev` rather than relying on the local build alone.
- Smoke-test the changed interaction and the closest neighboring interaction.
  For example, a context-menu change should cover both pointer and keyboard
  invocation, the action on the selected row, and focus after dismissal.
- If you cannot interact with the live page, report the evidence you do have
  (served artifact, Slot state, or contract test) and give the user a short
  click-through for whatever remains unverified.
- Do not log repository contents or send them outside the local loopback route.

## Code conventions

- Use two-space indentation, single quotes, no semicolons or tabs, and English
  comments. Keep functions small and give exported helpers concise JSDoc.
- Bind visible strings through `ctx.locale.bind('gitSidepanel')`; keep keys and
  interpolation placeholders in sync across both UI dictionaries.
- Author styles as CSS modules. A feature keeps `<Component>.module.css` beside
  its `.tsx`; shared primitives live under `src/client/styles/`. Import the
  default class map and resolve classes with `cx`; do not write a raw
  `dshgg-` class name outside the panel root and the two drawing hooks. One
  class has one owner, and a rule's subject class must live in that owner. Read
  [the style guide](docs/STYLE.md) before adding a class, a shared primitive or
  a global escape; a cross-module ancestor uses the other module's
  `:global(.dshgg-<alias>)`, never a local class.
- Use `--dsw-*` for Host theme tokens. Keep the shared `.row` responsible for
  height, padding, hover surface and focus ring; row-specific styles add content
  or graph geometry, not a second row layout. Put motion with the surface it
  moves. Refer to the runtime contracts for the commit graph palette exception.
- Keep menu triggers keyboard-accessible (`tabIndex` and `aria-haspopup="menu"`
  where appropriate). Preserve the Host's dismissal and focus behavior.
- Never write a ref's `current` in a component or custom hook render body.
  Commit latest-value refs and repository generations in layout effects; keep
  the busy ref updated only by the busy-owning `perform`/`setBusy` path.
  [The render-ref regression test](test/unit/client-render-refs.test.ts) checks
  this rule over the browser AST.
- Take asynchronous guards from [guards.ts](src/client/panel/hooks/guards.ts)
  instead of reading `mounted`, counting requests or numbering repositories in a
  feature hook; only the documented exceptions may read `mounted` directly.
- Add a menu command as one entry in `src/client/panel/commands/*` and one row in
  its view, not as another hand-written guard/close/run wrapper.
- Keep hooks inside the architecture gate's limits (300 lines per module, 150 per
  function, 12 returned members) and lower or delete the matching
  [baseline](test/support/hook-baseline.ts) entry when a refactor shrinks a
  module.

## Tests

- Use `node:test` only; do not introduce third-party test or DOM libraries.
  Keep pure unit tests runnable without a build, DOM, or Git process. Use real
  Git fixtures for Host behavior; clean them up with module-level `after()` hooks.
- Extend [mini-react](test/support/mini-react.ts) for UI coverage rather than
  reaching into component internals. Loader and UI integration tests should
  exercise the built bundle, not just its source entry points. The harness
  models focus and `document.activeElement`, event bubbling with
  `stopPropagation`, and Escape bubbling; prefer semantic assertions
  (`aria-current`, `aria-expanded`, roles, focus) over SVG path literals.
- Put rendered-UI behavior in the matching `test/ui/<surface>.test.ts` and add
  its helpers to [ui-panel](test/support/ui-panel.ts) instead of growing a
  private fixture. Mount and clean up through that harness, so a failure still
  restores the timer, fetch and document globals.
- Run `test/style-architecture.test.ts` through `pnpm check`; it rejects
  duplicate class owners, unassembled or orphaned stylesheets, unknown or unused
  classes, plain `.css` files, raw class names, implicit foreign contexts,
  global escapes, `!important`, off-palette colors and bad keyframes. Add an
  intentional-violation case when you add a style rule to the gate.
- Have doubles mirror the real Host's payloads and call ordering; use the
  existing [fake context](test/support/fake-ctx.ts) as a starting point.
  Prefer a failing regression test first. Do not weaken behavioral assertions
  or replace the architecture gate's intentional violations with passing cases.

## Docs and releases

- Keep the README overview and the project spec in step when behavior changes.
  Describe what users see and do there; put changes to module boundaries and
  runtime contracts in the architecture guide.
- Keep [README.md](README.md) and [README.zh.md](README.zh.md) in step: the
  overview, screenshots and install steps exist in both, using the same
  screenshots under `assets/`.
- Record notable changes in [CHANGELOG.md](CHANGELOG.md) as short,
  user-facing entries rather than implementation narratives. Do not commit,
  push, or bump versions unless explicitly asked. When requested, use
  Conventional Commits with an imperative subject, and use SemVer for version
  bumps. Update the changelog in the same change as the version bump.
- Releases follow [CONTRIBUTING.md](CONTRIBUTING.md#releases): one package name,
  stable `X.Y.Z` under `latest`, previews as `X.Y.Z-dev.N` under the `dev`
  dist-tag, and no second package, index entry or long-lived `dev/*` branch.
  `prepublishOnly` runs `pnpm build && pnpm check`. Publish to npm by hand,
  then push the version tag: the
  [Release workflow](.github/workflows/release.yml) creates the GitHub Release
  from that version's changelog section after the same build, portable gate
  and installed-DSH contract check. Do not create the release by hand.
- Keep [LICENSE](LICENSE) and [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)
  current. A file derived from another project keeps that project's copyright
  line and is named there with its license and holder; a newly distributed
  dependency or asset updates the notice in the same change.
- Internal guides (`docs/`, `.spec-driven-dev/`) belong to the repository, not
  the npm package; `package.json` `files` ships only user-facing docs and
  runtime artifacts.

## Spec-driven development

This project records its working agreements and current behavior under
`.spec-driven-dev/`:

- `.spec-driven-dev/spec-workflow/spec.md` — how we work, including the rules
  for user-visible requirements, documentation, changelog entries and package
  contents; read it before changing behavior.
- `.spec-driven-dev/dsh-git-sidepanel/spec.md` — the project's current
  observable behavior, indexed into `requirements/` with an approximately
  two-sentence summary per requirement. Larger projects can make it long, so
  search and filter it. Requirements describe user-visible behavior and
  boundaries, not pixel values or internal algorithms.

- **MUST** read both specs before changing observable behavior and maintain the
  project spec directly in the same change, so it stays true.
- **MUST** update the workflow spec and this section in the same change whenever
  the way we work changes.
- Do not require change directories, proposals, task lists, deltas or archives;
- no fixed step order is required, but only the spec documents remain in the end.
