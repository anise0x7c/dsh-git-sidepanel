# Styles

The browser half authors standard CSS Modules and ships one injected stylesheet.
Components import a default class map; `scripts/css-modules-plugin.ts` compiles
`*.module.css` with [Lightning CSS](https://lightningcss.dev) and emits scoped
CSS text plus the class map. There is no project-owned parser or scoping pass.

## Build pipeline

- Lightning CSS scopes each local class to the project-relative module path as
  `dshgg-[local]_[path-hash]`, stable across content edits, rebuilds and
  platforms. `src/client/styles/index.ts` concatenates module `css` exports in
  cascade order; `src/client/styles.ts` refcounts one
  `<style data-plugin="dsh-git-sidepanel">` tag per document.
- Standard CSS Modules features (`:global(...)`, `composes`, camelCase classes)
  stay available. Keyframes stay global and `dshgg-*` prefixed. Components import
  the default map and combine classes with `cx`; the DOM carries only the scoped
  class, with no readable alias.

## Conventions

- Shared primitives live in `src/client/styles/` (foundation, controls, chrome,
  menus, forms, states, overlays). A feature keeps `<Component>.module.css`
  beside its component and adds new stylesheets to `styles/index.ts` at the
  cascade position they need.
- Use host tokens (`var(--dsw-*)` / `var(--ds-*)`); the one raw palette is the
  Code OSS commit-graph palette (`--dshgg-scm-*`) in `graph.module.css` with dark
  variants under `body[data-ds-dark-theme]`.
- Declare standard properties without hand-written vendor-prefixed duplicates;
  Lightning CSS owns prefixing, and pairing `backdrop-filter` with
  `-webkit-backdrop-filter` made the build emit only the prefixed alias.
- Keep shared primitives shared: `.row` in `controls.module.css` owns row height,
  padding, hover surface and focus ring; feature rows add content or graph
  geometry with `cx`. Buttons compose `.btn` / `.iconBtn` / `.btnPrimary`.
- Cross-module context uses stable data attributes (`data-section-header`,
  `data-section-actions`) or semantic state hooks, never another module's scoped
  class. `:global(...)` is reserved for `.dshgg-root` and the host theme
  attribute; `composes` replaces copied declarations.
- Render class values from the imported map; literal classes are limited to the
  public mount `.dshgg-root` and graph drawing hooks `dshgg-graphGap` /
  `dshgg-graphLines`. Keep motion with its surface: keyframes are named
  `dshgg-<concern>` and paired with `prefers-reduced-motion: reduce`.

## Verify

Run `pnpm check` for types, lint, CSS Modules compilation, unit/UI behavior and
build freshness, then `pnpm test:e2e` for real-browser visual and interaction
checks. `test/css-modules.test.ts` compiles real modules and covers scoping,
stable path hashes, isolation, `:global`, `composes` and invalid CSS failures;
`test/e2e/styles.spec.ts` reads computed styles, layout, light/dark themes,
hover/focus and reduced motion against the built bundle in Chromium. UI tests
locate elements through stable `dshgg-<local>_` prefixes (`hasClass` /
`scopedClass`) without hashes; no test greps authored CSS source text.
