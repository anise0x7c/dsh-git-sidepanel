import assert from 'node:assert/strict'
import test from 'node:test'
import type { PanelMenuKind, PanelSurfaces } from '../../src/client/panel/surfaces.ts'
import { transitionSurfaces } from '../../src/client/panel/surfaces.ts'

type Prompt = {
  readonly kind: 'confirm' | 'reference' | 'remote' | 'picker'
  readonly value: string
}
const initial: PanelSurfaces<Prompt, string, 'git' | 'commit' | 'plugin'> = {
  menu: null,
  prompt: null,
  card: null,
  channel: 'git',
  remoteIntent: null,
}

test('only one panel menu can open and its own trigger toggles it closed', () => {
  const menus: PanelMenuKind[] = ['commit', 'remote', 'toolbar', 'workspace']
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

test('opening a prompt closes a menu and opening a menu closes the picker prompt', () => {
  const menuOpen = { ...initial, menu: 'toolbar' as const }
  const promptOpen = transitionSurfaces(menuOpen, {
    type: 'open-prompt',
    prompt: { kind: 'picker', value: '' },
  })
  assert.equal(promptOpen.menu, null, 'the open menu retires under the picker prompt')
  assert.equal(promptOpen.prompt?.kind, 'picker')
  const menuAgain = transitionSurfaces(promptOpen, { type: 'toggle-menu', menu: 'toolbar' })
  assert.equal(menuAgain.prompt, null, 'opening a menu retires the picker prompt')
  assert.equal(menuAgain.menu, 'toolbar')
  const otherPrompt = {
    ...initial,
    prompt: { kind: 'remote' as const, value: 'publish' },
  }
  assert.equal(
    transitionSurfaces(otherPrompt, { type: 'toggle-menu', menu: 'toolbar' }).prompt,
    otherPrompt.prompt,
    'other operation prompts keep their existing menu behavior',
  )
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

test('a repository reset keeps the picker open and closes every other surface', () => {
  const picker: Prompt = { kind: 'picker', value: '' }
  const open = transitionSurfaces(
    { ...initial, menu: 'toolbar', prompt: picker, remoteIntent: Symbol() },
    { type: 'reset' },
  )
  assert.equal(open.prompt, picker, 'the picker follows the applied repository')
  assert.equal(open.menu, null)
  assert.equal(open.remoteIntent, null)
  const confirm = transitionSurfaces(
    { ...initial, prompt: { kind: 'confirm', value: 'discard' } },
    { type: 'reset' },
  )
  assert.equal(confirm.prompt, null, 'other prompts still close on a repository switch')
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
