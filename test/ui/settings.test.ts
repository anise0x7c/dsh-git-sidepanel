/**
 * AI commit settings page: the form DSH shows on the bundle row's own page.
 *
 * Mounts the built bundle's settings entry over the shared real ReactDOM/DOM harness
 * and drives it through the same configuration form and guarded route the
 * running Host provides; see `support/ui-panel.ts` for the fixture.
 */

import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import type { AiCommitModelsResult, AiCommitSettings } from '../../src/shared/git.ts'
import { createConfigForm } from '../support/fake-ctx.ts'
import type { TestElement } from '../support/types.ts'
import {
  buttonContaining,
  collectElements,
  deferred,
  disposeUiLifetimes,
  elementText,
  hasClass,
  isElement,
  loadUiPanel,
  type MountedSettings,
  mountSettings,
  settleSettings,
} from '../support/ui-panel.ts'

afterEach(disposeUiLifetimes)

await loadUiPanel()

const MODELS: AiCommitModelsResult = {
  providers: [
    {
      id: 'test-provider',
      name: 'Test provider',
      models: [
        { id: 'fast', name: 'Fast' },
        { id: 'smart', name: 'Smart' },
      ],
    },
    { id: 'other-provider', name: 'Other provider', models: [{ id: 'only', name: 'Only' }] },
  ],
}

/** Complete settings with the defaults every other field keeps. */
function settings(overrides: Partial<AiCommitSettings> = {}): AiCommitSettings {
  return {
    language: 'auto',
    route: 'session',
    provider: '',
    model: '',
    scope: 'all',
    instructions: '',
    ...overrides,
  }
}

/** A ready form whose saved section holds the given settings. */
function savedForm(overrides: Partial<AiCommitSettings> = {}) {
  return createConfigForm({
    value: { aiCommit: settings(overrides) },
    base: { aiCommit: settings() },
    user: { aiCommit: overrides },
  })
}

/** A binder that keeps the key and appends the interpolated values. */
function verboseTranslate(key: string, params?: Record<string, number | string>): string {
  return params === undefined ? key : `${key}:${JSON.stringify(params)}`
}

/** The row of one field, found by the label it shows. */
function rowOf(mounted: MountedSettings, label: string): TestElement {
  const rows = mounted.harness.findAll((element) => hasClass(element, 'dshgg-aiRow'))
  const row = rows.find(
    (candidate) =>
      collectElements(
        candidate,
        (element) =>
          (element.type === 'label' || element.type === 'span') && elementText(element) === label,
      ).length > 0,
  )
  assert.ok(row, `no field row labelled "${label}"`)
  return row
}

/** The group of choices one field offers. */
function groupOf(mounted: MountedSettings, label: string): TestElement {
  const [group] = collectElements(
    rowOf(mounted, label),
    (element) => element.props.role === 'radiogroup',
  )
  assert.ok(group, `no choice group labelled "${label}"`)
  return group
}

/** The member one group has chosen. */
function chosen(mounted: MountedSettings, label: string): string | undefined {
  const [member] = collectElements(
    groupOf(mounted, label),
    (element) => element.type === 'input' && element.props.checked === true,
  )
  return typeof member?.props.value === 'string' ? member.props.value : undefined
}

/** Choose one member of a group, as a click on it would. */
function choose(mounted: MountedSettings, label: string, value: string): void {
  const [member] = collectElements(
    groupOf(mounted, label),
    (element) => element.type === 'input' && element.props.value === value,
  )
  assert.ok(member, `"${label}" offers no member "${value}"`)
  mounted.harness.change(member, value)
}

/** Every rendered select, in document order. */
function selects(mounted: MountedSettings): TestElement[] {
  return mounted.harness.findAll((element) => element.type === 'select')
}

/** Every rendered typed-id input, in document order. */
function typedInputs(mounted: MountedSettings): TestElement[] {
  return mounted.harness.findAll(
    (element) => element.type === 'input' && element.props.type === undefined,
  )
}

/** The instructions field. */
function instructions(mounted: MountedSettings): TestElement {
  const [field] = mounted.harness.findAll(
    (element) => element.type === 'textarea' && element.props.readOnly !== true,
  )
  assert.ok(field, 'the instructions field is not rendered')
  return field
}

/** The prompt preview block the page shows. */
function previewValues(mounted: MountedSettings): string[] {
  return mounted.harness
    .findAll((element) => element.type === 'textarea' && element.props.readOnly === true)
    .map((element) => String(element.props.value ?? ''))
}

/** One rendered control by its text. */
function control(mounted: MountedSettings, label: string): TestElement {
  return buttonContaining(mounted.harness, label)
}

/** Whether one rendered control reports itself unavailable. */
function blocked(element: TestElement): boolean {
  return element.props['aria-disabled'] === 'true'
}

/** Whether one field marks itself as edited. */
function edited(mounted: MountedSettings, label: string): boolean {
  return (
    collectElements(rowOf(mounted, label), (element) => hasClass(element, 'dshgg-aiChanged'))
      .length > 0
  )
}

/** The control that puts one field's default back, if the field offers one. */
function restore(mounted: MountedSettings, label: string): TestElement | undefined {
  return collectElements(
    rowOf(mounted, label),
    (element) => element.type === 'button' && elementText(element) === 'settings.fieldReset',
  )[0]
}

/** The form itself, which carries the page's keyboard shortcuts. */
function form(mounted: MountedSettings): TestElement {
  const [section] = mounted.harness.findAll((element) => element.type === 'section')
  assert.ok(section, 'the form is not rendered')
  return section
}

test('the page shows the saved settings and asks the Host for the prompt and the routes', async () => {
  const mounted = await mountSettings({ form: savedForm({ language: 'zh' }) })
  const { harness, calls } = mounted
  await settleSettings(mounted)

  assert.match(harness.text(), /settings\.title/)
  assert.equal(chosen(mounted, 'settings.language'), 'zh')
  assert.equal(chosen(mounted, 'settings.route'), 'session')
  assert.equal(chosen(mounted, 'settings.scope'), 'all')
  const preview = calls.filter((call) => call.op === 'ai-commit-prompt')
  assert.equal(preview.length, 1)
  assert.deepEqual(preview[0]?.settings, settings({ language: 'zh' }))
  assert.equal(calls.filter((call) => call.op === 'ai-commit-models').length, 1)
  assert.match(previewValues(mounted)[0] ?? '', /system:zh\/all\//)
  // Nothing changed, so saving and discarding are unavailable — while staying
  // focusable, because a disabled button would drop the focus. A saved
  // language is stored, so the restore control is the one action left.
  for (const label of ['settings.save', 'settings.discard']) {
    const action = control(mounted, label)
    assert.equal(blocked(action), true, label)
    assert.equal(action.props.disabled, false, label)
  }
  assert.equal(blocked(control(mounted, 'settings.reset')), false)
  assert.equal(mounted.form.writes.length, 0)
})

test('nothing stored and nothing edited leaves every action unavailable', async () => {
  const mounted = await mountSettings({ form: savedForm() })
  await settleSettings(mounted)

  for (const label of ['settings.save', 'settings.discard', 'settings.reset']) {
    const action = control(mounted, label)
    assert.equal(blocked(action), true, label)
    assert.equal(action.props.disabled, false, label)
  }
})

test('a field marks itself edited and offers to put its default back', async () => {
  const mounted = await mountSettings({ form: savedForm({ language: 'zh' }) })
  const { harness, form: config } = mounted
  await settleSettings(mounted)

  // The saved language is not the default, so the field offers the default;
  // it is not edited, because the draft still holds what the Host holds. The
  // scope holds its default and is neither.
  assert.equal(edited(mounted, 'settings.language'), false)
  assert.equal(edited(mounted, 'settings.scope'), false)
  assert.ok(restore(mounted, 'settings.language'), 'the language offers its default')
  assert.equal(
    restore(mounted, 'settings.language')?.props['aria-label'],
    'settings.fieldReset: settings.language',
    'the control says which field it restores',
  )
  assert.equal(restore(mounted, 'settings.scope'), undefined, 'the scope already holds it')

  // A field at its default offers nothing until it is edited, and an edit
  // that has not been saved marks the field.
  choose(mounted, 'settings.language', 'en')
  await settleSettings(mounted)
  assert.equal(edited(mounted, 'settings.language'), true)
  assert.equal(chosen(mounted, 'settings.language'), 'en')
  choose(mounted, 'settings.language', 'zh')
  await settleSettings(mounted)
  assert.equal(edited(mounted, 'settings.language'), false)
  assert.equal(restore(mounted, 'settings.instructions'), undefined)
  harness.change(instructions(mounted), 'keep it short')
  await settleSettings(mounted)
  assert.equal(edited(mounted, 'settings.instructions'), true)
  const putBack = restore(mounted, 'settings.instructions')
  assert.ok(putBack, 'the edited instructions offer their default')

  // Putting a default back only edits the draft.
  harness.click(putBack)
  await settleSettings(mounted)
  assert.equal(instructions(mounted).props.value, '')
  assert.equal(edited(mounted, 'settings.instructions'), false)
  assert.equal(restore(mounted, 'settings.instructions'), undefined)
  assert.equal(config.writes.length, 0)

  harness.click(restore(mounted, 'settings.language') as TestElement)
  await settleSettings(mounted)
  assert.equal(chosen(mounted, 'settings.language'), 'auto')
  // Putting the default back is an unsaved edit like any other.
  assert.equal(edited(mounted, 'settings.language'), true)
  assert.equal(restore(mounted, 'settings.language'), undefined)
  assert.equal(blocked(control(mounted, 'settings.save')), false)
})

test('editing previews the draft once per pause and saving writes only the changed fields', async () => {
  const mounted = await mountSettings({ form: savedForm() })
  const { harness, calls, form: config } = mounted
  await settleSettings(mounted)

  choose(mounted, 'settings.language', 'en')
  choose(mounted, 'settings.scope', 'staged')
  choose(mounted, 'settings.language', 'zh')
  await settleSettings(mounted)
  // Three edits inside one quiet period ask the Host once, not three times.
  const previews = calls.filter((call) => call.op === 'ai-commit-prompt')
  assert.equal(previews.length, 2)
  assert.deepEqual(previews[1]?.settings, settings({ language: 'zh', scope: 'staged' }))
  assert.match(previewValues(mounted)[0] ?? '', /system:zh\/staged\//)
  assert.match(harness.text(), /settings\.unsaved/)
  assert.equal(blocked(control(mounted, 'settings.save')), false)

  harness.click(control(mounted, 'settings.save'))
  await harness.flush()
  assert.equal(config.writes.length, 1)
  assert.deepEqual(config.writes[0], {
    ops: [
      { op: 'set', path: ['aiCommit', 'language'], value: 'zh' },
      { op: 'set', path: ['aiCommit', 'scope'], value: 'staged' },
    ],
    revision: 1,
  })
  // The Host published the written values, so the draft is clean again.
  assert.equal(chosen(mounted, 'settings.language'), 'zh')
  assert.equal(blocked(control(mounted, 'settings.save')), true)
  assert.match(harness.text(), /settings\.saved/)
  assert.doesNotMatch(harness.text(), /settings\.unsaved/)
})

test('Ctrl+S saves the draft from anywhere in the form', async () => {
  const mounted = await mountSettings({ form: savedForm() })
  const { harness, form: config } = mounted
  await settleSettings(mounted)

  choose(mounted, 'settings.scope', 'staged')
  await settleSettings(mounted)
  harness.keydown(form(mounted), { key: 's', ctrlKey: true })
  await harness.flush()
  assert.deepEqual(config.writes[0]?.ops, [
    { op: 'set', path: ['aiCommit', 'scope'], value: 'staged' },
  ])

  // A clean draft has nothing to write.
  harness.keydown(form(mounted), { key: 's', metaKey: true })
  await harness.flush()
  assert.equal(config.writes.length, 1)
})

test('a running save keeps its button focusable and reports the result', async () => {
  const mounted = await mountSettings({ form: savedForm() })
  const { harness, form: config } = mounted
  const gate = deferred()
  config.gate = gate.promise
  await settleSettings(mounted)

  choose(mounted, 'settings.language', 'en')
  await settleSettings(mounted)
  harness.click(control(mounted, 'settings.save'))
  await harness.flush()
  const saving = control(mounted, 'settings.saving')
  assert.equal(blocked(saving), true)
  assert.equal(saving.props.disabled, false, 'the focused button is not disabled')
  assert.equal(config.writes.length, 1)

  gate.release()
  await harness.flush()
  assert.match(harness.text(), /settings\.saved/)
  assert.equal(control(mounted, 'settings.save').props.disabled, false)
})

test('a custom route needs a provider and a model before it can be saved', async () => {
  const mounted = await mountSettings({ form: savedForm(), models: MODELS })
  const { harness, form: config } = mounted
  await settleSettings(mounted)

  choose(mounted, 'settings.route', 'custom')
  await settleSettings(mounted)
  // No provider is chosen yet, so the model is still a typed id rather than a
  // list, and only the provider is one.
  assert.equal(selects(mounted).length, 1)
  assert.equal(typedInputs(mounted).length, 1)
  assert.match(harness.text(), /settings\.invalid\.provider\.missing/)
  // The save control is unavailable, and the action bar says why.
  assert.match(harness.text(), /settings\.cannotSave\s+settings\.invalid\.provider\.missing/)
  assert.equal(blocked(control(mounted, 'settings.save')), true)

  harness.change(selects(mounted)[0], 'other-provider')
  await settleSettings(mounted)
  // The chosen provider lists its models, and the model choice starts over.
  assert.equal(selects(mounted).length, 2)
  assert.equal(selects(mounted)[1]?.props.value, '')
  assert.match(harness.text(), /settings\.invalid\.model\.missing/)
  assert.equal(blocked(control(mounted, 'settings.save')), true)

  harness.change(selects(mounted)[1], 'only')
  await settleSettings(mounted)
  assert.equal(blocked(control(mounted, 'settings.save')), false)
  harness.click(control(mounted, 'settings.save'))
  await harness.flush()
  assert.deepEqual(config.writes[0]?.ops, [
    { op: 'set', path: ['aiCommit', 'route'], value: 'custom' },
    { op: 'set', path: ['aiCommit', 'provider'], value: 'other-provider' },
    { op: 'set', path: ['aiCommit', 'model'], value: 'only' },
  ])
})

test('a saved id the Host no longer lists stays visible in its picker', async () => {
  const unlistedProvider = await mountSettings({
    form: savedForm({ route: 'custom', provider: 'gone-provider', model: 'gone-model' }),
    models: MODELS,
  })
  await settleSettings(unlistedProvider)

  const provider = selects(unlistedProvider)[0]
  assert.equal(provider?.props.value, 'gone-provider')
  const kept = provider?.children
    .filter(isElement)
    .find((child) => child.props?.value === 'gone-provider')
  assert.ok(kept, 'the provider picker keeps the saved id')
  // No listed provider owns that id, so the model stays a typed one.
  const [model] = typedInputs(unlistedProvider)
  assert.equal(model?.props.value, 'gone-model')

  // Switching to a listed provider starts the model choice over.
  unlistedProvider.harness.change(provider, 'test-provider')
  await settleSettings(unlistedProvider)
  assert.equal(selects(unlistedProvider)[1]?.props.value, '')
  assert.equal(blocked(control(unlistedProvider, 'settings.save')), true)

  const unlistedModel = await mountSettings({
    form: savedForm({ route: 'custom', provider: 'test-provider', model: 'gone-model' }),
    models: MODELS,
  })
  await settleSettings(unlistedModel)
  const modelPicker = selects(unlistedModel)[1]
  assert.equal(modelPicker?.props.value, 'gone-model')
  assert.ok(
    modelPicker?.children.filter(isElement).some((child) => child.props?.value === 'gone-model'),
    'the model picker keeps the saved id',
  )
  // The kept id is what a generation would use until the user picks another.
  unlistedModel.harness.change(modelPicker, 'fast')
  await settleSettings(unlistedModel)
  assert.equal(blocked(control(unlistedModel, 'settings.save')), false)
})

test('a custom route falls back to typed ids when the Host lists no route', async () => {
  const mounted = await mountSettings({ form: savedForm({ route: 'custom' }) })
  const { harness, form: config } = mounted
  await settleSettings(mounted)

  const inputs = typedInputs(mounted)
  assert.equal(inputs.length, 2)
  assert.match(harness.text(), /settings\.provider\.hint/)
  assert.match(harness.text(), /settings\.model\.hint/)
  harness.change(inputs[0], 'typed-provider')
  harness.change(inputs[1], 'typed-model')
  await settleSettings(mounted)
  harness.click(control(mounted, 'settings.save'))
  await harness.flush()
  assert.deepEqual(config.writes[0]?.ops, [
    { op: 'set', path: ['aiCommit', 'provider'], value: 'typed-provider' },
    { op: 'set', path: ['aiCommit', 'model'], value: 'typed-model' },
  ])
})

test('the custom route waits for the route list instead of swapping control types', async () => {
  const gate = deferred()
  const mounted = await mountSettings({
    form: savedForm({ route: 'custom' }),
    models: MODELS,
    modelsGate: gate.promise,
  })
  const { harness } = mounted

  assert.match(harness.text(), /settings\.models\.loading/)
  assert.equal(typedInputs(mounted).length, 0)
  // The chosen route's two fields are not there yet.
  assert.equal(selects(mounted).length, 0)

  gate.release()
  await harness.flush()
  // No provider is chosen, so the model is a typed id rather than a second
  // list.
  assert.equal(selects(mounted).length, 1)
  assert.equal(typedInputs(mounted).length, 1)
  assert.doesNotMatch(harness.text(), /settings\.models\.loading/)
})

test('a failed route list says so and offers typed ids', async () => {
  const mounted = await mountSettings({ form: savedForm({ route: 'custom' }), failModels: true })
  await settleSettings(mounted)

  assert.match(mounted.harness.text(), /settings\.models\.failed/)
  assert.equal(typedInputs(mounted).length, 2)
})

test('extra instructions are counted as the Host counts them and trimmed before they are written', async () => {
  const mounted = await mountSettings({ form: savedForm(), t: verboseTranslate })
  const { harness, form: config } = mounted

  // Before the preview answered, the page does not know the Host's limit.
  assert.match(harness.text(), /settings\.instructions\.countUnknown:\{"n":0\}/)
  await settleSettings(mounted)
  assert.match(harness.text(), /settings\.instructions\.count:\{"n":0,"max":2000\}/)

  const field = instructions(mounted)
  assert.equal(field.props.maxLength, undefined, 'the field explains an over-long value')
  harness.change(field, '  用中文写正文  ')
  await settleSettings(mounted)
  assert.match(harness.text(), /settings\.instructions\.count:\{"n":6,"max":2000\}/)
  assert.match(previewValues(mounted)[0] ?? '', /system:auto\/all\/ {2}用中文写正文 {2}/)
  harness.click(control(mounted, 'settings.save'))
  await harness.flush()
  assert.deepEqual(config.writes[0]?.ops, [
    { op: 'set', path: ['aiCommit', 'instructions'], value: '用中文写正文' },
  ])
})

test('a value over the Host limit is refused under its field', async () => {
  const mounted = await mountSettings({ form: savedForm() })
  const { harness } = mounted
  await settleSettings(mounted)

  harness.change(instructions(mounted), '字'.repeat(2_001))
  await settleSettings(mounted)
  assert.equal(instructions(mounted).props['aria-invalid'], true)
  assert.match(harness.text(), /settings\.invalid\.instructions\.long/)
  assert.equal(blocked(control(mounted, 'settings.save')), true)
  assert.equal(mounted.form.writes.length, 0)
})

test('restoring the defaults asks once more and then drops the saved section', async () => {
  const mounted = await mountSettings({
    form: savedForm({ language: 'en', scope: 'staged', instructions: 'keep it short' }),
  })
  const { harness, form: config } = mounted
  await settleSettings(mounted)

  harness.click(control(mounted, 'settings.reset'))
  await harness.flush()
  assert.equal(config.writes.length, 0, 'the first activation only arms the control')
  assert.match(harness.text(), /settings\.resetHint/)
  harness.click(control(mounted, 'settings.resetConfirm'))
  await harness.flush()
  assert.deepEqual(config.writes[0]?.ops, [{ op: 'unset', path: ['aiCommit'] }])
  // The section inherits again, so the page shows the inherited values.
  assert.equal(chosen(mounted, 'settings.language'), 'auto')
  assert.equal(blocked(control(mounted, 'settings.save')), true)
  assert.match(harness.text(), /settings\.resetDone/)
})

test('a pending restore is dropped by Escape, by its cancel control and by an edit', async () => {
  const mounted = await mountSettings({ form: savedForm({ language: 'en' }) })
  const { harness, form: config } = mounted
  await settleSettings(mounted)

  harness.click(control(mounted, 'settings.reset'))
  await harness.flush()
  assert.match(harness.text(), /settings\.resetHint/)
  harness.keydown(form(mounted), { key: 'Escape' })
  await harness.flush()
  assert.doesNotMatch(harness.text(), /settings\.resetHint/)
  assert.ok(control(mounted, 'settings.reset'), 'the control asks again')

  harness.click(control(mounted, 'settings.reset'))
  await harness.flush()
  harness.click(control(mounted, 'settings.resetCancel'))
  await harness.flush()
  assert.doesNotMatch(harness.text(), /settings\.resetHint/)

  harness.click(control(mounted, 'settings.reset'))
  await harness.flush()
  choose(mounted, 'settings.language', 'zh')
  await settleSettings(mounted)
  assert.doesNotMatch(harness.text(), /settings\.resetHint/)
  harness.click(control(mounted, 'settings.reset'))
  await harness.flush()
  assert.equal(config.writes.length, 0)
})

test('a refused save keeps the draft and reports the refusal', async () => {
  const mounted = await mountSettings({ form: savedForm() })
  const { harness, form: config } = mounted
  await settleSettings(mounted)

  choose(mounted, 'settings.scope', 'staged')
  await settleSettings(mounted)
  config.accept = false
  harness.click(control(mounted, 'settings.save'))
  await harness.flush()
  assert.equal(config.writes.length, 1)
  const [failure] = harness.findAll((element) => element.props.role === 'alert')
  assert.match(String(failure?.children.join(' ')), /settings\.saveRejected/)
  assert.equal(chosen(mounted, 'settings.scope'), 'staged')
  assert.equal(blocked(control(mounted, 'settings.save')), false)

  // Discarding returns to the saved values without writing anything else.
  harness.click(control(mounted, 'settings.discard'))
  await harness.flush()
  assert.equal(chosen(mounted, 'settings.scope'), 'all')
  assert.equal(config.writes.length, 1)
  assert.doesNotMatch(harness.text(), /settings\.saveRejected/)
})

test('a Host-side change updates a clean draft and leaves an edited one alone', async () => {
  const config = savedForm()
  const mounted = await mountSettings({ form: config })
  const { harness } = mounted
  await settleSettings(mounted)

  harness.act(() => {
    config.publish({
      ...config.form.getSnapshot(),
      value: { aiCommit: settings({ language: 'zh' }) },
      user: { aiCommit: { language: 'zh' } },
      revision: 2,
    })
  })
  await harness.flush()
  assert.equal(chosen(mounted, 'settings.language'), 'zh')

  choose(mounted, 'settings.scope', 'staged')
  await settleSettings(mounted)
  harness.act(() => {
    config.publish({
      ...config.form.getSnapshot(),
      value: { aiCommit: settings({ language: 'en' }) },
      user: { aiCommit: { language: 'en' } },
      revision: 3,
    })
  })
  await harness.flush()
  assert.equal(chosen(mounted, 'settings.scope'), 'staged', 'the edited draft stays')
  assert.equal(blocked(control(mounted, 'settings.save')), false)
})

test('the entry renders nothing for a summary and a note while no values are available', async () => {
  const summary = await mountSettings({ view: 'summary' })
  assert.equal(summary.harness.findAll((element) => element.type === 'section').length, 0)
  assert.equal(summary.calls.length, 0)

  const loading = await mountSettings({ form: createConfigForm({ status: 'loading' }) })
  assert.match(loading.harness.text(), /settings\.loading/)
  const [busy] = loading.harness.findAll((element) => element.type === 'section')
  assert.equal(busy?.props['aria-busy'], true)

  const unavailable = await mountSettings({ form: createConfigForm({ status: 'unavailable' }) })
  assert.match(unavailable.harness.text(), /settings\.unavailable/)
  assert.equal(unavailable.calls.length, 0, 'no Host read without values')
})

test('a read-only profile shows its settings without offering a save', async () => {
  const mounted = await mountSettings({ form: createConfigForm({ writable: false }) })
  const { harness } = mounted
  await settleSettings(mounted)

  assert.match(harness.text(), /settings\.readOnly/)
  for (const label of ['settings.save', 'settings.discard', 'settings.reset']) {
    assert.equal(blocked(control(mounted, label)), true, label)
  }
  const [member] = collectElements(
    groupOf(mounted, 'settings.language'),
    (element) => element.type === 'input' && element.props.checked === true,
  )
  assert.equal(member?.props.disabled, true)
  assert.equal(restore(mounted, 'settings.language'), undefined, 'no default to put back')
})

test('a failed preview is reported and can be asked for again', async () => {
  let failing = true
  const mounted = await mountSettings({ form: savedForm(), failPrompt: () => failing })
  const { harness, calls } = mounted
  await settleSettings(mounted)

  assert.match(harness.text(), /settings\.preview\.failed/)
  failing = false
  harness.click(control(mounted, 'settings.preview.retry'))
  await settleSettings(mounted)
  assert.equal(calls.filter((call) => call.op === 'ai-commit-prompt').length, 2)
  assert.match(previewValues(mounted)[0] ?? '', /system:auto\/all\//)
  assert.doesNotMatch(harness.text(), /settings\.preview\.failed/)
})

test('the preview shows one block at a time and the tab list walks it', async () => {
  const mounted = await mountSettings({ form: savedForm() })
  const { harness } = mounted
  await settleSettings(mounted)

  // A read-only field is focusable, scrollable and selectable without a
  // focus stop the page has to add itself.
  const block = (): TestElement => {
    const [rendered] = harness.findAll(
      (element) => element.type === 'textarea' && element.props.readOnly === true,
    )
    assert.ok(rendered, 'the shown block is not rendered')
    return rendered
  }
  assert.equal(block().props['aria-label'], 'settings.preview.system')
  assert.equal(block().props.disabled, false)
  assert.match(String(block().props.value), /system:auto\/all\//)

  const tabs = harness.findAll((element) => element.props.role === 'tab')
  assert.deepEqual(
    tabs.map((tab) => [tab.props['aria-selected'], tab.props.tabIndex]),
    [
      [true, 0],
      [false, -1],
    ],
  )
  harness.click(control(mounted, 'settings.preview.template'))
  await harness.flush()
  assert.equal(block().props['aria-label'], 'settings.preview.template')
  assert.match(String(block().props.value), /template:<N>/)

  // The arrow keys walk the tab list and wrap.
  const template = control(mounted, 'settings.preview.template')
  harness.keydown(template, { key: 'ArrowRight' })
  await harness.flush()
  assert.equal(block().props['aria-label'], 'settings.preview.system')
  harness.keydown(control(mounted, 'settings.preview.system'), { key: 'End' })
  await harness.flush()
  assert.equal(block().props['aria-label'], 'settings.preview.template')
})

test('every id is unique and every reference a control makes resolves', async () => {
  const mounted = await mountSettings({
    form: savedForm({ route: 'custom', provider: 'test-provider', model: 'fast', language: 'zh' }),
    models: MODELS,
  })
  await settleSettings(mounted)

  const elements = mounted.harness.findAll(() => true)
  const ids = elements
    .map((element) => element.props.id)
    .filter((id): id is string => typeof id === 'string')
  assert.equal(new Set(ids).size, ids.length, 'no two elements share an id')
  for (const element of elements) {
    for (const attribute of ['aria-labelledby', 'aria-describedby', 'aria-controls']) {
      const value = element.props[attribute]
      if (typeof value !== 'string') continue
      for (const id of value.split(' ')) {
        assert.ok(ids.includes(id), `${attribute} points at the missing ${id}`)
      }
    }
    const htmlFor = element.props.htmlFor
    if (typeof htmlFor !== 'string') continue
    const target = elements.find((candidate) => candidate.props.id === htmlFor)
    assert.ok(
      target !== undefined && ['input', 'select', 'textarea'].includes(String(target.type)),
      `the label for ${htmlFor} names a control`,
    )
  }
})
