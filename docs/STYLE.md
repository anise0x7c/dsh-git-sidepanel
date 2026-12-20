# Style architecture

The browser half ships one injected stylesheet, but its authoring surface is a
set of CSS modules. The build scopes every class to its file and the component
imports the resulting class map; the shared `dshgg-` prefix is no longer the
only thing keeping two surfaces apart.

## Why modules instead of more prefixes

The former sheet was split into nineteen "areas" (`rows.css`, `motion.css`,
`commit-detail.css`, …). Most classes lived in one area, but a few were restyled
from three or four files: `.commitCard` in the details, output and motion
sheets; `.iconBtn` in the buttons, rows, section and motion sheets; `.menu` in
the branch-menu, SCM-menu and section sheets. Finding a component's styles meant
grepping for its class name, and a new rule could silently reach another
surface. The prefix told you the styles were probably ours; it did not tell you
where they belonged.

The current model has two guarantees:

- **Scoping is structural.** `scripts/css-modules.ts` turns `.commitCard` into
  `.dshgg-commitCard_<path-hash>`; another module can define the same source
  name without a collision. The DOM keeps the readable alias
  `dshgg-commitCard` alongside it for tests and devtools, but no CSS rule
  matches the alias.
- **Ownership is explicit.** A class is owned by exactly one module, and a rule
  whose subject is that class lives in that owner. A component's styles
  therefore have one home; cross-surface changes are either a modifier class or
  a visible change to the shared primitive.

`test/style-architecture.test.ts` enforces both, plus assembly, usage, raw
class, `:global`, color and keyframe rules. It is part of `pnpm check`.

## Module map

Shared modules live under `src/client/styles/`; feature modules sit next to the
component that owns them.

| Module | Owns |
| --- | --- |
| `styles/foundation.module.css` | Panel root, stage/content box, scroll frame, tab titles, disclosure chevron |
| `styles/controls.module.css` | Icon/text buttons, links, the compact row family (file, folder, status), row-action variant |
| `styles/chrome.module.css` | Section headers and bodies, toolbar, combined repository and branch picker summary, split panes and divider |
| `styles/menus.module.css` | Dropdown surface, rows, groups, separators, trigger wrappers, commit/SCM/panel menu variants |
| `styles/forms.module.css` | Dialog fields, labels, hints, inputs and selects |
| `styles/states.module.css` | Empty, clean and note states |
| `styles/overlays.module.css` | Floating prompt, details/output card surface, shared card header, prompt/card motion |
| `panel/views/CommitBox.module.css` | Message field, generation control, split commit button |
| `panel/views/CommitDetails.module.css` | Details metadata, body and files heading |
| `panel/views/SyncStatus.module.css` | Shared up/down arrow and count divergence display |
| `panel/views/RepositoriesSection.module.css` | Repository header gap, body inset, bottom divider, bounded scrolling list, subtree disclosure controls, selected repository-icon tone and disabled row treatment |
| `panel/views/OutputPanel.module.css` | Output tabs, log rows and the output-card modifier |
| `panel/views/PickerPanel.module.css` | Toolbar picker side-by-side columns, headings, independently scrolling lists, rows, check slot and notes |
| `panel/views/graph/graph.module.css` | Graph palette, line layer, node cell, commit rows, badges, expanded change rows, paging |
| `diff/DiffPanel.module.css` | Diff header, path/badge, line grid and notes |
| `settings/AiCommitSettings.module.css` | AI commit settings page: head, groups and cards, field rows, segmented choices, notes, counter, prompt preview and the action bar |

Feature modules are intended for their own component directory and the
assembly. Shared modules may be imported anywhere. A new feature surface gets
its own module beside its `.tsx`; do not add it to a shared module just to
avoid a file, and if another surface needs a feature class, extract a modifier
or a shared primitive instead of importing the feature map sideways.

## Authoring rules

1. **One class, one owner.** A source class name is defined in one module. Two
   modules cannot both own `.card`, even if scoping would keep them apart; the
   second rule is a duplicate owner and the gate fails. Two classes in one
   module may not collapse to the same camelCase map key (`.foo-bar` and
   `.fooBar`).
   Every authored stylesheet is a `*.module.css`; a plain `.css` file is
   rejected because it has no class map and no scope.
2. **The subject owns the rule.** In `.sectionHeader:has(.menu)` the subject is
   `.sectionHeader`, so the rule belongs to the section module, not the menu
   module. In `.menu.panelMenu` the subject is `.menu`, so both the base rule and
   its modifier live in the menu module.
3. **Style a subtree, not a foreign class.** A rule may use another module's
   class as an ancestor only through its alias:
   `:global(.dshgg-sectionHeader) .iconBtn`. Every *local* class in a selector
   must be owned by that module or rendered from that module's class map;
   otherwise the scoped selector silently matches nothing. The gate's
   `foreign-context` rule enforces this. If a control needs a different size
   inside a container, add a modifier to the control (`rowAction`,
   `footerButton`) instead of reaching into the control from the container.
4. **Compose class maps.** Import the module's default map and use `cx()` for
   multiple or conditional classes:
   ```tsx
   import { cx } from '../../styles/cx.ts'
   import controls from '../../styles/controls.module.css'
   import styles from './CommitBox.module.css'

   <button className={cx(controls.btn, controls.btnPrimary, styles.commitMain)} />
   ```
5. **No raw class names.** JSX and class-name props take a resolved map value.
   Only `dshgg-root` (the global mount point) and the two drawing hooks
   `dshgg-graphGap`/`dshgg-graphLines` are rendered literally; the gate rejects
   anything else.
6. **`:global` is for the panel root and explicit cross-module context.**
   `:global(.dshgg-root)`, `:global(body[data-ds-dark-theme])` and
   `:global(.dshgg-<alias>)` for another module's class are the documented
   escapes. The alias must be exported by a different stylesheet; using a
   module's own alias globally is rejected, and an unknown global class means
   the rule escaped its module.
7. **Host tokens, not values.** Use `var(--dsw-*)` for color, border, surface,
   focus and type. The one exception is the Code OSS graph palette in
   `graph.module.css`, whose `--dshgg-scm-*` values are documented in the
   project spec.
8. **Motion stays with its surface.** A keyframe is named `dshgg-<concern>` and
   declared once. Put the animation on the element it moves and pair it with a
   `prefers-reduced-motion` rule in the same module.
9. **Cascade order is assembly order.** `styles/index.ts` lists shared modules
   first and feature modules later. A later module can refine an earlier one
   (`outputCard` over `commitCard`); do not rely on selector specificity to
   beat the order. Keep the order comment in that module truthful. Only
   `styles/index.ts` imports a module's `css` text; everyone else imports the
   class map.

## How scoping renders

For `<div className={styles.commitCard}>` the bundle emits:

```html
<div class="dshgg-commitCard_9f3a1c dshgg-commitCard"></div>
```

The injected sheet contains only `.dshgg-commitCard_9f3a1c`. The suffix is the
first six hex characters of a SHA-256 of the project-relative module path, so it
is stable across rebuilds and content edits during `pnpm dev`. The alias is the
historical class name: existing DOM tests, the E2E selectors and a developer
inspecting devtools keep working, while a duplicate source name in another
module gets a different scoped class instead of a collision.

Cross-module context is the one place the alias is also a selector input:
`:global(.dshgg-sectionHeader) .iconBtn` scopes the button to the controls
module while matching the section header's stable alias. The gate verifies that
the alias belongs to another stylesheet; the subject still comes from the local
map.

## Adding or changing a style

1. Find the owner in the module map. If the component is new, create
   `<Component>.module.css` beside it.
2. Add the class in that module with a subject rule; update the component to
   read it through the imported map.
3. If another surface needs the same treatment, extract a shared primitive
   instead of copying the rule, and move the class to a shared module.
4. If the change is a variant of a shared control, add a modifier class in the
   feature module and apply it with `cx`.
5. Run `pnpm check`. The style gate names the file and class for duplicate
   owners, unassembled modules, unknown or unused classes, raw classes, global
   escapes, `!important`, off-palette colors and bad keyframes.

## Common tasks

- **Change the details card surface:** `styles/overlays.module.css`
  (`.commitCard`).
- **Change the output card layout:** `OutputPanel.module.css`
  (`.outputCard`, `.outputBody`, `.outputTabs`).
- **Change a row's height, padding or hover:** `styles/controls.module.css`
  (`.row`). Do not add a second row layout in a feature module.
- **Add a menu item width or group treatment:** `styles/menus.module.css`.
- **Change a button's size inside file rows:** `styles/controls.module.css`
  (`.rowAction`), applied by `rows.tsx`; not the row module.
- **Change prompt footer buttons:** `styles/overlays.module.css`
  (`.footerButton`), applied by `FloatingPanel.tsx`; not a descendant override
  of `.btn`.
- **Change graph geometry or palette:** `panel/views/graph/graph.module.css`;
  keep the Code OSS equivalence tests green.
- **Add a new surface:** create its feature module, import it in
  `styles/index.ts` after the shared modules, and import its map in the
  component.

## Tests

- `test/style-architecture.test.ts` is the governance gate; it also contains
  intentional-violation cases for every rule.
- Structural style regressions stay in `test/unit/*-style.test.ts` and read the
  source module by path. They assert declarations, not browser layout.
- Rendered-UI tests keep using the `dshgg-` aliases through `hasClass`, so a
  class rename in the module map is caught by the gate rather than by a
  selector silently disappearing.
