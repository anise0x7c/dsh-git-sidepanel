# Styles

The browser half authors standard CSS Modules and ships one shared base
stylesheet in the entry plus one feature stylesheet per lazy chunk. Components
import a default class map; `scripts/css-modules-plugin.ts` compiles
`*.module.css` with [Lightning CSS](https://lightningcss.dev) and emits scoped
CSS text plus the class map. There is no project-owned parser or scoping pass.

## Build pipeline

- Lightning CSS scopes each local class to the project-relative module path as
  `dshgg-[local]_[path-hash]`, stable across content edits, rebuilds and
  platforms. `src/client/styles/index.ts` concatenates only the shared base
  modules in cascade order; each `src/client/chunks/*` entry exports the CSS
  text of its feature modules. `src/client/styles.ts` refcounts keyed
  `<style data-plugin="dsh-git-sidepanel" data-style-key="...">` tags per
  document and owner key (`base`, `panel`, `diff`, `settings`); the entry holds
  `base`, while a loaded chunk's component holds its feature key only while
  mounted.
- Standard CSS Modules features (`:global(...)`, `composes`, camelCase classes)
  stay available. Keyframes stay global and `dshgg-*` prefixed. Components import
  the default map and combine classes with `cx`; the DOM carries only the scoped
  class, with no readable alias.

## Conventions

- Shared primitives live in `src/client/styles/` (foundation, controls, chrome,
  menus, forms, states, overlays). A feature keeps `<Component>.module.css`
  beside its component and adds its `css` export to the owning chunk entry
  under `src/client/chunks/` at the cascade position it needs. Only shared
  base styles belong in `styles/index.ts`.
- The settings form uses the host's `Switch` for its boolean field; its other
  controls are the plugin's own primitives styled with host tokens and the
  host settings-card material.
- Use host tokens (`var(--dsw-*)` / `var(--ds-*)`); the one raw palette is the
  Code OSS commit-graph palette (`--dshgg-scm-*`) in `graph.module.css` with dark
  variants under `body[data-ds-dark-theme]`.
- Declare standard properties without hand-written vendor-prefixed duplicates;
  Lightning CSS owns prefixing, and pairing `backdrop-filter` with
  `-webkit-backdrop-filter` made the build emit only the prefixed alias.
- Keep shared primitives shared: `.row` in `controls.module.css` owns row height,
  padding, hover surface and focus ring; feature rows add content or graph
  geometry with `cx`. A row's selectable content uses `.rowButton` inside the
  row; buttons compose `.btn` / `.iconBtn` / `.btnPrimary`.
- Each pane-level section root carries 6-pixel vertical and 4-pixel horizontal
  padding, while the split container has no padding. Nested change-group
  sections add no padding and carry their nesting inside the section toggle, so
  section insets never accumulate per level. Pane-level headers pin at their
  6-pixel top inset and mask the strip above them, so they do not shift before
  sticking. In a multi-repository Workspace the repository header pins directly
  below the Workspace header and its change-group headers pin below that; with
  one repository, change groups pin directly below Workspace. Pane and
  repository bodies are stacking contexts below their headers, so nested
  headers and their open menus order among siblings without ever painting over
  the header above them. The repository header owns the opaque pane surface,
  following the floating tab's layer-2 paint. Section headers and toggles use
  the 22px row height and a bold 13px title, while rows and notes keep their
  own inline inset. Repository rows drop their trailing inset so their action
  column shares the pane-level headers' trailing column above the same
  reserved scrollbar gutter. Row and guide geometry uses a shared 10-pixel
  nesting step.
- A change group's header and file rows share one 22-pixel trailing action
  grid: the row's status letter takes the menu trigger's column and its inline
  actions take the group-action columns above it. Rows outside a change group,
  such as commit-details files, keep the shared row's trailing inset.
- The pane divider consumes one pixel in layout and carries no padding or
  margin; an out-of-flow hit area preserves its pointer target, and its
  3-pixel hover highlight paints as an overlay so panes do not move.
- Every plugin-owned vertical scroll container reserves its gutter with
  `scrollbar-gutter: stable`, so revealing a scrollbar never changes the
  content width. A surface that intentionally hides its scrollbar, such as the
  expanded panel menu, opts out with `scrollbar-gutter: auto`.
- Cross-module context uses stable data attributes (`data-section-header`,
  `data-section-actions`) or semantic state hooks, never another module's scoped
  class. `:global(...)` is reserved for `.dshgg-root` and the host theme
  attribute; `composes` replaces copied declarations.
- Render class values from the imported map; literal classes are limited to the
  public mount `.dshgg-root` and graph drawing hooks `dshgg-graphGap` /
  `dshgg-graphLines`. Keep motion with its surface: keyframes are named
  `dshgg-<concern>` and paired with `prefers-reduced-motion: reduce`.

## Verify

Run `pnpm check` for types, lint, tests and build freshness. After changing
styles, open the panel in an installed DSH and check the affected surfaces in
the light and dark themes, including hover/focus states and reduced motion
where relevant. For a feature stylesheet, also verify its chunk's first open and
that the styles apply only while the loaded surface is mounted.
