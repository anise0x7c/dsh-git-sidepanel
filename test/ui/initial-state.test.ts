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
  const create = buttonByText(mounted.harness, 'scm.init')
  assert.equal(
    hasClass(create, 'dshgg-btnPrimary'),
    true,
    'creating a repository is the primary action',
  )
  assert.ok(buttonByText(mounted.harness, 'scm.clone'), 'cloning stays available')
  const before = opCount(mounted, 'status')
  const beforeHistory = opCount(mounted, 'history')
  mounted.harness.click(buttonByText(mounted.harness, 'refresh'))
  await mounted.harness.flush()
  assert.equal(opCount(mounted, 'status'), before + 1)
  assert.equal(opCount(mounted, 'history'), beforeHistory + 1)
})

test('the New Repository form keeps its defaults, disables an empty branch and cancels without Git', async () => {
  const mounted = await mountGit({
    status: createStatus({ repo: null, cwd: '/tmp/plain', files: [] }),
  })
  let focusRestores = 0
  const invoker = {
    focus: () => {
      focusRestores += 1
    },
    isConnected: true,
  }
  const documentStub = globalThis.document as unknown as { activeElement?: unknown }
  const previousFocus = documentStub.activeElement
  documentStub.activeElement = invoker
  try {
    const before = [...mounted.calls]
    mounted.harness.click(buttonByText(mounted.harness, 'scm.init'))
    await mounted.harness.flush()
    const { dialog } = floatingPanel(mounted.harness)
    assert.equal(dialog.props['aria-label'], 'scm.initTitle')
    const branch = dialogInput(mounted, 'scm.initBranch')
    assert.equal(branch?.props.value, 'main')
    assert.equal(branch?.props.autoFocus, true, 'the branch field owns initial focus')
    assert.equal(buttonByText(mounted.harness, 'action.cancel').props.autoFocus, false)
    assert.equal(selectByLabel(mounted, 'scm.initObjectFormat').props.value, 'sha1')
    assert.equal(dialogInput(mounted, 'scm.initGitignore')?.props.checked, false)
    assert.equal(dialogInput(mounted, 'scm.initReadme')?.props.checked, false)
    const license = selectByLabel(mounted, 'scm.initLicense')
    assert.equal(license.props.value, 'none')
    const licenseHint = license.props['aria-describedby']
    assert.ok(typeof licenseHint === 'string')
    assert.equal(
      mounted.harness.findAll((element) => element.props.id === licenseHint).length,
      1,
      'the SPDX hint describes the license field',
    )
    assert.match(elementText(dialog), /scm\.initLicenseHint/)
    const commit = dialogInput(mounted, 'scm.initCommit')
    assert.equal(commit?.props.checked, false)
    const describedBy = commit?.props['aria-describedby']
    assert.ok(typeof describedBy === 'string')
    assert.equal(
      mounted.harness.findAll((element) => element.props.id === describedBy).length,
      1,
      'the initial-commit hint describes the checkbox',
    )
    assert.match(elementText(dialog), /scm\.initCommitHint/)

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
    assert.equal(
      mounted.harness.findAll((element) => element.props.role === 'alertdialog').length,
      0,
    )
    assert.deepEqual(mounted.calls, before, 'opening and cancelling run no Git')
    assert.equal(focusRestores, 1, 'cancelling returns focus to the trigger')
    await mounted.harness.dispose()
  } finally {
    if (previousFocus === undefined) delete documentStub.activeElement
    else documentStub.activeElement = previousFocus
  }
})

test('Enter on an option checkbox submits the New Repository form', async () => {
  const mounted = await mountGit({
    status: createStatus({ repo: null, cwd: '/tmp/plain', files: [] }),
  })
  mounted.harness.click(buttonByText(mounted.harness, 'scm.init'))
  await mounted.harness.flush()
  mounted.harness.change(dialogInput(mounted, 'scm.initCommit'), true)
  await mounted.harness.flush()
  mounted.harness.keydown(dialogInput(mounted, 'scm.initCommit'), { key: 'Enter' })
  await mounted.harness.flush()
  const initCall = mounted.calls.find((call) => call.op === 'init')
  assert.ok(initCall, 'Enter submits from the checkbox')
  assert.equal(initCall.initialCommit, true)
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

test('the missing-repository state creates a repository with the chosen options', async () => {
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
  const mounted = await mountGit({
    statusPages: [createStatus({ repo: null, cwd: '/tmp/plain', files: [] }), created],
  })
  mounted.harness.click(buttonByText(mounted.harness, 'scm.init'))
  await mounted.harness.flush()
  floatingPanel(mounted.harness)
  const branch = dialogInput(mounted, 'scm.initBranch')
  assert.equal(branch?.props.value, 'main')
  mounted.harness.change(branch, 'trunk')
  mounted.harness.change(selectByLabel(mounted, 'scm.initObjectFormat'), 'sha256')
  mounted.harness.change(dialogInput(mounted, 'scm.initGitignore'), true)
  mounted.harness.change(dialogInput(mounted, 'scm.initReadme'), true)
  mounted.harness.change(selectByLabel(mounted, 'scm.initLicense'), 'MIT')
  mounted.harness.change(dialogInput(mounted, 'scm.initCommit'), true)
  await mounted.harness.flush()
  mounted.harness.click(buttonContaining(mounted.harness, 'scm.initAction'))
  await mounted.harness.flush()
  const initCall = mounted.calls.find((call) => call.op === 'init')
  assert.ok(initCall, 'submitting the form sends init')
  assert.equal(initCall.branch, 'trunk')
  assert.equal(initCall.gitignore, true)
  assert.equal(initCall.objectFormat, 'sha256')
  assert.equal(initCall.readme, true)
  assert.equal(initCall.license, 'MIT')
  assert.equal(initCall.initialCommit, true)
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
    status: createStatus({ repo: null, cwd: '/tmp/plain', files: [] }),
    failOp: 'init',
    failMessage: 'not a branch',
  })
  mounted.harness.click(buttonByText(mounted.harness, 'scm.init'))
  await mounted.harness.flush()
  mounted.harness.change(dialogInput(mounted, 'scm.initBranch'), 'bad name')
  mounted.harness.change(selectByLabel(mounted, 'scm.initObjectFormat'), 'sha256')
  mounted.harness.change(dialogInput(mounted, 'scm.initGitignore'), true)
  mounted.harness.change(selectByLabel(mounted, 'scm.initLicense'), 'Apache-2.0')
  await mounted.harness.flush()
  mounted.harness.click(buttonContaining(mounted.harness, 'scm.initAction'))
  await mounted.harness.flush()
  floatingPanel(mounted.harness)
  assert.equal(dialogInput(mounted, 'scm.initBranch')?.props.value, 'bad name')
  assert.equal(selectByLabel(mounted, 'scm.initObjectFormat').props.value, 'sha256')
  assert.equal(dialogInput(mounted, 'scm.initGitignore')?.props.checked, true)
  assert.equal(selectByLabel(mounted, 'scm.initLicense').props.value, 'Apache-2.0')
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
    status: createStatus({ repo: null, cwd: '/tmp/plain', files: [] }),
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
