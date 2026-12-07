/**
 * Direct unit tests for the confirmation dialog's copy.
 *
 * These import `src/client/panel/confirm.ts` directly — no React and no plugin
 * context. Every kind names its own title, description and confirm label, and
 * the placeholders a row needs (a file name, a stash ref, a tag, a remote and
 * branch, a count) reach the locale binder.
 */

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { ConfirmState } from '../../src/client/panel/confirm.ts'
import {
  confirmActionLabel,
  confirmDescription,
  confirmTitle,
} from '../../src/client/panel/confirm.ts'
import type { ChangeEntry } from '../../src/client/types/domain.ts'
import type { LocaleBinder, LocaleParams } from '../../src/client/types/dsh.ts'

/** One locale request the copy made. */
interface CopyCall {
  readonly key: string
  readonly params?: LocaleParams
}

/**
 * Recording locale binder; it answers the key so a wrong key stays readable.
 * @returns the binder and the requests it recorded.
 */
function recordingBinder(): { t: LocaleBinder; calls: CopyCall[] } {
  const calls: CopyCall[] = []
  const t: LocaleBinder = (key, params) => {
    calls.push(params === undefined ? { key } : { key, params })
    return key
  }
  return { t, calls }
}

/**
 * Build one changed-file row with the porcelain defaults.
 * @param path - repository-relative path.
 * @param untracked - whether the row is an untracked file.
 * @returns changed-file row.
 */
function entry(path: string, untracked = false): ChangeEntry {
  return {
    kind: untracked ? 'untracked' : 'ordinary',
    x: untracked ? '?' : 'M',
    y: untracked ? '?' : 'M',
    path,
    conflict: false,
    untracked,
  }
}

/**
 * Run the three copy functions for one confirmation.
 * @param confirm - open confirmation.
 * @returns title, description, label and the recorded locale requests.
 */
function copy(confirm: ConfirmState): {
  title: string
  description: string
  label: string
  calls: CopyCall[]
} {
  const { t, calls } = recordingBinder()
  return {
    title: confirmTitle(t, confirm),
    description: confirmDescription(t, confirm),
    label: confirmActionLabel(t, confirm),
    calls,
  }
}

describe('discard confirmations', () => {
  test('a tracked discard names the file and warns it cannot be undone', () => {
    const result = copy({ kind: 'discard', entry: entry('src/app.js') })
    assert.deepEqual(result, {
      title: 'confirm.discardTitle',
      description: 'confirm.discardDesc',
      label: 'confirm.discard',
      calls: [
        { key: 'confirm.discardTitle', params: { name: 'app.js' } },
        { key: 'confirm.discardDesc' },
        { key: 'confirm.discard' },
      ],
    })
  })

  test('an untracked discard uses the deletion wording', () => {
    const result = copy({ kind: 'discard', entry: entry('new.js', true) })
    assert.equal(result.description, 'confirm.deleteUntrackedDesc')
    assert.deepEqual(result.calls[1], { key: 'confirm.deleteUntrackedDesc' })
  })

  test('discard all counts the entries', () => {
    const result = copy({ kind: 'discardAll', entries: [entry('a.js'), entry('b.js')] })
    assert.equal(result.title, 'confirm.discardAllTitle')
    assert.equal(result.description, 'confirm.discardAllDesc')
    assert.equal(result.label, 'confirm.discardAll')
    assert.deepEqual(result.calls[0], {
      key: 'confirm.discardAllTitle',
      params: { n: 2 },
    })
  })
})

describe('commit confirmations', () => {
  test('the stage-all prompt has no description and stages everything', () => {
    const result = copy({ kind: 'commitAll', mode: 'commit' })
    assert.deepEqual(result, {
      title: 'commit.emptyConfirm',
      description: '',
      label: 'commit.stageAll',
      calls: [{ key: 'commit.emptyConfirm' }, { key: 'commit.stageAll' }],
    })
  })

  test('undoing the last commit keeps its own copy', () => {
    const result = copy({ kind: 'undoCommit' })
    assert.deepEqual(result, {
      title: 'commit.undoTitle',
      description: 'commit.undoDesc',
      label: 'commit.undoAction',
      calls: [
        { key: 'commit.undoTitle' },
        { key: 'commit.undoDesc' },
        { key: 'commit.undoAction' },
      ],
    })
  })
})

describe('stash confirmations', () => {
  test('dropping one stash names the ref', () => {
    const result = copy({ kind: 'dropStash', ref: 'stash@{0}' })
    assert.deepEqual(result, {
      title: 'stash.dropTitle',
      description: 'stash.dropDesc',
      label: 'stash.dropAction',
      calls: [
        { key: 'stash.dropTitle', params: { ref: 'stash@{0}' } },
        { key: 'stash.dropDesc' },
        { key: 'stash.dropAction' },
      ],
    })
  })

  test('dropping every stash counts the entries', () => {
    const result = copy({ kind: 'dropAllStashes', count: 3 })
    assert.equal(result.title, 'stash.dropAllTitle')
    assert.equal(result.description, 'stash.dropAllDesc')
    assert.equal(result.label, 'stash.dropAllAction')
    assert.deepEqual(result.calls[0], { key: 'stash.dropAllTitle', params: { n: 3 } })
  })
})

describe('tag and remote-branch confirmations', () => {
  test('deleting a tag names the tag', () => {
    const result = copy({ kind: 'deleteTag', tag: 'v1.2.3' })
    assert.deepEqual(result, {
      title: 'scm.deleteTagTitle',
      description: 'scm.deleteTagDesc',
      label: 'scm.deleteTagAction',
      calls: [
        { key: 'scm.deleteTagTitle', params: { name: 'v1.2.3' } },
        { key: 'scm.deleteTagDesc' },
        { key: 'scm.deleteTagAction' },
      ],
    })
  })

  test('deleting a remote branch names the remote and the branch', () => {
    const result = copy({ kind: 'deleteRemoteBranch', remote: 'origin', branch: 'feature/x' })
    assert.deepEqual(result, {
      title: 'scm.deleteRemoteBranchTitle',
      description: 'scm.deleteRemoteBranchDesc',
      label: 'scm.deleteRemoteBranchAction',
      calls: [
        { key: 'scm.deleteRemoteBranchTitle' },
        {
          key: 'scm.deleteRemoteBranchDesc',
          params: { remote: 'origin', branch: 'feature/x' },
        },
        { key: 'scm.deleteRemoteBranchAction' },
      ],
    })
  })
})
