/**
 * Direct unit tests for the commit variants shared by the commit box, the SCM
 * menu and the panel hooks.
 *
 * These import `src/client/panel/commit-mode.ts` directly — no React and no
 * plugin context. Each helper classifies exactly its own three variants, so a
 * mode that stages, amends or signs off is never guessed from its name.
 */

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { CommitMode } from '../../src/client/panel/commit-mode.ts'
import {
  commitAmends,
  commitSignsOff,
  commitStagesAll,
} from '../../src/client/panel/commit-mode.ts'

/** Every commit variant the panel offers. */
const ALL_MODES: readonly CommitMode[] = [
  'commit',
  'commit-staged',
  'commit-all',
  'amend',
  'amend-staged',
  'amend-all',
  'signoff',
  'signoff-staged',
  'signoff-all',
  'commit-push',
  'commit-sync',
]

describe('commitStagesAll', () => {
  test('stages every change for the three All variants only', () => {
    assert.deepEqual(ALL_MODES.filter(commitStagesAll), ['commit-all', 'amend-all', 'signoff-all'])
  })
})

describe('commitAmends', () => {
  test('replaces the previous commit for the three amend variants only', () => {
    assert.deepEqual(ALL_MODES.filter(commitAmends), ['amend', 'amend-staged', 'amend-all'])
  })
})

describe('commitSignsOff', () => {
  test('appends the sign-off trailer for the three signed-off variants only', () => {
    assert.deepEqual(ALL_MODES.filter(commitSignsOff), ['signoff', 'signoff-staged', 'signoff-all'])
  })
})

describe('commit mode classification', () => {
  test('the plain and combined variants never stage, amend or sign off', () => {
    for (const mode of ['commit', 'commit-push', 'commit-sync'] as const) {
      assert.equal(commitStagesAll(mode), false, mode)
      assert.equal(commitAmends(mode), false, mode)
      assert.equal(commitSignsOff(mode), false, mode)
    }
  })

  test('commit-staged and signoff-staged neither stage everything nor amend', () => {
    for (const mode of ['commit-staged', 'signoff-staged'] as const) {
      assert.equal(commitStagesAll(mode), false, mode)
      assert.equal(commitAmends(mode), false, mode)
    }
  })

  test('the signed-off variants never amend', () => {
    for (const mode of ['signoff', 'signoff-staged', 'signoff-all'] as const) {
      assert.equal(commitAmends(mode), false, mode)
    }
  })

  test('the All variants keep their amend trait', () => {
    assert.equal(commitAmends('amend-all'), true)
    assert.equal(commitAmends('commit-all'), false)
    assert.equal(commitAmends('signoff-all'), false)
  })
})
