/**
 * Direct unit tests for the Source Control menu's pure availability rules.
 *
 * These import `src/client/panel/scm-menu.ts` and `scm-dialog.ts` directly —
 * no React, no DOM, no built `client.js` and no Git process. The rules decide
 * which rows the toolbar may offer, so an unreadable repository or a blank
 * commit message must disable a command before it can reach the Host.
 */

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { CommitMode } from '../../src/client/panel/commit-mode.ts'
import { cloneFolderName } from '../../src/client/panel/scm-dialog.ts'
import type { ScmAvailability } from '../../src/client/panel/scm-menu.ts'
import {
  abortRebaseEnabled,
  commitModeEnabled,
  scmAvailability,
  undoCommitEnabled,
} from '../../src/client/panel/scm-menu.ts'
import type { RepositoryStatus } from '../../src/shared/git.ts'

/** Every commit variant the SCM menu offers. */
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

/** A clean checkout on `main`, tracking `origin/main`. */
const REPO: RepositoryStatus = {
  root: '/repo',
  cwd: '/repo',
  branch: 'main',
  detached: false,
  unborn: false,
  upstream: 'origin/main',
  ahead: 0,
  behind: 0,
  headOid: 'a'.repeat(40),
  state: 'idle',
}

/** Inputs with a message, one staged and one unstaged change, and an idle panel. */
const READY = {
  repo: REPO,
  busy: null,
  message: 'Fix the sidebar',
  counts: { staged: 1, changed: 1 },
} as const

/**
 * Build the availability flags for one variation.
 * @param overrides - inputs that differ from {@link READY}.
 * @returns the derived flags.
 */
function ready(overrides: Record<string, unknown> = {}): ScmAvailability {
  return scmAvailability({ ...READY, ...overrides })
}

describe('scmAvailability', () => {
  test('a missing repository disables every repository command', () => {
    const availability = scmAvailability({ ...READY, repo: null })
    assert.equal(availability.repo, false)
    assert.equal(availability.branch, false)
    assert.equal(availability.upstream, false)
    assert.equal(availability.head, false)
  })

  test('a detached HEAD has a commit but no branch to publish or commit on', () => {
    const availability = ready({ repo: { ...REPO, detached: true, branch: null } })
    assert.equal(availability.branch, false)
    assert.equal(availability.head, true)
  })

  test('an unborn branch has neither a commit nor a usable checkout', () => {
    const availability = ready({
      repo: { ...REPO, unborn: true, branch: null, headOid: null },
    })
    assert.equal(availability.branch, false)
    assert.equal(availability.head, false)
  })

  test('an upstream is only reported for a usable branch', () => {
    assert.equal(ready().upstream, true)
    assert.equal(ready({ repo: { ...REPO, upstream: null } }).upstream, false)
    assert.equal(ready({ repo: { ...REPO, detached: true, branch: null } }).upstream, false)
  })

  test('the busy lock and a blank draft disable their flags', () => {
    assert.equal(ready({ busy: 'commit' }).blocked, true)
    assert.equal(ready({ message: '   ' }).message, false)
    assert.equal(ready({ counts: { staged: 0, changed: 0 } }).staged, false)
    assert.equal(ready({ counts: { staged: 0, changed: 0 } }).changed, false)
  })

  test('a rebase state is reported for Abort Rebase', () => {
    assert.equal(ready().rebasing, false)
    assert.equal(ready({ repo: { ...REPO, state: 'rebase' } }).rebasing, true)
    assert.equal(ready({ repo: { ...REPO, state: 'merge' } }).rebasing, false)
  })
})

describe('commitModeEnabled', () => {
  test('every variant runs when the checkout, draft, changes and upstream are ready', () => {
    const availability = ready()
    for (const mode of ALL_MODES) {
      assert.equal(commitModeEnabled(mode, availability), true, `${mode} should be enabled`)
    }
  })

  test('a blank message disables every variant', () => {
    const availability = ready({ message: '  ' })
    for (const mode of ALL_MODES) {
      assert.equal(commitModeEnabled(mode, availability), false, `${mode} needs a message`)
    }
  })

  test('a busy panel disables every variant', () => {
    const availability = ready({ busy: 'push' })
    for (const mode of ALL_MODES) {
      assert.equal(commitModeEnabled(mode, availability), false, `${mode} waits for the write`)
    }
  })

  test('an empty workspace keeps only a message-only amend available', () => {
    const availability = ready({ counts: { staged: 0, changed: 0 } })
    for (const mode of ALL_MODES) {
      const amendMessage = mode === 'amend' || mode === 'amend-all'
      assert.equal(
        commitModeEnabled(mode, availability),
        amendMessage,
        `${mode} ${amendMessage ? 'can' : 'cannot'} run without a file change`,
      )
    }
  })

  test('an unstaged-only workspace disables the staged variants', () => {
    const availability = ready({ counts: { staged: 0, changed: 2 } })
    assert.equal(commitModeEnabled('commit-staged', availability), false)
    assert.equal(commitModeEnabled('amend-staged', availability), false)
    assert.equal(commitModeEnabled('signoff-staged', availability), false)
    assert.equal(commitModeEnabled('commit', availability), true)
    assert.equal(commitModeEnabled('commit-all', availability), true)
  })

  test('a staged-only workspace enables the staged variants', () => {
    const availability = ready({ counts: { staged: 2, changed: 0 } })
    assert.equal(commitModeEnabled('commit-staged', availability), true)
    assert.equal(commitModeEnabled('amend-staged', availability), true)
    assert.equal(commitModeEnabled('signoff-staged', availability), true)
    assert.equal(commitModeEnabled('commit', availability), true)
    assert.equal(commitModeEnabled('commit-all', availability), true)
  })

  test('amend variants need a previous commit', () => {
    const availability = ready({ repo: { ...REPO, unborn: true, headOid: null } })
    assert.equal(commitModeEnabled('amend', availability), false)
    assert.equal(commitModeEnabled('amend-staged', availability), false)
    assert.equal(commitModeEnabled('amend-all', availability), false)
    assert.equal(commitModeEnabled('commit', availability), true)
  })

  test('commit-push and commit-sync need an upstream', () => {
    const availability = ready({ repo: { ...REPO, upstream: null } })
    assert.equal(commitModeEnabled('commit-push', availability), false)
    assert.equal(commitModeEnabled('commit-sync', availability), false)
    assert.equal(commitModeEnabled('commit', availability), true)
  })
})

describe('undo and abort availability', () => {
  test('undo needs HEAD and an idle panel', () => {
    assert.equal(undoCommitEnabled(ready()), true)
    assert.equal(
      undoCommitEnabled(ready({ repo: { ...REPO, unborn: true, headOid: null } })),
      false,
    )
    assert.equal(undoCommitEnabled(ready({ busy: 'commit' })), false)
  })

  test('abort is offered only while a rebase is in progress', () => {
    assert.equal(abortRebaseEnabled(ready()), false)
    assert.equal(abortRebaseEnabled(ready({ repo: { ...REPO, state: 'rebase' } })), true)
    assert.equal(
      abortRebaseEnabled(ready({ repo: { ...REPO, state: 'rebase' }, busy: 'merge' })),
      false,
    )
    assert.equal(abortRebaseEnabled(ready({ repo: null })), false)
  })
})

describe('cloneFolderName', () => {
  test('uses the last path segment without a trailing .git suffix', () => {
    assert.equal(cloneFolderName('https://example.test/owner/repo.git'), 'repo')
    assert.equal(cloneFolderName('git@example.test:owner/repo'), 'repo')
  })

  test('ignores trailing slashes and drops the suffix case-insensitively', () => {
    assert.equal(cloneFolderName('https://example.test/owner/repo.GIT/'), 'repo')
    assert.equal(cloneFolderName('C:\\work\\repo.git'), 'repo')
  })

  test('falls back to a safe folder name when no segment is usable', () => {
    assert.equal(cloneFolderName(''), 'repository')
    assert.equal(cloneFolderName('   '), 'repository')
    assert.equal(cloneFolderName('/'), 'repository')
    assert.equal(cloneFolderName('.'), 'repository')
  })
})
