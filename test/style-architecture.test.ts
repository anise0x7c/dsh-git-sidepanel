import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  type StyleArchitectureRule,
  type StyleReport,
  validateStyleArchitecture,
} from './support/style-architecture.ts'

const root = fileURLToPath(new URL('..', import.meta.url))

async function collectStyles(
  directory: string,
  prefix: string,
  files: Map<string, string>,
): Promise<void> {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const virtual = `${prefix}${entry.name}`
    if (entry.isDirectory()) {
      await collectStyles(path.join(directory, entry.name), `${virtual}/`, files)
    } else if (
      entry.name.endsWith('.ts') ||
      entry.name.endsWith('.tsx') ||
      entry.name.endsWith('.css')
    ) {
      files.set(virtual, await readFile(path.join(directory, entry.name), 'utf8'))
    }
  }
}

function check(files: Record<string, string>): StyleReport {
  return validateStyleArchitecture(new Map(Object.entries(files)))
}

function assertViolation(
  files: Record<string, string>,
  rule: StyleArchitectureRule,
  message: RegExp,
): void {
  const report = check(files)
  assert.ok(
    report.violations.some(
      (violation) => violation.rule === rule && message.test(violation.message),
    ),
    `expected ${rule} matching ${message}: ${JSON.stringify(report.violations, null, 2)}`,
  )
}

/** A minimal valid tree: two assembled modules, each read by a component. */
function validTree(): Record<string, string> {
  return {
    'src/client/styles/index.ts': `
      import { css as baseCss } from './base.module.css'
      import { css as cardCss } from '../panel/Card.module.css'
      export const CSS = [baseCss, cardCss].join('\\n')
    `,
    'src/client/styles/base.module.css': `.root { color: var(--dsw-alias-label-primary); }`,
    'src/client/panel/Card.module.css': `.card { color: var(--dsw-alias-label-primary); }`,
    'src/client/panel/Card.tsx': `
      import * as React from 'react'
      import base from '../styles/base.module.css'
      import styles from './Card.module.css'
      export function Card(): React.ReactElement {
        return React.createElement('div', { className: styles.card + ' ' + base.root })
      }
    `,
  }
}

test('the real src tree satisfies the style ownership rules', async () => {
  const files = new Map<string, string>()
  await collectStyles(path.join(root, 'src'), 'src/', files)
  const report = validateStyleArchitecture(files)
  assert.deepEqual(report.violations, [])
  assert.ok(report.modules.includes('src/client/styles/foundation.module.css'))
  assert.ok(report.modules.includes('src/client/panel/views/graph/graph.module.css'))
  assert.ok(report.modules.every((module) => module.endsWith('.module.css')))
})

test('a valid tree accepts one owner per class and assembled modules', () => {
  assert.deepEqual(check(validTree()).violations, [])
})

test('a plain stylesheet is rejected', () => {
  const tree = validTree()
  tree['src/client/panel/legacy.css'] = `.legacy { color: red; }`
  assertViolation(tree, 'unscoped-stylesheet', /legacy\.css is a plain stylesheet/)
})

test('a class owned by two stylesheets is rejected', () => {
  const tree = validTree()
  tree['src/client/panel/Other.module.css'] = `.card { color: red; }`
  tree['src/client/panel/Other.tsx'] = `
    import styles from './Other.module.css'
    export const other = styles.card
  `
  tree['src/client/styles/index.ts'] =
    `${tree['src/client/styles/index.ts']}\nimport { css as otherCss } from '../panel/Other.module.css'`
  tree['src/client/styles/index.ts'] = tree['src/client/styles/index.ts']?.replace(
    '[baseCss, cardCss]',
    '[baseCss, cardCss, otherCss]',
  )
  assertViolation(tree, 'duplicate-class', /class \.card is owned by/)
})

test('a component may not read a class the module does not export', () => {
  const tree = validTree()
  tree['src/client/panel/Card.tsx'] = `
    import styles from './Card.module.css'
    export const card = styles.missing
  `
  assertViolation(tree, 'unknown-class', /reads missing from .*Card\.module\.css/)
})

test('an owned class no component reads is rejected', () => {
  const tree = validTree()
  tree['src/client/panel/Card.module.css'] = `.card { color: var(--dsw-x); }
    .unused { color: var(--dsw-y); }`
  assertViolation(tree, 'unused-class', /owns \.unused, but no component reads it/)
})

test('a stylesheet must join the assembly', () => {
  const tree = validTree()
  tree['src/client/panel/Card.module.css'] = `.card { color: var(--dsw-x); }
    .extra { color: var(--dsw-y); }`
  tree['src/client/panel/Card.tsx'] = `
    import styles from './Card.module.css'
    export const card = styles.card + styles.extra
  `
  tree['src/client/panel/Extra.module.css'] = `.extra { color: var(--dsw-y); }`
  // Owned by Extra but never assembled or imported by a component.
  assertViolation(tree, 'unassembled', /Extra\.module\.css is not imported/)
})

test('an assembled stylesheet no component imports is rejected', () => {
  const tree = validTree()
  tree['src/client/panel/Card.module.css'] = `.card { color: var(--dsw-x); }
    .extra { color: var(--dsw-y); }`
  tree['src/client/panel/Extra.module.css'] = `.extra { color: var(--dsw-y); }`
  tree['src/client/styles/index.ts'] = `
    import { css as baseCss } from './base.module.css'
    import { css as cardCss } from '../panel/Card.module.css'
    import { css as extraCss } from '../panel/Extra.module.css'
    export const CSS = [baseCss, cardCss, extraCss].join('\\n')
  `
  tree['src/client/panel/Card.tsx'] = `
    import styles from './Card.module.css'
    export const card = styles.card
  `
  assertViolation(tree, 'orphan-stylesheet', /Extra\.module\.css is not imported by a component/)
})

test('raw class names in JSX are rejected unless they are the panel root', () => {
  const tree = validTree()
  tree['src/client/panel/Card.tsx'] = `
    import * as React from 'react'
    import styles from './Card.module.css'
    export function Card(): React.ReactElement {
      return React.createElement('div', { className: 'dshgg-card' }, styles.card)
    }
  `
  assertViolation(tree, 'raw-class', /raw class "dshgg-card"/)
})

test('global escapes are limited to the panel root', () => {
  const tree = validTree()
  tree['src/client/panel/Card.module.css'] = `
    :global(.dshgg-root) .card { color: var(--dsw-x); }
    :global(.other) { color: red; }
  `
  assertViolation(tree, 'global-escape', /no stylesheet exports that alias/)
})

test('a cross-module context may use the other module alias explicitly', () => {
  const tree = validTree()
  tree['src/client/panel/Card.module.css'] = `
    .card { color: var(--dsw-x); }
    :global(.dshgg-shell) .card { color: var(--dsw-y); }
  `
  tree['src/client/panel/Shell.module.css'] = `.shell { color: var(--dsw-z); }`
  tree['src/client/panel/Shell.tsx'] = `
    import styles from './Shell.module.css'
    export const shell = styles.shell
  `
  tree['src/client/styles/index.ts'] = `
    import { css as baseCss } from './base.module.css'
    import { css as cardCss } from '../panel/Card.module.css'
    import { css as shellCss } from '../panel/Shell.module.css'
    export const CSS = [baseCss, cardCss, shellCss].join('\\n')
  `
  assert.deepEqual(check(tree).violations, [])
})

test('a module may not use its own alias as a global context', () => {
  const tree = validTree()
  tree['src/client/panel/Card.module.css'] = `
    .card { color: var(--dsw-x); }
    :global(.dshgg-card) .card { color: var(--dsw-y); }
  `
  assertViolation(tree, 'global-escape', /already scopes/)
})

test('a foreign class used as local context is rejected', () => {
  const tree = validTree()
  tree['src/client/panel/Card.module.css'] = `
    .card { color: var(--dsw-x); }
    .shell .card { color: var(--dsw-y); }
  `
  tree['src/client/panel/Shell.module.css'] = `.shell { color: var(--dsw-z); }`
  tree['src/client/panel/Shell.tsx'] = `
    import styles from './Shell.module.css'
    export const shell = styles.shell
  `
  tree['src/client/styles/index.ts'] = `
    import { css as baseCss } from './base.module.css'
    import { css as cardCss } from '../panel/Card.module.css'
    import { css as shellCss } from '../panel/Shell.module.css'
    export const CSS = [baseCss, cardCss, shellCss].join('\\n')
  `
  assertViolation(tree, 'foreign-context', /uses \.shell as local context/)
})

test('important and raw colors are rejected', () => {
  const tree = validTree()
  tree['src/client/panel/Card.module.css'] = `
    .card { color: #ff0000 !important; }
  `
  assertViolation(tree, 'important', /uses !important/)
  assertViolation(tree, 'raw-color', /paints a raw color/)
})

test('the graph palette is the only raw-color exception', () => {
  const tree = validTree()
  tree['src/client/panel/views/graph/graph.module.css'] = `
    :global(.dshgg-root) { --dshgg-scm-lane1: #d6a700; }
  `
  tree['src/client/panel/views/graph/Graph.tsx'] = `
    import styles from './graph.module.css'
    export const graph = styles.graphRoot
  `
  tree['src/client/panel/views/graph/graph.module.css'] = `
    :global(.dshgg-root) { --dshgg-scm-lane1: #d6a700; }
    .graphRoot { color: var(--dshgg-scm-lane1); }
  `
  tree['src/client/styles/index.ts'] = `
    import { css as baseCss } from './base.module.css'
    import { css as cardCss } from '../panel/Card.module.css'
    import { css as graphCss } from '../panel/views/graph/graph.module.css'
    export const CSS = [baseCss, cardCss, graphCss].join('\\n')
  `
  const report = check(tree)
  assert.deepEqual(
    report.violations.filter((violation) => violation.rule === 'raw-color'),
    [],
  )
})

test('keyframes are unique and carry the plugin prefix', () => {
  const tree = validTree()
  tree['src/client/panel/Card.module.css'] = `
    .card { animation: spin 1s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }
  `
  assertViolation(tree, 'keyframe', /unscoped keyframe spin/)
})

test('an assembly import that names no stylesheet is rejected', () => {
  const tree = validTree()
  tree['src/client/styles/index.ts'] = `
    import { css as missingCss } from './missing.module.css'
    export const CSS = missingCss
  `
  assertViolation(tree, 'missing-import', /missing\.module\.css, which does not exist/)
})

test('an imported stylesheet must also join the CSS array', () => {
  const tree = validTree()
  tree['src/client/styles/index.ts'] = `
    import { css as baseCss } from './base.module.css'
    import { css as cardCss } from '../panel/Card.module.css'
    export const CSS = [baseCss].join('\\n')
  `
  assertViolation(
    tree,
    'unassembled',
    /Card\.module\.css is imported by .*index\.ts but missing from the CSS array/,
  )
})

test('two source classes may not share one camelCase map key', () => {
  const tree = validTree()
  tree['src/client/panel/Card.module.css'] = `
    .foo-bar { color: var(--dsw-x); }
    .fooBar { color: var(--dsw-y); }
  `
  tree['src/client/panel/Card.tsx'] = `
    import styles from './Card.module.css'
    export const card = styles.fooBar
  `
  assertViolation(tree, 'key-collision', /exports both \.foo-bar and \.fooBar/)
})

test('only the assembly may import a stylesheet text export', () => {
  const tree = validTree()
  tree['src/client/panel/Card.tsx'] = `
    import styles from './Card.module.css'
    import { css as cardCss } from './Card.module.css'
    export const card = styles.card + cardCss
  `
  assertViolation(tree, 'style-import', /only .*index\.ts may assemble stylesheets/)
})
