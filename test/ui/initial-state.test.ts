import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { createStatus, REPO } from '../support/fixtures.ts'
import type { MountedGit } from '../support/ui-panel.ts'
import {
  buttonByText,
  buttonContaining,
  deferred,
  dialogInput,
  disposeUiLifetimes,
  elementText,
  finishMotion,
  floatingPanel,
  focusedElement,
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

function selectByLabel(mounted: MountedGit, label: string) {
  const [select] = mounted.harness.findAll(
    (element) => element.type === 'select' && element.props['aria-label'] === label,
  )
  assert.ok(select, `no select labelled "${label}"`)
  return select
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
  ['git-timeout', 'error.title', 'gitTimeout.desc'],
  ['git-output-limit', 'error.title', 'gitOutputLimit.desc'],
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
    repositories: { sessionDirectory: '/tmp/plain', repositories: [], truncated: false },
  })
  const state = initialState(mounted)
  assert.match(elementText(state), /noRepo\.title/)
  const create = buttonByText(mounted.harness, 'scm.init')
  assert.equal(
    hasClass(create, 'dshgg-btnPrimary'),
    true,
    'creating a repository is the primary action',
  )
  assert.ok(buttonByText(mounted.harness, 'scm.clone'), 'cloning stays available')
  const before = opCount(mounted, 'repositories')
  const beforeStatus = opCount(mounted, 'status')
  const beforeHistory = opCount(mounted, 'history')
  mounted.harness.click(buttonByText(mounted.harness, 'refresh'))
  await mounted.harness.flush()
  assert.equal(opCount(mounted, 'repositories'), before + 1)
  assert.equal(opCount(mounted, 'status'), beforeStatus)
  assert.equal(opCount(mounted, 'history'), beforeHistory)
})

test('the New Repository form keeps its defaults, disables an empty branch and cancels without Git', async () => {
  const mounted = await mountGit({
    repositories: { sessionDirectory: '/tmp/plain', repositories: [], truncated: false },
  })
  const before = [...mounted.calls]
  const trigger = buttonByText(mounted.harness, 'scm.init')
  mounted.harness.focus(trigger)
  assert.equal(focusedElement(), trigger)
  mounted.harness.click(trigger)
  await mounted.harness.flush()
  const { dialog } = floatingPanel(mounted.harness)
  assert.equal(dialog.props['aria-label'], 'scm.initTitle')
  const branch = dialogInput(mounted, 'scm.initBranch')
  assert.equal(branch?.props.value, 'main')
  assert.equal(focusedElement(), branch, 'the branch field owns initial focus')
  const cancelButton = buttonByText(mounted.harness, 'action.cancel')
  assert.notEqual(focusedElement(), cancelButton)
  assert.equal(selectByLabel(mounted, 'scm.initObjectFormat').props.value, 'sha1')
  const initFields = mounted.harness
    .findAll(
      (element) =>
        (element.type === 'input' || element.type === 'select') &&
        typeof element.props['aria-label'] === 'string' &&
        element.props['aria-label'].startsWith('scm.init'),
    )
    .map((element) => element.props['aria-label'])
    .sort()
  assert.deepEqual(
    initFields,
    ['scm.initBranch', 'scm.initObjectFormat'],
    'the confirmation form exposes only the branch and object hash fields',
  )

  mounted.harness.change(branch, '   ')
  await mounted.harness.flush()
  assert.equal(buttonContaining(mounted.harness, 'scm.initAction').props.disabled, true)

  let prevented = false
  mounted.harness.keydown(dialog, {
    key: 'Escape',
    preventDefault: () => {
      prevented = true
    },
  })
  await mounted.harness.flush()
  assert.ok(prevented, 'Escape is handled by the form')
  await finishMotion(mounted.harness)
  assert.equal(mounted.harness.findAll((element) => element.props.role === 'alertdialog').length, 0)
  assert.deepEqual(mounted.calls, before, 'opening and cancelling run no Git')
  assert.equal(focusedElement(), trigger, 'cancelling returns focus to the trigger')
  await mounted.harness.dispose()
})

test('Enter in the branch field submits only the branch and object hash', async () => {
  const mounted = await mountGit({
    repositories: { sessionDirectory: '/tmp/plain', repositories: [], truncated: false },
  })
  mounted.harness.click(buttonByText(mounted.harness, 'scm.init'))
  await mounted.harness.flush()
  mounted.harness.change(dialogInput(mounted, 'scm.initBranch'), 'trunk')
  await mounted.harness.flush()
  mounted.harness.keydown(dialogInput(mounted, 'scm.initBranch'), { key: 'Enter' })
  await mounted.harness.flush()
  const initCall = mounted.calls.find((call) => call.op === 'init')
  assert.ok(initCall, 'Enter submits from the branch field')
  assert.equal(initCall.branch, 'trunk')
  assert.equal(initCall.objectFormat, 'sha1')
  assert.deepEqual(Object.keys(initCall).sort(), ['branch', 'objectFormat', 'op', 'sessionId'])
  assert.equal(opCount(mounted, 'init'), 1)
  await finishMotion(mounted.harness)
  await mounted.harness.dispose()
})

test('a later status failure keeps the last successful split', async () => {
  const mounted = await mountGit({ failStatusPages: [1] })
  mounted.harness.click(toolbarButton(mounted, 'refresh'))
  await mounted.harness.flush()
  assert.ok(mounted.harness.findAll((element) => hasClass(element, 'dshgg-split')).length)
  assert.equal(mounted.harness.findAll((element) => hasClass(element, 'dshgg-state')).length, 0)
  assert.equal(mounted.components.notifications.at(-1)?.text, 'git said no')
})

test('the missing-repository state creates a repository with the chosen branch and hash', async () => {
  const created = createStatus({
    repo: {
      ...REPO,
      root: '/tmp/plain',
      cwd: '/tmp/plain',
      branch: 'trunk',
      unborn: true,
      upstream: null,
      ahead: 0,
      behind: 0,
      headOid: null,
    },
    files: [],
  })
  const empty = { sessionDirectory: '/tmp/plain', repositories: [], truncated: false }
  const mounted = await mountGit({
    repositories: empty,
    repositoryPages: [
      empty,
      {
        sessionDirectory: '/tmp/plain',
        repositories: [
          {
            repoId: 'repo-new',
            name: 'plain',
            root: '/tmp/plain',
            relativePath: '',
            containsSession: true,
            kind: 'repository',
          },
        ],
        truncated: false,
      },
    ],
    statusPages: [created],
  })
  mounted.harness.click(buttonByText(mounted.harness, 'scm.init'))
  await mounted.harness.flush()
  floatingPanel(mounted.harness)
  const branch = dialogInput(mounted, 'scm.initBranch')
  assert.equal(branch?.props.value, 'main')
  mounted.harness.change(branch, 'trunk')
  mounted.harness.change(selectByLabel(mounted, 'scm.initObjectFormat'), 'sha256')
  await mounted.harness.flush()
  mounted.harness.click(buttonContaining(mounted.harness, 'scm.initAction'))
  await mounted.harness.flush()
  const initCall = mounted.calls.find((call) => call.op === 'init')
  assert.ok(initCall, 'submitting the form sends init')
  assert.equal(initCall.branch, 'trunk')
  assert.equal(initCall.objectFormat, 'sha256')
  assert.deepEqual(Object.keys(initCall).sort(), ['branch', 'objectFormat', 'op', 'sessionId'])
  assert.ok(
    mounted.harness.findAll((element) => hasClass(element, 'dshgg-split')).length,
    'the panel switches to the new repository',
  )
  assert.ok(
    mounted.components.notifications.some(
      (notification) => notification.success && notification.text === 'scm.initDone',
    ),
  )
  await finishMotion(mounted.harness)
  assert.equal(mounted.harness.findAll((element) => element.props.role === 'alertdialog').length, 0)
  await mounted.harness.dispose()
})

test('a failed repository creation keeps the form open with its values', async () => {
  const mounted = await mountGit({
    repositories: { sessionDirectory: '/tmp/plain', repositories: [], truncated: false },
    failOp: 'init',
    failMessage: 'not a branch',
  })
  mounted.harness.click(buttonByText(mounted.harness, 'scm.init'))
  await mounted.harness.flush()
  mounted.harness.change(dialogInput(mounted, 'scm.initBranch'), 'bad name')
  mounted.harness.change(selectByLabel(mounted, 'scm.initObjectFormat'), 'sha256')
  await mounted.harness.flush()
  mounted.harness.click(buttonContaining(mounted.harness, 'scm.initAction'))
  await mounted.harness.flush()
  floatingPanel(mounted.harness)
  assert.equal(dialogInput(mounted, 'scm.initBranch')?.props.value, 'bad name')
  assert.equal(selectByLabel(mounted, 'scm.initObjectFormat').props.value, 'sha256')
  assert.equal(opCount(mounted, 'init'), 1)
  assert.ok(
    mounted.components.notifications.some(
      (notification) => !notification.success && notification.text === 'not a branch',
    ),
    'the failure is reported as a non-success notification',
  )
  await finishMotion(mounted.harness)
  await mounted.harness.dispose()
})

test('a pending repository creation rejects Escape and duplicate submission', async () => {
  const gate = deferred()
  const mounted = await mountGit({
    repositories: { sessionDirectory: '/tmp/plain', repositories: [], truncated: false },
    pending: { op: 'init', until: gate.promise },
  })
  mounted.harness.click(buttonByText(mounted.harness, 'scm.init'))
  await mounted.harness.flush()
  mounted.harness.click(buttonContaining(mounted.harness, 'scm.initAction'))
  await mounted.harness.flush()
  assert.equal(opCount(mounted, 'init'), 1)
  const { dialog } = floatingPanel(mounted.harness)
  assert.equal(dialog.props['aria-busy'], true)

  mounted.harness.keydown(dialog, {
    key: 'Escape',
    preventDefault() {},
    stopPropagation() {},
  })
  mounted.harness.click(buttonContaining(mounted.harness, 'scm.initAction'))
  await mounted.harness.flush()
  assert.equal(opCount(mounted, 'init'), 1, 'one pending creation stays the only request')
  floatingPanel(mounted.harness)

  gate.release()
  await mounted.harness.flush()
  await finishMotion(mounted.harness)
  await mounted.harness.dispose()
})

test('unmounting aborts the pending initial reads without reporting failure', async () => {
  const statusGate = deferred()
  const historyGate = deferred()
  const mounted = await mountGit({
    statusGates: [statusGate.promise],
    historyGates: [historyGate.promise],
  })
  const statusIndex = mounted.calls.findIndex((call) => call.op === 'status')
  const historyIndex = mounted.calls.findIndex((call) => call.op === 'history')
  assert.ok(statusIndex >= 0 && historyIndex >= 0)
  assert.equal(mounted.signals[statusIndex]?.aborted, false)
  assert.equal(mounted.signals[historyIndex]?.aborted, false)
  await mounted.harness.dispose()
  assert.equal(mounted.signals[statusIndex]?.aborted, true)
  assert.equal(mounted.signals[historyIndex]?.aborted, true)
  statusGate.release()
  historyGate.release()
  await mounted.harness.flush()
  assert.equal(mounted.components.notifications.length, 0)
})

test('a manual refresh aborts the previous repository discovery request', async () => {
  const first = deferred()
  const second = deferred()
  const mounted = await mountGit({ repositoryGates: [first.promise, second.promise] })
  const firstIndex = mounted.calls.findIndex((call) => call.op === 'repositories')
  assert.ok(firstIndex >= 0)
  assert.equal(mounted.signals[firstIndex]?.aborted, false)

  mounted.harness.click(toolbarButton(mounted, 'refresh'))
  await mounted.harness.flush()
  assert.equal(mounted.signals[firstIndex]?.aborted, true)
  assert.equal(opCount(mounted, 'repositories'), 2)

  first.release()
  second.release()
  await mounted.harness.flush()
  assert.ok(mounted.harness.findAll((element) => hasClass(element, 'dshgg-split')).length)
  assert.equal(
    mounted.components.notifications.filter((notification) => !notification.success).length,
    0,
  )
  await mounted.harness.dispose()
})

test('unmounting aborts a pending repository discovery request', async () => {
  const gate = deferred()
  const mounted = await mountGit({ repositoryGates: [gate.promise] })
  const index = mounted.calls.findIndex((call) => call.op === 'repositories')
  assert.ok(index >= 0)
  assert.equal(mounted.signals[index]?.aborted, false)
  await mounted.harness.dispose()
  assert.equal(mounted.signals[index]?.aborted, true)
  gate.release()
  await mounted.harness.flush()
  assert.equal(mounted.components.notifications.length, 0)
})
