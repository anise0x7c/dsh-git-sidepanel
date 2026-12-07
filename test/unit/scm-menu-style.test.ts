/** Structural Source Control menu regressions; these do not measure layout. */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const sheet = readFileSync(
  new URL('../../src/client/styles/scm-menu.css', import.meta.url),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '')

/**
 * Read the declarations of one leaf rule.
 * @param selector - the exact selector text of the rule.
 * @returns its declarations joined across repeats in source order.
 */
function declarations(selector: string): string {
  const found = [...sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter((match) => (match[1] ?? '').trim() === selector)
    .map((match) => match[2] ?? '')
  assert.ok(found.length > 0, `missing SCM menu rule for ${selector}`)
  return found.join('\n')
}

test('the Source Control menu scrolls within the viewport without a scrollbar', () => {
  const menu = declarations('.dshgg-menu.dshgg-panelMenu')
  assert.match(menu, /max-height:\s*calc\(100dvh - 128px\)/)
  assert.match(menu, /overflow-y:\s*auto/)
  assert.match(menu, /scrollbar-width:\s*none/)
  assert.doesNotMatch(menu, /max-height:\s*min\(/)

  const scrollbar = declarations('.dshgg-menu.dshgg-panelMenu::-webkit-scrollbar')
  assert.match(scrollbar, /display:\s*none/)
})

test('an expanded group dims its surface and a nested group darkens further', () => {
  const group = declarations('.dshgg-panelMenu .dshgg-menuGroup')
  assert.match(
    group,
    /background:\s*color-mix\(in srgb, var\(--dsw-static-neutral-1000\) 10%, transparent\)/,
  )
  assert.match(group, /border-radius:\s*var\(--dsw-radius-md\)/)

  const nested = declarations('.dshgg-panelMenu .dshgg-menuGroup .dshgg-menuGroup')
  assert.match(
    nested,
    /background:\s*color-mix\(in srgb, var\(--dsw-static-neutral-1000\) 18%, transparent\)/,
  )
  assert.match(nested, /padding-left:\s*12px/)
})
