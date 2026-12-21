/** Standard CSS Modules pipeline regressions through real esbuild compilation. */

import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { build } from 'esbuild'
import { CLASS_PATTERN, lightningCssModulesPlugin } from '../scripts/css-modules-plugin.ts'

interface CompiledModule {
  readonly css: string
  readonly styles: Readonly<Record<string, string>>
}

/** Compile one or more CSS modules and their importer through the real plugin. */
async function compile(
  files: Record<string, string>,
  entry = './entry.ts',
): Promise<CompiledModule> {
  const dir = await mkdtemp(path.join(tmpdir(), 'dsh-git-sidepanel-css-'))
  try {
    for (const [name, contents] of Object.entries(files)) {
      const target = path.join(dir, name)
      await mkdir(path.dirname(target), { recursive: true })
      await writeFile(target, contents, 'utf8')
    }
    const result = await build({
      absWorkingDir: dir,
      entryPoints: [path.join(dir, entry)],
      bundle: true,
      write: false,
      format: 'cjs',
      platform: 'node',
      outfile: path.join(dir, 'out.cjs'),
      logLevel: 'silent',
      plugins: [lightningCssModulesPlugin({ root: dir })],
    })
    const output = result.outputFiles?.[0]
    assert.ok(output, 'esbuild produced no output')
    assert.equal(output.path.endsWith('.css'), false, 'CSS must be inlined into the JS module')
    const module = { exports: {} as Record<string, unknown> }
    new Function('module', 'exports', 'require', output.text)(module, module.exports, () => {
      throw new Error('the compiled CSS module must not require a runtime stylesheet')
    })
    return module.exports as unknown as CompiledModule
  } finally {
    assert.equal(path.dirname(dir), tmpdir())
    assert.ok(path.basename(dir).startsWith('dsh-git-sidepanel-css-'))
    await rm(dir, { recursive: true, force: true })
  }
}

const ENTRY = `
  import styles from './a.module.css'
  import { css } from './a.module.css'
  export { styles, css }
`

test('esbuild plus Lightning CSS emits a scoped class map and matching CSS', async () => {
  const compiled = await compile({
    'a.module.css': `
      .panel { color: var(--dsw-alias-label-primary); }
      .panelHeader:hover .title { color: var(--dsw-alias-label-primary); }
      :global(.dshgg-root) .panel { background: transparent; }
      @keyframes dshgg-spin { to { transform: rotate(360deg); } }
      .spinner { animation: dshgg-spin 1s linear infinite; }
    `,
    'entry.ts': ENTRY,
  })
  assert.match(compiled.styles.panel ?? '', /^dshgg-panel_[A-Za-z0-9_-]+$/)
  assert.match(compiled.styles.panelHeader ?? '', /^dshgg-panelHeader_[A-Za-z0-9_-]+$/)
  assert.match(compiled.styles.title ?? '', /^dshgg-title_[A-Za-z0-9_-]+$/)
  // Values are one scoped class, not a scoped class plus a readable alias.
  assert.equal(compiled.styles.panel?.includes(' '), false)
  assert.ok(compiled.css.includes(`.${compiled.styles.panel} `))
  assert.ok(
    compiled.css.includes(`.${compiled.styles.panelHeader}:hover .${compiled.styles.title}`),
  )
  assert.ok(compiled.css.includes('.dshgg-root'))
  assert.equal(compiled.css.includes(':global('), false)
  assert.ok(compiled.css.includes('@keyframes dshgg-spin'))
  assert.ok(compiled.css.includes('animation: 1s linear infinite dshgg-spin'))
  assert.equal(compiled.css.includes('.dshgg-panel '), false)
  assert.equal(CLASS_PATTERN, 'dshgg-[local]_[hash]')
})

test('scope hashes follow the module path, not content, and isolate equal local names', async () => {
  const first = await compile({
    'a.module.css': '.card { color: red; }',
    'entry.ts': ENTRY,
  })
  const changed = await compile({
    'a.module.css': '.card { color: blue; }',
    'entry.ts': ENTRY,
  })
  assert.equal(first.styles.card, changed.styles.card)
  assert.notEqual(first.css, changed.css)

  const sibling = await compile({
    'a.module.css': '.card { color: red; }',
    'b.module.css': '.card { color: green; }',
    'entry.ts': `
      import a from './a.module.css'
      import b from './b.module.css'
      import { css as aCss } from './a.module.css'
      import { css as bCss } from './b.module.css'
      export const styles = { a: a.card, b: b.card }
      export const css = aCss + '\\n' + bCss
    `,
  })
  assert.notEqual(sibling.styles.a, sibling.styles.b)
  assert.ok(
    sibling.css.includes(`.${sibling.styles.a} `) || sibling.css.includes(`.${sibling.styles.a} {`),
  )
  assert.ok(
    sibling.css.includes(`.${sibling.styles.b} `) || sibling.css.includes(`.${sibling.styles.b} {`),
  )
})

test('standard :global context and composes resolve into the exported class list', async () => {
  const compiled = await compile({
    'a.module.css': `
      :global(body[data-ds-dark-theme]) :global(.dshgg-root) {
        --dshgg-scm-ref: red;
      }
      :global(.dshgg-root) .panel { color: var(--dsw-alias-label-primary); }
      .base { display: flex; }
      .primary { composes: base; font-weight: 600; }
    `,
    'entry.ts': ENTRY,
  })
  assert.ok(compiled.css.includes('body[data-ds-dark-theme] .dshgg-root'))
  assert.ok(compiled.css.includes(`.dshgg-root .${compiled.styles.panel}`))
  assert.equal(compiled.css.includes(':global('), false)
  assert.equal(
    compiled.styles.primary,
    `${compiled.styles.primary?.split(' ')[0]} ${compiled.styles.base}`,
  )
})

test('invalid module CSS fails the build instead of emitting a broken sheet', async () => {
  await assert.rejects(
    compile({
      'a.module.css': '.panel { color: var(--dsw-alias-label-primary); } }',
      'entry.ts': ENTRY,
    }),
    /Unexpected end of input|Unexpected token|Expected/i,
  )
})
