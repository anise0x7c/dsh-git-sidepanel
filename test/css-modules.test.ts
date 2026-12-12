/** CSS module transform regressions; these do not render a browser. */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  camelCaseClass,
  classAlias,
  scopedClass,
  scopeSuffix,
  transformCssModule,
} from '../scripts/css-modules.ts'

test('a module scopes its classes and keeps a readable alias', () => {
  const result = transformCssModule(
    `.panel {
      color: var(--dsw-alias-label-primary);
    }

    .panel-header:hover .title {
      color: red;
    }`,
    { file: 'src/client/styles/panel.module.css' },
  )
  const suffix = scopeSuffix('src/client/styles/panel.module.css')
  assert.equal(result.css.includes(`.dshgg-panel_${suffix}`), true)
  assert.equal(result.css.includes('.dshgg-panel-header_'), true)
  assert.equal(result.css.includes('.dshgg-title_'), true)
  assert.equal(result.classes.panel, `dshgg-panel_${suffix} dshgg-panel`)
  assert.equal(result.classes['panel-header'], `dshgg-panel-header_${suffix} dshgg-panel-header`)
  assert.equal(result.classes.panelHeader, result.classes['panel-header'])
})

test('the scope suffix follows the path, not the contents', () => {
  const first = transformCssModule('.a { color: red }', { file: 'a.module.css' })
  const second = transformCssModule('.a { color: blue }', { file: 'a.module.css' })
  const other = transformCssModule('.a { color: red }', { file: 'b.module.css' })
  assert.equal(first.classes.a, second.classes.a)
  assert.notEqual(first.classes.a, other.classes.a)
  assert.equal(scopedClass('a', 'a.module.css'), `dshgg-a_${scopeSuffix('a.module.css')}`)
  assert.equal(classAlias('a'), 'dshgg-a')
})

test('global selectors, strings, comments and urls stay untouched', () => {
  const result = transformCssModule(
    `/* .notAClass */
    :global(.dshgg-root) .panel {
      content: ".notAClass";
      background: url(./image.png);
    }
    :global(body[data-ds-dark-theme]) :global(.dshgg-root) {
      --dshgg-scm: red;
    }`,
    { file: 'x.module.css' },
  )
  assert.equal(result.css.includes('.dshgg-root'), true)
  assert.equal(result.css.includes(':global('), false)
  assert.equal(result.css.includes('".notAClass"'), true)
  assert.equal(result.css.includes('url(./image.png)'), true)
  assert.equal(result.css.includes('--dshgg-scm'), true)
  assert.equal(result.classes.notAClass, undefined)
  assert.ok(result.css.includes('.dshgg-panel_'))
})

test('at-rules and keyframes stay global while their selectors scope', () => {
  const result = transformCssModule(
    `@keyframes dshgg-spin { to { transform: rotate(360deg) } }
    @media (hover: hover) {
      .button:hover { background: var(--dsw-alias-interactive-bg-hover) }
    }
    @supports (backdrop-filter: blur(1px)) {
      :global(.dshgg-root) .card { backdrop-filter: blur(1px) }
    }`,
    { file: 'x.module.css' },
  )
  assert.equal(result.css.includes('@keyframes dshgg-spin'), true)
  assert.equal(result.css.includes('.dshgg-button_'), true)
  assert.equal(result.css.includes('.dshgg-card_'), true)
  assert.equal(result.css.includes('.dshgg-root'), true)
})

test('nested parentheses inside a global selector are preserved', () => {
  const result = transformCssModule(':global(.dshgg-root:not(.x)) .panel { color: red }', {
    file: 'x.module.css',
  })
  assert.equal(result.css.includes('.dshgg-root:not(.x)'), true)
  assert.equal(result.css.includes('.dshgg-panel_'), true)
})

test('camel case conversion is stable for already-camel names', () => {
  assert.equal(camelCaseClass('panel'), 'panel')
  assert.equal(camelCaseClass('panel-header'), 'panelHeader')
  assert.equal(camelCaseClass('floating-panel-footer'), 'floatingPanelFooter')
  assert.equal(camelCaseClass('srOnly'), 'srOnly')
})
