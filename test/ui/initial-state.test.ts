import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { createStatus } from '../support/fixtures.ts'
import type { MountedGit } from '../support/ui-panel.ts'
import {
  buttonByText,
  deferred,
  disposeUiLifetimes,
  elementText,
  hasClass,
  loadUiPanel,
  mountGit,
  opCount,
  toolbarButton,
} from '../support/ui-panel.ts'

afterEach(disposeUiLifetimes)
await loadUiPanel()

function initialState(mounted: MountedGit) {
  const [state] = mounted.harness.findAll((element) => hasClass(element, 'dshgg-state'))
  assert.ok(state, 'the panel renders its initial state')
  return state
}

test('the first status read shows loading with no action until it settles', async () => {
  const first = deferred()
  const mounted = await mountGit({ statusGates: [first.promise] })
  const state = initialState(mounted)
  assert.match(elementText(state), /loading/)
  assert.doesNotMatch(elementText(state), /retry|refresh/)
  first.release()
  await mounted.harness.flush()
  assert.ok(mounted.harness.findAll((element) => hasClass(element, 'dshgg-split')).length)
})

for (const [failCode, title, description] of [
  ['git-unavailable', 'gitUnavailable.title', 'gitUnavailable.desc'],
  ['git-command-failed', 'error.title', 'git said no'],
] as const) {
  test(`a first status failure (${failCode}) offers a status-only retry`, async () => {
    const mounted = await mountGit({ failStatusPages: [0], failCode })
    const state = initialState(mounted)
    const text = elementText(state)
    assert.ok(text.includes(title))
    assert.ok(text.includes(description))
    assert.equal(mounted.components.notifications.length, 0, 'the failure is shown inline')
    const before = opCount(mounted, 'status')
    const beforeHistory = opCount(mounted, 'history')
    mounted.harness.click(buttonByText(mounted.harness, 'retry'))
    await mounted.harness.flush()
    assert.equal(opCount(mounted, 'status'), before + 1)
    assert.equal(opCount(mounted, 'history'), beforeHistory)
    assert.ok(mounted.harness.findAll((element) => hasClass(element, 'dshgg-split')).length)
  })
}

test('a session outside a repository offers the full refresh path', async () => {
  const mounted = await mountGit({
    status: createStatus({ repo: null, cwd: '/tmp/plain', files: [] }),
  })
  const state = initialState(mounted)
  assert.match(elementText(state), /noRepo\.title/)
  const before = opCount(mounted, 'status')
  const beforeHistory = opCount(mounted, 'history')
  mounted.harness.click(buttonByText(mounted.harness, 'refresh'))
  await mounted.harness.flush()
  assert.equal(opCount(mounted, 'status'), before + 1)
  assert.equal(opCount(mounted, 'history'), beforeHistory + 1)
})

test('a later status failure keeps the last successful split', async () => {
  const mounted = await mountGit({ failStatusPages: [1] })
  mounted.harness.click(toolbarButton(mounted, 'refresh'))
  await mounted.harness.flush()
  assert.ok(mounted.harness.findAll((element) => hasClass(element, 'dshgg-split')).length)
  assert.equal(mounted.harness.findAll((element) => hasClass(element, 'dshgg-state')).length, 0)
  assert.equal(mounted.components.notifications.at(-1)?.text, 'git said no')
})
