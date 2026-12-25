/**
 * Pure plugin settings rules and the diff line-wrap preference source.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  createDiffPreferenceSource,
  DIFF_PREFERENCE_DEFAULTS,
  readDiffPreference,
} from '../src/client/diff-preference.ts'
import {
  PLUGIN_SETTINGS_DEFAULTS,
  resetOperations,
  sameSettings,
  saveOperations,
  settingsOf,
} from '../src/client/settings/plugin-settings.ts'
import { showsPluginSettings } from '../src/client/settings-target.ts'
import type { ConfigForm, ConfigFormOp, ConfigFormSnapshot } from '../src/client/types/dsh.ts'

/** Minimal in-memory configuration form for the preference source. */
interface FakeForm {
  /** Form exposed to the source. */
  readonly form: ConfigForm<unknown>
  /** Operations submitted to the form. */
  readonly accepted: ConfigFormOp[][]
  /** Replace the snapshot value and notify subscribers. */
  readonly update: (value: unknown, base?: unknown) => void
  /** Current number of form subscribers. */
  readonly listenerCount: () => number
}

/**
 * Create a ready, writable form holding one value.
 * @param value - initial namespace value.
 * @returns the form, its recorded writes and its current subscriber count.
 */
function createForm(value: unknown): FakeForm {
  let snapshot: ConfigFormSnapshot<unknown> = {
    status: 'ready',
    value,
    base: undefined,
    user: undefined,
    revision: 1,
    writable: true,
  }
  const listeners = new Set<() => void>()
  const accepted: ConfigFormOp[][] = []
  return {
    form: {
      getSnapshot: () => snapshot,
      subscribe(listener) {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      },
      async mutate(operations: readonly ConfigFormOp[]) {
        accepted.push([...operations])
        return true
      },
    },
    accepted,
    update(next, base) {
      snapshot = { ...snapshot, value: next, ...(base === undefined ? {} : { base }) }
      for (const listener of [...listeners]) listener()
    },
    listenerCount: () => listeners.size,
  }
}

describe('diff line-wrap preference', () => {
  it('reads the boolean and falls back for missing or malformed values', () => {
    assert.deepEqual(readDiffPreference(undefined), DIFF_PREFERENCE_DEFAULTS)
    assert.deepEqual(readDiffPreference(null), DIFF_PREFERENCE_DEFAULTS)
    assert.deepEqual(readDiffPreference({ diff: null }), DIFF_PREFERENCE_DEFAULTS)
    assert.deepEqual(readDiffPreference({ diff: { lineWrap: 'true' } }), DIFF_PREFERENCE_DEFAULTS)
    assert.deepEqual(readDiffPreference({ diff: { lineWrap: true } }), { lineWrap: true })
    assert.deepEqual(readDiffPreference({ diff: { lineWrap: false } }), { lineWrap: false })
  })

  it('follows attached form changes and detaches cleanly', () => {
    const source = createDiffPreferenceSource()
    const current = createForm({ diff: { lineWrap: true } })
    const seen: boolean[] = []
    const unsubscribe = source.subscribe(() => {
      seen.push(source.getSnapshot().preference.lineWrap)
    })

    assert.equal(source.getSnapshot().status, 'unavailable')
    assert.equal(source.getSnapshot().preference.lineWrap, false)

    source.attach(current.form)
    source.attach(current.form)
    assert.equal(current.listenerCount(), 1)
    assert.equal(source.getSnapshot().status, 'ready')
    assert.equal(source.getSnapshot().preference.lineWrap, true)

    current.update({ diff: { lineWrap: false } })
    assert.equal(source.getSnapshot().preference.lineWrap, false)
    assert.deepEqual(seen, [true, false])

    source.attach(undefined)
    assert.equal(current.listenerCount(), 0)
    assert.equal(source.getSnapshot().status, 'unavailable')
    assert.equal(source.getSnapshot().preference.lineWrap, false)
    assert.deepEqual(seen, [true, false, false])
    unsubscribe()
  })
})

describe('plugin settings form rules', () => {
  it('shows the form only on this plugin bundle page or the legacy page view', () => {
    assert.equal(
      showsPluginSettings({ subject: { kind: 'bundle', pkg: { name: 'dsh-git-sidepanel' } } }),
      true,
    )
    assert.equal(
      showsPluginSettings({ subject: { kind: 'bundle', pkg: { name: 'another-plugin' } } }),
      false,
    )
    assert.equal(
      showsPluginSettings({ subject: { kind: 'row', pkg: { name: 'dsh-git-sidepanel' } } }),
      false,
    )
    assert.equal(showsPluginSettings({ subject: { kind: 'item', id: 'dsh-git-sidepanel' } }), false)
    assert.equal(showsPluginSettings({ view: 'page' }), true)
    assert.equal(showsPluginSettings({ view: 'summary' }), false)
    assert.equal(showsPluginSettings({}), false)
  })

  it('completes AI commit fields and the diff line-wrap flag from a mirror value', () => {
    assert.deepEqual(settingsOf(undefined), PLUGIN_SETTINGS_DEFAULTS)
    assert.deepEqual(
      settingsOf({
        aiCommit: {
          language: 'zh',
          route: 'custom',
          provider: ' provider ',
          model: ' model ',
          scope: 'staged',
          instructions: ' instructions ',
        },
        diff: { lineWrap: true },
      }),
      {
        language: 'zh',
        route: 'custom',
        provider: 'provider',
        model: 'model',
        scope: 'staged',
        instructions: 'instructions',
        lineWrap: true,
      },
    )
  })

  it('writes changed fields to their own configuration sections', () => {
    const saved = PLUGIN_SETTINGS_DEFAULTS
    const draft = { ...saved, lineWrap: true }
    assert.deepEqual(saveOperations(saved, draft), [
      { op: 'set', path: ['diff', 'lineWrap'], value: true },
    ])
    assert.equal(sameSettings(saved, draft), false)
    assert.deepEqual(saveOperations(saved, saved), [])
    assert.deepEqual(resetOperations(), [
      { op: 'unset', path: ['aiCommit'] },
      { op: 'unset', path: ['diff'] },
    ])
  })
})
