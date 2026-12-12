import assert from 'node:assert/strict'
import test from 'node:test'
import { createConfigForm, createFakeContext, loadClientBundle } from './support/fake-ctx.ts'

const { registration, styleTags } = await loadClientBundle()

/** Registration never renders: React remains an inert external dependency. */
function evaluateFactory() {
  return registration.factory((specifier) => {
    assert.equal(specifier, 'react')
    return {}
  })
}

test('evaluating the factory has no DOM or service registration side effects', () => {
  const before = styleTags.length
  const plugin = evaluateFactory()
  assert.equal(typeof plugin.apply, 'function')
  assert.equal(styleTags.length, before)
})

/** Apply a plugin with an explicitly owned effect lifetime. */
function applyWithCleanup(plugin = evaluateFactory()) {
  const fake = createFakeContext()
  const cleanups: Array<() => void> = []
  fake.ctx.effect = (setup) => {
    const result = setup()
    const cleanup = typeof result === 'function' ? result : () => {}
    cleanups.push(cleanup)
    return cleanup
  }
  plugin.apply(fake.ctx)
  return () => {
    for (const cleanup of [...cleanups].reverse()) cleanup()
  }
}

test('styles are shared while applied and removed only after the last owner disposes', () => {
  const before = styleTags.length
  const disposeFirst = applyWithCleanup()
  assert.equal(styleTags.length, before + 1)
  const disposeSecond = applyWithCleanup()
  assert.equal(styleTags.length, before + 1)
  disposeFirst()
  disposeFirst()
  assert.equal(styleTags.length, before + 1)
  disposeSecond()
  disposeSecond()
  assert.equal(styleTags.length, before)
})

test('an adopted stylesheet is refreshed but never removed by the adopting lifetime', () => {
  const before = styleTags.length
  const tag = document.createElement('style')
  tag.setAttribute('data-plugin', 'dsh-git-sidepanel')
  tag.textContent = '/* previous module stylesheet */'
  document.head.appendChild(tag)
  const dispose = applyWithCleanup()
  try {
    assert.equal(styleTags.length, before + 1)
    assert.match(tag.textContent, /\.dshgg-/)
    dispose()
    assert.equal(styleTags.length, before + 1)
  } finally {
    dispose()
    tag.remove()
  }
  assert.equal(styleTags.length, before)
})

for (const service of ['shortcuts', 'contextMenus'] as const) {
  test(`a missing ${service} service does not abort other registrations`, (context) => {
    const warning = context.mock.method(console, 'warn', () => {})
    const fake = createFakeContext()
    const originalInject = fake.ctx.inject
    fake.ctx.inject = (services, callback) => {
      if (services.some((name) => name === service)) throw new Error(`missing ${service}`)
      originalInject(services, callback)
    }
    assert.doesNotThrow(() => evaluateFactory().apply(fake.ctx))
    assert.equal(fake.records.tabTypes.length, 2)
    assert.equal(fake.records.slots.length, 4)
    assert.equal(fake.records.localeDictionaries.length, 1)
    assert.equal(
      service === 'shortcuts' ? fake.menu.contributions.length : fake.records.shortcuts.length,
      1,
    )
    assert.equal(warning.mock.callCount(), 1)
    assert.equal(
      warning.mock.calls[0]?.arguments[0],
      service === 'shortcuts'
        ? '[git-sidepanel] shortcut registration failed'
        : '[git-sidepanel] context menu binding failed',
    )
  })

  test(`a throwing ${service} registration remains an isolated optional failure`, (context) => {
    const warning = context.mock.method(console, 'warn', () => {})
    const fake = createFakeContext()
    if (service === 'shortcuts') {
      fake.ctx.inject(['shortcuts'], (scoped) => {
        scoped.shortcuts.register = () => {
          throw new Error('registration failed')
        }
      })
    } else {
      fake.menu.contextMenus.register = () => {
        throw new Error('registration failed')
      }
    }
    assert.doesNotThrow(() => evaluateFactory().apply(fake.ctx))
    assert.equal(fake.records.tabTypes.length, 2)
    assert.equal(fake.records.slots.length, 4)
    assert.equal(
      service === 'shortcuts' ? fake.menu.contributions.length : fake.records.shortcuts.length,
      1,
    )
    assert.equal(warning.mock.callCount(), 1)
    assert.equal(
      warning.mock.calls[0]?.arguments[0],
      service === 'shortcuts'
        ? '[git-sidepanel] shortcut registration failed'
        : '[git-sidepanel] context menu registration failed',
    )
  })
}

test('the row settings page registers only while the settings domain provides its form', () => {
  const without = createFakeContext()
  evaluateFactory().apply(without.ctx)
  assert.equal(without.records.slots.length, 4, 'no settings page without the domain')

  const form = createConfigForm()
  const asked: string[] = []
  const withForm = createFakeContext({
    configForms: {
      get(entryId) {
        asked.push(entryId)
        return form.form
      },
    },
  })
  evaluateFactory().apply(withForm.ctx)
  assert.equal(withForm.records.slots.length, 5)
  const page = withForm.records.slots.find(({ options }) => options.name === 'plugins.row.config')
  assert.ok(page, "the row's configuration page was not registered")
  // The key is the package name and the row id the bundle's patch declares,
  // which is what makes the component's name open this page.
  assert.equal(page.options.key, 'dsh-git-sidepanel#git-sidepanel')
  assert.equal(page.options.locale, 'gitSidepanel')
  // The Slot calls the inject face when it composes the page's props.
  const injected = page.options.inject?.() as { settingsForm?: { getSnapshot?: unknown } }
  // One form serves the page and the panels' profile record, so it is asked for once.
  assert.deepEqual(asked, ['git-sidepanel'])
  assert.equal(typeof injected.settingsForm?.getSnapshot, 'function')
})

test('the Git pane receives the profile record of its view and order choices', () => {
  for (const available of [false, true]) {
    const fake = createFakeContext(
      available ? { configForms: { get: () => createConfigForm().form } } : {},
    )
    evaluateFactory().apply(fake.ctx)
    const gitBody = fake.records.slots.find(
      ({ options }) =>
        options.name === 'sidebar.right.pane.tab' && options.key === 'dsh-git-sidepanel/git',
    )
    assert.ok(gitBody, 'the Git pane body was not registered')
    const injected = gitBody.options.inject?.() as {
      changePreference?: { attach?: unknown; getSnapshot?: unknown; write?: unknown }
    }
    const record = injected.changePreference
    assert.equal(typeof record?.attach, 'function')
    assert.equal(typeof record?.getSnapshot, 'function')
    assert.equal(typeof record?.write, 'function')
  }
})

test('a missing settings domain does not abort the other registrations', (context) => {
  const warning = context.mock.method(console, 'warn', () => {})
  const fake = createFakeContext()
  const originalInject = fake.ctx.inject
  fake.ctx.inject = (services, callback) => {
    if (services.some((name) => name === 'configForms')) throw new Error('missing configForms')
    originalInject(services, callback)
  }
  assert.doesNotThrow(() => evaluateFactory().apply(fake.ctx))
  assert.equal(fake.records.tabTypes.length, 2)
  assert.equal(fake.records.slots.length, 4)
  assert.equal(warning.mock.callCount(), 1)
  assert.equal(warning.mock.calls[0]?.arguments[0], '[git-sidepanel] settings form binding failed')
})
