import assert from 'node:assert/strict'
import test from 'node:test'
import type { PanelMenuKind, PanelSurfaces } from '../../src/client/panel/surfaces.ts'
import { transitionSurfaces } from '../../src/client/panel/surfaces.ts'

type Prompt = { readonly kind: 'confirm' | 'reference' | 'remote'; readonly value: string }
const initial: PanelSurfaces<Prompt, string, 'git' | 'commit' | 'plugin'> = {
  menu: null,
  prompt: null,
  card: null,
  channel: 'git',
  remoteIntent: null,
}

test('only one panel menu can open and its own trigger toggles it closed', () => {
  const menus: PanelMenuKind[] = ['branch', 'commit', 'remote', 'toolbar', 'workspace']
  for (const before of menus) {
    for (const menu of menus) {
      const state = { ...initial, menu: before }
      const next = transitionSurfaces(state, { type: 'toggle-menu', menu })
      assert.equal(next.menu, before === menu ? null : menu)
      if (before !== menu) {
        assert.equal(transitionSurfaces(next, { type: 'close-menu', menu: before }), next)
      }
    }
  }
})

test('showing output retires menus, prompts and pending intent without forgetting its tab', () => {
  const state: typeof initial = {
    ...initial,
    menu: 'toolbar',
    prompt: { kind: 'reference', value: 'draft' },
    card: { kind: 'details', commit: 'abc' },
    channel: 'plugin',
    remoteIntent: Symbol(),
  }
  const next = transitionSurfaces(state, { type: 'show-output' })
  assert.deepEqual(next, { ...initial, card: { kind: 'output' }, channel: 'plugin' })
  const switched = transitionSurfaces(next, { type: 'select-output-channel', channel: 'commit' })
  assert.equal(switched.card, next.card)
  const details = transitionSurfaces(switched, { type: 'show-details', commit: 'def' })
  assert.deepEqual(details.card, { kind: 'details', commit: 'def' })
  assert.equal(transitionSurfaces(details, { type: 'close-card', kind: 'output' }), details)
})

test('opening another prompt or remote intent cannot revive the superseded one', () => {
  const old = Symbol()
  const fresh = Symbol()
  const pending = transitionSurfaces(initial, { type: 'start-remote', intent: old })
  const replaced = transitionSurfaces(pending, { type: 'start-remote', intent: fresh })
  assert.equal(transitionSurfaces(replaced, { type: 'finish-remote', intent: old }), replaced)
  const confirmation = transitionSurfaces(replaced, {
    type: 'open-prompt',
    prompt: { kind: 'confirm', value: 'discard' },
  })
  assert.equal(confirmation.remoteIntent, null)
  assert.equal(
    transitionSurfaces(confirmation, { type: 'close-prompt', kind: 'remote' }),
    confirmation,
  )
  assert.equal(
    transitionSurfaces(confirmation, { type: 'close-prompt', kind: 'confirm' }).prompt,
    null,
  )
})
