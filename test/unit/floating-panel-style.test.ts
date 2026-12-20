/** Structural CSS regressions; these do not pretend to measure browser layout. */

import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const clientDirectory = new URL('../../src/client/', import.meta.url)
const assembly = readFileSync(new URL('styles/index.ts', clientDirectory), 'utf8')

/**
 * Every stylesheet is a CSS module assembled by `styles/index.ts`. These checks
 * are structural, so the files are read in path order; the runtime cascade
 * order lives in the assembly module.
 */
const sections = readdirSync(clientDirectory, { recursive: true })
  .filter((name): name is string => typeof name === 'string' && name.endsWith('.module.css'))
  .sort()
for (const name of sections) {
  assert.match(
    assembly,
    new RegExp(`${name.split('/').pop()?.replaceAll('.', '\\.') ?? name}`),
    `styles/index.ts must import ${name}`,
  )
}
const css = sections
  .map((name) => readFileSync(new URL(name, clientDirectory), 'utf8'))
  .join('\n')
  .replace(/\/\*[\s\S]*?\*\//g, '')

/**
 * Read one capture group of a match known to contain it.
 * @param match - regex match.
 * @param group - capture group index.
 * @returns the captured text.
 */
function capture(match: RegExpMatchArray, group: number): string {
  const captured = match[group]
  assert.ok(captured !== undefined, `the pattern must capture group ${group}`)
  return captured
}

/** Leaf rules suffice for declarations, including rules nested in @supports. */
function leafRules(source: string) {
  return [...source.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({
    selectors: capture(match, 1)
      .trim()
      .split(',')
      .map((selector) => selector.trim()),
    declarations: capture(match, 2),
  }))
}

const rules = leafRules(css)

/** Read a public selector's combined declarations in source order. */
function declarations(selector: string, source = css): string {
  const found = leafRules(source).filter((rule) => rule.selectors.includes(selector))
  assert.ok(found.length > 0, `missing CSS contract for ${selector}`)
  return found.map((rule) => rule.declarations).join('\n')
}

/** Extract a complete conditional block without assuming its nested rule count. */
function supportBlocks(): string[] {
  const blocks: string[] = []
  for (const match of css.matchAll(/@supports\b[^{}]*\{/g)) {
    const start = match.index
    let depth = 1
    let end = start + match[0].length
    for (; end < css.length && depth > 0; end += 1) {
      if (css[end] === '{') depth += 1
      if (css[end] === '}') depth -= 1
    }
    blocks.push(css.slice(start, end))
  }
  return blocks
}

test('floating CSS anchors an isolated nonmodal layer without changing split geometry', () => {
  const root = declarations(':global(.dshgg-root)')
  const layer = declarations(':global(.dshgg-root) .floating-panel-layer')
  const card = declarations(':global(.dshgg-root) .floating-panel')
  assert.match(root, /\bposition:\s*relative\s*;/)
  assert.match(root, /\bisolation:\s*isolate\s*;/)
  assert.match(layer, /\bposition:\s*absolute\s*;/)
  assert.match(layer, /\binset:\s*[^;]+;/, 'layer is bounded by the panel, not the viewport')
  assert.match(
    layer,
    /\bpointer-events:\s*none\s*;/,
    'the nonmodal layer does not block list controls',
  )
  assert.match(card, /\bpointer-events:\s*auto\s*;/, 'the card itself remains interactive')
  assert.match(card, /\bwidth:\s*100%\s*;/)
  assert.doesNotMatch(card, /\bmax-width\s*:/, 'wide panes must not retain a centered width cap')
  assert.match(card, /\bmax-height:\s*(?:100%|calc\([^;]+\))\s*;/)
  assert.match(card, /\bbox-sizing:\s*border-box\s*;/)
  assert.doesNotMatch(layer + card, /\bposition:\s*fixed\s*;/)
  for (const rule of rules) {
    for (const selector of rule.selectors.filter((value) => value.includes('.floating-'))) {
      assert.match(
        selector,
        /^:global\(\.dshgg-root\)\s/,
        `floating styles stay plugin-scoped: ${selector}`,
      )
    }
  }
})

test('floating CSS fills the pane with equal gutters while preserving content and button spacing', () => {
  const layer = declarations(':global(.dshgg-root) .floating-panel-layer')
  const body = declarations(':global(.dshgg-root) .floating-panel-body')
  const footer = declarations(':global(.dshgg-root) .floating-panel-footer')
  const actions = declarations('.footerButton')
  assert.match(layer, /\binset:\s*4px\s*;/, 'left, right and bottom gutters stay equal')
  assert.match(layer, /\bjustify-content:\s*flex-end\s*;/)
  assert.match(body, /\bpadding:\s*14px\s+12px\s*;/)
  assert.match(footer, /\bpadding:\s*10px\s+12px\s*;/)
  assert.match(actions, /\bpadding:\s*6px\s+12px\s*;/)
  assert.match(actions, /\bmin-height:\s*28px\s*;/)
})

test('floating CSS gives every prompt title the same weight and heading spacing', () => {
  const header = declarations('.floatingPanelHeader')
  const title = declarations('.confirmTitle')
  const description = declarations('.confirmDesc')
  assert.match(header, /\bdisplay:\s*flex\s*;/)
  assert.match(header, /\bflex-direction:\s*column\s*;/)
  assert.match(header, /\bgap:\s*4px\s*;/)
  assert.match(header, /\bmargin-bottom:\s*8px\s*;/)
  assert.match(title, /\bfont:\s*var\(--dsw-font-s-strong-14\)\s*;/)
  assert.match(title, /\bfont-weight:\s*600\s*;/)
  assert.doesNotMatch(description, /\bmargin-top\s*:/, 'the heading gap spaces the copy')
})

test('floating CSS has native frosted enhancement and a solid theme fallback', () => {
  const card = declarations(':global(.dshgg-root) .floating-panel')
  assert.match(card, /\bborder-radius:\s*var\(--dsw-[^;]+;/)
  assert.match(card, /\bbox-shadow:\s*var\(--dsw-[^;]*elevation-prominent[^;]*\)\s*;/)
  const fallback = declarations(
    ':global(.dshgg-root) .floating-panel',
    supportBlocks().reduce((source, block) => source.replace(block, ''), css),
  )
  assert.match(
    fallback,
    /\bbackground(?:-color)?:\s*var\(--dsw-alias-bg-layer-1\)\s*;/,
    'the unfiltered card uses the native solid layer, not the translucent menu fill',
  )
  assert.doesNotMatch(
    fallback,
    /\bbackground(?:-color)?:[^;]*(?:transparent|color-mix)/,
    'solid readability does not depend on backdrop filtering support',
  )
  const filtered = supportBlocks().filter((block) => block.includes('.floating-panel'))
  assert.ok(
    filtered.some((block) => /@supports[^{}]*backdrop-filter/.test(block)),
    'frosting is a progressive enhancement behind feature detection',
  )
  assert.ok(
    filtered.some((block) =>
      /backdrop-filter:\s*var\(--dsw-[^;]*backdrop-filter[^;]*\)/.test(block),
    ),
  )
  assert.ok(
    filtered.some((block) =>
      /background(?:-color)?:[^;]*(?:color-mix\(|var\(--dsw-[^;]*menu)/.test(block),
    ),
  )
  const floating = rules
    .filter((rule) => rule.selectors.some((selector) => selector.includes('.floating-')))
    .map((rule) => rule.declarations)
    .join('\n')
  assert.doesNotMatch(
    floating,
    /#[\da-f]{3,8}\b|\brgba?\(|\bhsla?\(/i,
    'surface colors and effects derive from host theme tokens, not fixed colors',
  )
})

test('floating CSS scrolls short-panel content while keeping a wrapping footer reachable', () => {
  const card = declarations(':global(.dshgg-root) .floating-panel')
  const body = declarations(':global(.dshgg-root) .floating-panel-body')
  const footer = declarations(':global(.dshgg-root) .floating-panel-footer')
  assert.match(card, /\bdisplay:\s*flex\s*;/)
  assert.match(card, /\bflex-direction:\s*column\s*;/)
  assert.match(card, /\bmin-height:\s*0\s*;/)
  assert.match(card, /\boverflow-x:\s*hidden\s*;/)
  assert.match(
    card,
    /\boverflow-y:\s*auto\s*;/,
    'the whole card can scroll as an extreme fallback when wrapped actions exceed its height',
  )
  assert.doesNotMatch(
    card,
    /\boverflow:\s*(?:hidden|clip)\s*;/,
    'a nonshrinking oversized footer must never be permanently clipped',
  )
  assert.match(body, /\bmin-height:\s*0\s*;/)
  assert.match(body, /\boverflow-y:\s*auto\s*;/)
  assert.match(body, /\boverflow-x:\s*hidden\s*;/)
  assert.match(body, /\boverflow-wrap:\s*anywhere\s*;/, 'long unbroken filenames and refs can wrap')
  assert.match(footer, /\bflex(?:-shrink)?:\s*(?:none|0(?:\s+0\s+auto)?)\s*;/)
  assert.match(footer, /\bflex-wrap:\s*wrap\s*;/)
  assert.match(footer, /\bmin-width:\s*0\s*;/)
  const actions = declarations('.footerButton')
  assert.match(
    actions,
    /\bwhite-space:\s*normal\s*;/,
    'localized labels are not clipped to one line',
  )
  assert.match(actions, /\boverflow-wrap:\s*anywhere\s*;/)
  assert.match(actions, /\bheight:\s*auto\s*;/)
  assert.match(actions, /\bmax-width:\s*100%\s*;/)
  const fields = declarations('.dialogInput')
  assert.match(fields, /\bmin-width:\s*0\s*;/)
  assert.match(fields, /\bwidth:\s*100%\s*;/)
  assert.match(fields, /\bbox-sizing:\s*border-box\s*;/)
})
