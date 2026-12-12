/**
 * Direct unit tests for the Source Control menu's list transitions.
 *
 * These import `src/client/panel/scm-lists.ts` directly — no React, no DOM, no
 * built bundle — and pin the promises the menu rows rely on: a start keeps the
 * rows a submenu already showed, a failed read keeps them too, and one list's
 * answer never touches another list.
 */

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  EMPTY_SCM_MENU_DATA,
  type ScmListState,
  type ScmMenuData,
  scmListsReducer,
} from '../../src/client/panel/scm-lists.ts'
import type { BranchInfo } from '../../src/client/types/domain.ts'

/** One local branch row. */
const branch: BranchInfo = { name: 'main', current: true }

/** A failure the Host reports for a read. */
const failure = { code: 'git-command-failed', message: 'git said no' }

/** The list state after one successful branch answer. */
function withBranches(items: readonly BranchInfo[]): ScmMenuData {
  return scmListsReducer(EMPTY_SCM_MENU_DATA, { type: 'loaded', key: 'branches', items })
}

describe('the menu lists', () => {
  test('every list starts empty and unloaded', () => {
    for (const list of Object.values(EMPTY_SCM_MENU_DATA) as ScmListState<unknown>[]) {
      assert.deepEqual(list, { items: [], loading: false, loaded: false, failure: null })
    }
  })

  test('a start marks every list loading and keeps the rows it already had', () => {
    const loaded = scmListsReducer(withBranches([branch]), {
      type: 'loaded',
      key: 'tags',
      items: ['v1'],
    })
    const started = scmListsReducer(loaded, { type: 'start' })
    assert.deepEqual(started.branches.items, [branch])
    assert.deepEqual(started.tags.items, ['v1'])
    for (const list of Object.values(started) as ScmListState<unknown>[]) {
      assert.equal(list.loading, true)
      assert.equal(list.failure, null)
    }
    assert.equal(started.branches.loaded, true, 'a reload keeps the loaded mark')
  })

  test('a loaded answer replaces one list and leaves the others alone', () => {
    const state = scmListsReducer(withBranches([branch]), {
      type: 'loaded',
      key: 'tags',
      items: ['v1'],
    })
    assert.deepEqual(state.tags, { items: ['v1'], loading: false, loaded: true, failure: null })
    assert.deepEqual(state.branches.items, [branch])
    assert.equal(state.stashes.loaded, false)
  })

  test('a failed read keeps the rows a submenu already showed', () => {
    const state = scmListsReducer(withBranches([branch]), {
      type: 'failed',
      key: 'branches',
      failure,
    })
    assert.deepEqual(state.branches, {
      items: [branch],
      loading: false,
      loaded: true,
      failure,
    })
    assert.equal(state.tags.failure, null, 'one failed read leaves the other submenus usable')
  })

  test('a failure on an unread list reports it with no rows', () => {
    const state = scmListsReducer(EMPTY_SCM_MENU_DATA, { type: 'failed', key: 'remotes', failure })
    assert.deepEqual(state.remotes, { items: [], loading: false, loaded: true, failure })
  })

  test('a fresh start clears the failure a retry is about to replace', () => {
    const failed = scmListsReducer(EMPTY_SCM_MENU_DATA, { type: 'failed', key: 'stashes', failure })
    const started = scmListsReducer(failed, { type: 'start' })
    assert.equal(started.stashes.failure, null)
    assert.equal(started.stashes.loading, true)
  })
})
