import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { makeFailure } from '../src/client/data/caller.ts'
import type { ConfirmState } from '../src/client/panel/confirm.ts'
import type { PanelState, ScmMenuCommand } from '../src/client/panel/panel-model.ts'
import { INITIAL_PANEL_STATE, transitionPanel } from '../src/client/panel/panel-model.ts'
import { createPanelRuntime } from '../src/client/panel/panel-runtime.ts'
import type { ToastAction } from '../src/client/toast/notify.ts'
import type {
  CallOptions,
  ChangeEntry,
  HistoryResult,
  RepositoryStatus,
  SessionCall,
  StatusResult,
} from '../src/client/types/domain.ts'

const stagedEntry: ChangeEntry = {
  kind: 'ordinary',
  x: 'M',
  y: '.',
  path: 'src/staged.ts',
  conflict: false,
  untracked: false,
}

const changedEntry: ChangeEntry = {
  kind: 'ordinary',
  x: '.',
  y: 'M',
  path: 'src/changed.ts',
  conflict: false,
  untracked: false,
}

const untrackedEntry: ChangeEntry = {
  kind: 'untracked',
  x: '?',
  y: '?',
  path: 'src/new-file.ts',
  conflict: false,
  untracked: true,
}

function repoStatus(overrides: Partial<RepositoryStatus> = {}): RepositoryStatus {
  return {
    root: '/work/a',
    cwd: '/work',
    branch: 'main',
    detached: false,
    unborn: false,
    upstream: 'origin/main',
    ahead: 0,
    behind: 0,
    headOid: 'abc123',
    state: 'idle',
    ...overrides,
  }
}

function statusOf(
  files: readonly ChangeEntry[] = [],
  overrides: Partial<RepositoryStatus> = {},
): StatusResult {
  return { repo: repoStatus(overrides), files: [...files] }
}

function baseState(
  files: readonly ChangeEntry[] = [],
  overrides: Partial<RepositoryStatus> = {},
  key = '/work/a',
  repoId = 'idA',
): PanelState {
  let state = transitionPanel(INITIAL_PANEL_STATE, {
    type: 'repository/changed',
    key,
    repoId,
  }).state
  state = transitionPanel(state, {
    type: 'status/load-started',
    repoKey: key,
    epoch: state.repository.epoch,
    silent: false,
  }).state
  state = transitionPanel(state, {
    type: 'status/loaded',
    repoKey: key,
    epoch: state.repository.epoch,
    requestId: state.status.requestId,
    status: statusOf(files, overrides),
    done: true,
  }).state
  return state
}

function withMenu(state: PanelState, menu: 'workspace' | 'repository' = 'workspace'): PanelState {
  return transitionPanel(state, {
    type: 'surfaces/event',
    event: { type: 'toggle-menu', menu },
  }).state
}

function withFailure(state: PanelState): PanelState {
  return transitionPanel(state, {
    type: 'changes/failure-set',
    failure: { code: 'old' },
  }).state
}

function scopeOf(state: PanelState) {
  return {
    repoKey: state.repository.key,
    repoId: state.repository.repoId,
    epoch: state.repository.epoch,
    operationId: state.changes.busy?.id ?? 0,
  }
}

function historyResult(): HistoryResult {
  return {
    commits: [],
    hasMore: false,
    references: {
      current: { id: 'refs/heads/main', name: 'main', revision: 'abc123' },
      remote: null,
      base: null,
    },
  }
}

function scm(state: PanelState, command: ScmMenuCommand) {
  return transitionPanel(state, { type: 'scm/command-requested', command })
}

interface WriteCase {
  readonly command: ScmMenuCommand
  readonly name: string
  readonly write: unknown
  readonly notice: { readonly key: string; readonly params?: Record<string, string> }
  readonly graph: boolean
  readonly refreshOnFailure: boolean
}

const WRITE_CASES: readonly WriteCase[] = [
  {
    command: { kind: 'merge', ref: 'feature' },
    name: 'merge',
    write: { kind: 'merge', ref: 'feature' },
    notice: { key: 'scm.merged', params: { ref: 'feature' } },
    graph: true,
    refreshOnFailure: true,
  },
  {
    command: { kind: 'rebase', ref: 'feature' },
    name: 'rebase',
    write: { kind: 'rebase', ref: 'feature' },
    notice: { key: 'scm.rebased', params: { ref: 'feature' } },
    graph: true,
    refreshOnFailure: true,
  },
  {
    command: { kind: 'abort-rebase' },
    name: 'rebase-abort',
    write: { kind: 'rebase-abort' },
    notice: { key: 'commit.abortRebaseDone' },
    graph: true,
    refreshOnFailure: false,
  },
  {
    command: { kind: 'stash' },
    name: 'stash',
    write: { kind: 'stash', includeUntracked: false, staged: false },
    notice: { key: 'stash.done' },
    graph: true,
    refreshOnFailure: false,
  },
  {
    command: { kind: 'stash-untracked' },
    name: 'stash',
    write: { kind: 'stash', includeUntracked: true, staged: false },
    notice: { key: 'stash.doneUntracked' },
    graph: true,
    refreshOnFailure: false,
  },
  {
    command: { kind: 'stash-staged' },
    name: 'stash',
    write: { kind: 'stash', includeUntracked: false, staged: true },
    notice: { key: 'stash.doneStaged' },
    graph: true,
    refreshOnFailure: false,
  },
  {
    command: { kind: 'apply-latest-stash' },
    name: 'stash-apply',
    write: { kind: 'stash-apply', ref: null },
    notice: { key: 'stash.applied', params: { ref: 'stash@{0}' } },
    graph: true,
    refreshOnFailure: false,
  },
  {
    command: { kind: 'apply-stash', ref: 'stash@{2}' },
    name: 'stash-apply',
    write: { kind: 'stash-apply', ref: 'stash@{2}' },
    notice: { key: 'stash.applied', params: { ref: 'stash@{2}' } },
    graph: true,
    refreshOnFailure: false,
  },
  {
    command: { kind: 'pop-latest-stash' },
    name: 'stash-pop',
    write: { kind: 'stash-pop', ref: null },
    notice: { key: 'stash.popped', params: { ref: 'stash@{0}' } },
    graph: true,
    refreshOnFailure: false,
  },
  {
    command: { kind: 'pop-stash', ref: 'stash@{1}' },
    name: 'stash-pop',
    write: { kind: 'stash-pop', ref: 'stash@{1}' },
    notice: { key: 'stash.popped', params: { ref: 'stash@{1}' } },
    graph: true,
    refreshOnFailure: false,
  },
  {
    command: { kind: 'checkout', branch: 'feature' },
    name: 'checkout',
    write: { kind: 'checkout', branch: 'feature' },
    notice: { key: 'scm.checkoutDone', params: { name: 'feature' } },
    graph: true,
    refreshOnFailure: false,
  },
  {
    command: {
      kind: 'checkout-remote',
      remote: 'origin',
      branch: 'topic',
      name: 'origin/topic',
    },
    name: 'checkout-remote',
    write: { kind: 'checkout-remote', remote: 'origin', branch: 'topic' },
    notice: { key: 'scm.checkoutDone', params: { name: 'origin/topic' } },
    graph: true,
    refreshOnFailure: false,
  },
  {
    command: { kind: 'checkout-ref', ref: 'v1.0.0' },
    name: 'checkout-ref',
    write: { kind: 'checkout-ref', ref: 'v1.0.0' },
    notice: { key: 'scm.checkoutDetachedDone', params: { ref: 'v1.0.0' } },
    graph: true,
    refreshOnFailure: false,
  },
]

describe('SCM menu write commands', () => {
  it('takes the busy lock with one scoped write effect, closes the menu and clears prior failures', () => {
    for (const entry of WRITE_CASES) {
      const overrides = entry.command.kind === 'abort-rebase' ? { state: 'rebase' as const } : {}
      const state = withFailure(withMenu(baseState([changedEntry], overrides)))
      const result = scm(state, entry.command)
      assert.equal(result.state.changes.busy?.name, entry.name)
      assert.equal(result.state.surfaces.menu, null)
      assert.equal(result.state.surfaces.prompt, null)
      assert.equal(result.state.changes.actionFailure, null)
      assert.equal(result.state.write.active?.notice?.key, entry.notice.key)
      if (entry.notice.params !== undefined) {
        assert.deepEqual(result.state.write.active?.notice?.params, entry.notice.params)
      }
      assert.deepEqual(result.state.write.active?.command, entry.write)
      assert.equal(result.state.write.active?.graph, entry.graph)
      assert.equal(result.state.write.active?.refreshOnFailure, entry.refreshOnFailure)
      assert.equal(result.state.write.active?.branchRefresh, 'reset')
      const scope = scopeOf(result.state)
      assert.deepEqual(result.effects, [{ type: 'write-command', scope, command: entry.write }])

      const second = scm(result.state, entry.command)
      assert.equal(second.state, result.state)
      assert.deepEqual(second.effects, [])
    }
  })

  it('rejects commands that are not applicable or lack a required branch state', () => {
    const detached = baseState([], { detached: true, branch: null, headOid: null })
    const unborn = baseState([], { unborn: true, branch: 'main', headOid: null })
    const noUpstream = baseState([], { upstream: null })
    const idle = baseState([])

    for (const state of [detached, unborn]) {
      assert.equal(scm(state, { kind: 'merge', ref: 'feature' }).state, state)
      assert.equal(scm(state, { kind: 'rebase', ref: 'feature' }).state, state)
    }
    for (const state of [idle, detached]) {
      const result = scm(state, { kind: 'abort-rebase' })
      assert.equal(result.state, state)
      assert.deepEqual(result.effects, [])
    }
    const busy = transitionPanel(idle, { type: 'changes/operation-start', name: 'stage' }).state
    for (const entry of WRITE_CASES) {
      const result = scm(busy, entry.command)
      assert.equal(result.state, busy)
      assert.deepEqual(result.effects, [])
    }
    for (const state of [idle, noUpstream]) {
      assert.equal(
        scm(state, { kind: 'checkout', branch: 'feature' }).state.changes.busy?.name,
        'checkout',
      )
    }

    const emptyRef = withMenu(baseState([]))
    assert.equal(scm(emptyRef, { kind: 'merge', ref: '' }).state, emptyRef)
    assert.equal(scm(emptyRef, { kind: 'apply-stash', ref: '' }).state, emptyRef)
    assert.equal(scm(emptyRef, { kind: 'pop-stash', ref: '' }).state, emptyRef)
    assert.equal(scm(emptyRef, { kind: 'checkout', branch: '' }).state, emptyRef)
    assert.equal(scm(emptyRef, { kind: 'checkout-ref', ref: '' }).state, emptyRef)
    assert.equal(scm(emptyRef, { kind: 'drop-all-stashes', count: 0 }).state, emptyRef)

    const noRepo = withMenu(
      transitionPanel(INITIAL_PANEL_STATE, {
        type: 'repository/changed',
        key: '/work/a',
        repoId: 'idA',
      }).state,
    )
    assert.equal(scm(noRepo, { kind: 'checkout', branch: 'feature' }).state, noRepo)
    assert.equal(scm(noRepo, { kind: 'stash' }).state, noRepo)
    assert.equal(scm(noRepo, { kind: 'undo-commit' }).state, noRepo)
    const detachedRepo = baseState([], { detached: true, branch: null, headOid: null })
    assert.equal(
      scm(detachedRepo, { kind: 'delete-remote-branch', remote: 'origin', branch: 'topic' }).state
        .surfaces.prompt?.kind,
      'confirm',
    )
  })

  it('derives stage-all, unstage-all and discard-all from the current status', () => {
    const state = withMenu(baseState([stagedEntry, changedEntry, untrackedEntry]))
    const staged = scm(state, { kind: 'stage-all' })
    assert.equal(staged.state.changes.busy?.name, 'stage')
    assert.deepEqual(staged.state.write.active?.command, {
      kind: 'stage',
      entries: [{ path: 'src/changed.ts' }, { path: 'src/new-file.ts' }],
    })

    const unstaged = scm(state, { kind: 'unstage-all' })
    assert.equal(unstaged.state.changes.busy?.name, 'unstage')
    assert.deepEqual(unstaged.state.write.active?.command, {
      kind: 'unstage',
      entries: [{ path: 'src/staged.ts' }],
    })

    const discarded = scm(state, { kind: 'discard-all' })
    assert.equal(discarded.state.changes.busy, null)
    assert.equal(discarded.state.surfaces.menu, null)
    const prompt = discarded.state.surfaces.prompt
    assert.equal(prompt?.kind, 'confirm')
    if (prompt?.kind === 'confirm') {
      assert.equal(prompt.value.kind, 'discardAll')
      if (prompt.value.kind === 'discardAll') {
        assert.deepEqual(
          prompt.value.entries.map((entry) => entry.path),
          ['src/changed.ts', 'src/new-file.ts'],
        )
      }
    }
    assert.deepEqual(discarded.effects, [])

    const empty = withMenu(baseState([]))
    assert.equal(scm(empty, { kind: 'stage-all' }).state, empty)
    assert.equal(scm(empty, { kind: 'unstage-all' }).state, empty)
    assert.equal(scm(empty, { kind: 'discard-all' }).state, empty)
  })

  it('drops stale operation and epoch results', () => {
    const started = scm(withMenu(baseState([])), { kind: 'merge', ref: 'feature' }).state
    const busy = started.changes.busy
    assert.notEqual(busy, null)
    if (busy === null) return
    const wrongOperation = transitionPanel(started, {
      type: 'changes/write-succeeded',
      operationId: busy.id + 1,
      epoch: started.repository.epoch,
      result: { ok: true },
    })
    assert.equal(wrongOperation.state, started)
    assert.deepEqual(wrongOperation.effects, [])
    const oldEpoch = transitionPanel(started, {
      type: 'changes/write-succeeded',
      operationId: busy.id,
      epoch: started.repository.epoch - 1,
      result: { ok: true },
    })
    assert.equal(oldEpoch.state, started)
    assert.deepEqual(oldEpoch.effects, [])
    const wrongFinish = transitionPanel(started, {
      type: 'changes/operation-finished',
      operationId: busy.id + 1,
      epoch: started.repository.epoch,
    })
    assert.equal(wrongFinish.state, started)
  })
})

describe('SCM menu confirmations and forms', () => {
  it('opens each confirmation with its mapped value after clearing the menu', () => {
    const cases: Array<{ readonly command: ScmMenuCommand; readonly confirm: ConfirmState }> = [
      {
        command: { kind: 'delete-remote-branch', remote: 'origin', branch: 'topic' },
        confirm: { kind: 'deleteRemoteBranch', remote: 'origin', branch: 'topic' },
      },
      { command: { kind: 'undo-commit' }, confirm: { kind: 'undoCommit' } },
      {
        command: { kind: 'drop-stash', ref: 'stash@{1}' },
        confirm: { kind: 'dropStash', ref: 'stash@{1}' },
      },
      {
        command: { kind: 'drop-all-stashes', count: 3 },
        confirm: { kind: 'dropAllStashes', count: 3 },
      },
      { command: { kind: 'delete-tag', tag: 'v1' }, confirm: { kind: 'deleteTag', tag: 'v1' } },
    ]
    for (const entry of cases) {
      const state = withFailure(withMenu(baseState([])))
      const result = scm(state, entry.command)
      assert.equal(result.state.surfaces.menu, null)
      assert.equal(result.state.changes.busy, null)
      assert.equal(result.state.changes.actionFailure, null)
      assert.deepEqual(result.state.surfaces.prompt, { kind: 'confirm', value: entry.confirm })
      assert.deepEqual(result.effects, [])
    }
  })

  it('opens the abort-merge confirmation only during a merge and runs the abort after accepting', () => {
    const idle = withMenu(baseState([]))
    assert.equal(scm(idle, { kind: 'abort-merge' }).state, idle)

    const merging = withFailure(withMenu(baseState([], { state: 'merge' })))
    const opened = scm(merging, { kind: 'abort-merge' })
    assert.equal(opened.state.surfaces.menu, null)
    assert.equal(opened.state.changes.busy, null)
    assert.equal(opened.state.changes.actionFailure, null)
    assert.deepEqual(opened.state.surfaces.prompt, {
      kind: 'confirm',
      value: { kind: 'abortMerge' },
    })
    assert.deepEqual(opened.effects, [])

    const accepted = transitionPanel(opened.state, { type: 'changes/confirm-accepted' })
    assert.equal(accepted.state.surfaces.prompt, null)
    assert.equal(accepted.state.changes.busy?.name, 'merge-abort')
    assert.deepEqual(accepted.state.write.active?.command, { kind: 'merge-abort' })
    assert.equal(accepted.state.write.active?.graph, true)
    assert.deepEqual(accepted.effects, [
      {
        type: 'write-command',
        scope: scopeOf(accepted.state),
        command: { kind: 'merge-abort' },
      },
    ])
  })

  it('opens Source Control forms with the current repository facts', () => {
    const repoState = baseState([], {}, '/work/a', 'idA')
    const cases: Array<{ readonly command: ScmMenuCommand; readonly value: unknown }> = [
      { command: { kind: 'clone' }, value: { kind: 'clone', url: '', path: '' } },
      { command: { kind: 'checkout-commit' }, value: { kind: 'checkoutRef', ref: '' } },
      {
        command: { kind: 'create-branch-from', source: 'origin/main' },
        value: { kind: 'createBranchFrom', source: 'origin/main', name: '' },
      },
      {
        command: { kind: 'rename-branch' },
        value: { kind: 'renameBranch', branch: 'main', name: '' },
      },
      {
        command: { kind: 'delete-remote-tag', remote: 'origin' },
        value: { kind: 'deleteRemoteTag', remote: 'origin', tag: '' },
      },
    ]
    for (const entry of cases) {
      const result = scm(withMenu(repoState), entry.command)
      assert.equal(result.state.surfaces.menu, null)
      assert.equal(result.state.changes.busy, null)
      const prompt = result.state.surfaces.prompt
      assert.equal(prompt?.kind, 'scm')
      if (prompt?.kind === 'scm') {
        assert.deepEqual(prompt.value, entry.value)
        assert.equal(typeof prompt.id, 'symbol')
      }
      assert.deepEqual(result.effects, [])
    }

    const noRepo = withMenu(
      transitionPanel(INITIAL_PANEL_STATE, {
        type: 'repository/changed',
        key: '/work/a',
        repoId: 'idA',
      }).state,
    )
    const init = scm(noRepo, { kind: 'init' })
    assert.equal(init.state.surfaces.prompt?.kind, 'scm')
    if (init.state.surfaces.prompt?.kind === 'scm') {
      assert.deepEqual(init.state.surfaces.prompt.value, {
        kind: 'init',
        branch: 'main',
        objectFormat: 'sha1',
      })
    }
    assert.equal(scm(repoState, { kind: 'init' }).state, repoState)
    assert.equal(scm(noRepo, { kind: 'checkout-commit' }).state, noRepo)
  })

  it('opens reference forms at HEAD or for a branch and keeps the invoker', () => {
    const invoker = { focus() {} }
    for (const command of [
      { kind: 'create-branch' as const, invoker },
      { kind: 'create-tag' as const, invoker },
    ]) {
      const result = scm(withFailure(withMenu(baseState([]))), command)
      assert.equal(result.state.surfaces.menu, null)
      assert.equal(result.state.changes.busy, null)
      assert.equal(result.state.changes.actionFailure, null)
      const prompt = result.state.surfaces.prompt
      assert.equal(prompt?.kind, 'reference')
      if (prompt?.kind === 'reference') {
        assert.equal(prompt.value.invoker, invoker)
        const dialog = prompt.value.dialog
        assert.equal(dialog.kind, command.kind === 'create-branch' ? 'createBranch' : 'createTag')
        if (dialog.kind === 'createBranch' || dialog.kind === 'createTag') {
          assert.equal(dialog.oid, 'abc123')
        }
      }
      assert.deepEqual(result.effects, [])
    }

    const deletion = scm(withFailure(withMenu(baseState([]))), {
      kind: 'delete-branch',
      branch: 'topic',
      invoker,
    })
    const prompt = deletion.state.surfaces.prompt
    assert.equal(prompt?.kind, 'reference')
    if (prompt?.kind === 'reference') {
      assert.deepEqual(prompt.value.dialog, { kind: 'deleteBranch', branch: 'topic' })
      assert.equal(prompt.value.invoker, invoker)
    }
    assert.equal(deletion.state.changes.actionFailure, null)

    const unborn = baseState([], { unborn: true, branch: 'main', headOid: null })
    assert.equal(scm(unborn, { kind: 'create-branch', invoker: null }).state, unborn)
    assert.equal(scm(unborn, { kind: 'create-tag', invoker: null }).state, unborn)
    const noBranch = baseState([], { branch: null })
    assert.equal(scm(noBranch, { kind: 'rename-branch' }).state, noBranch)
  })
})

describe('SCM remote and checkout command mapping', () => {
  it('routes fetch variants, pull, push, sync and targeted remote commands through the remote event', () => {
    const cases = [
      {
        event: { type: 'remote/command-requested' as const, command: 'fetch' as const },
        name: 'fetch',
        write: { kind: 'fetch-all-prune' },
        notice: { key: 'remote.fetchDone' },
      },
      {
        event: { type: 'remote/command-requested' as const, command: 'fetch-prune' as const },
        name: 'fetch-prune',
        write: { kind: 'fetch-prune' },
        notice: { key: 'scm.fetchedPrune' },
      },
      {
        event: { type: 'remote/command-requested' as const, command: 'fetch-all' as const },
        name: 'fetch-all',
        write: { kind: 'fetch-all' },
        notice: { key: 'scm.fetchedAll' },
      },
      {
        event: { type: 'remote/command-requested' as const, command: 'pull' as const },
        name: 'pull',
        write: { kind: 'pull', rebase: false },
        notice: { key: 'remote.pullDone' },
      },
      {
        event: { type: 'remote/command-requested' as const, command: 'pull-rebase' as const },
        name: 'pull',
        write: { kind: 'pull', rebase: true },
        notice: { key: 'remote.pullRebaseDone' },
      },
      {
        event: { type: 'remote/command-requested' as const, command: 'push' as const },
        name: 'push',
        write: { kind: 'push' },
        notice: { key: 'remote.pushDone' },
      },
      {
        event: { type: 'remote/command-requested' as const, command: 'sync' as const },
        name: 'sync',
        write: { kind: 'sync' },
        notice: { key: 'remote.syncDone' },
      },
      {
        event: {
          type: 'remote/command-requested' as const,
          command: 'pull-from' as const,
          remote: 'origin',
          branch: 'topic',
          name: 'origin/topic',
        },
        name: 'pull-from',
        write: { kind: 'pull-from', remote: 'origin', branch: 'topic' },
        notice: { key: 'scm.pulledFrom', params: { ref: 'origin/topic' } },
      },
      {
        event: {
          type: 'remote/command-requested' as const,
          command: 'push-to' as const,
          remote: 'origin',
        },
        name: 'push-to',
        write: { kind: 'push-to', remote: 'origin' },
        notice: { key: 'scm.pushedTo', params: { remote: 'origin' } },
      },
      {
        event: { type: 'remote/command-requested' as const, command: 'push-tags' as const },
        name: 'push-tags',
        write: { kind: 'push-tags' },
        notice: { key: 'scm.pushedTags' },
      },
    ]
    for (const entry of cases) {
      const result = transitionPanel(withFailure(withMenu(baseState([]))), entry.event)
      assert.equal(result.state.changes.busy?.name, entry.name)
      assert.equal(result.state.surfaces.menu, null)
      assert.equal(result.state.changes.actionFailure, null)
      assert.deepEqual(result.state.write.active?.command, entry.write)
      assert.equal(result.state.write.active?.notice?.key, entry.notice.key)
      if ('params' in entry.notice) {
        assert.deepEqual(result.state.write.active?.notice?.params, entry.notice.params)
      }
      assert.equal(result.state.write.active?.graph, true)
      assert.equal(result.state.write.active?.refreshOnFailure, true)
      assert.equal(result.state.write.active?.branchRefresh, 'reset')
      assert.deepEqual(result.effects, [
        {
          type: 'write-command',
          scope: scopeOf(result.state),
          command: entry.write,
        },
      ])
    }

    const detached = baseState([], { detached: true, branch: null, headOid: null })
    const fetch = transitionPanel(detached, {
      type: 'remote/command-requested',
      command: 'fetch',
    })
    assert.equal(fetch.state.changes.busy?.name, 'fetch')
    for (const command of ['pull', 'pull-rebase', 'push', 'sync'] as const) {
      const rejected = transitionPanel(detached, { type: 'remote/command-requested', command })
      assert.equal(rejected.state, detached)
    }
    const noUpstream = baseState([], { upstream: null })
    for (const command of ['pull', 'pull-rebase', 'push', 'sync'] as const) {
      assert.equal(
        transitionPanel(noUpstream, { type: 'remote/command-requested', command }).state,
        noUpstream,
      )
    }
    const branchOnly = baseState([], { upstream: null })
    const pullFrom = transitionPanel(branchOnly, {
      type: 'remote/command-requested',
      command: 'pull-from',
      remote: 'origin',
      branch: 'topic',
    })
    assert.equal(pullFrom.state.changes.busy?.name, 'pull-from')
    assert.equal(
      transitionPanel(branchOnly, {
        type: 'remote/command-requested',
        command: 'pull-from',
        remote: 'origin',
      }).state,
      branchOnly,
    )
    assert.equal(
      transitionPanel(branchOnly, {
        type: 'remote/command-requested',
        command: 'push-to',
        remote: '',
      }).state,
      branchOnly,
    )
    const unborn = baseState([], { unborn: true, branch: 'main', headOid: null })
    assert.equal(
      transitionPanel(unborn, { type: 'remote/command-requested', command: 'fetch-prune' }).state
        .changes.busy?.name,
      'fetch-prune',
    )
    assert.equal(
      transitionPanel(unborn, { type: 'remote/command-requested', command: 'push-tags' }).state
        .changes.busy?.name,
      'push-tags',
    )
  })
})

describe('SCM command runtime', () => {
  interface Fixture {
    readonly runtime: ReturnType<typeof createPanelRuntime>
    readonly calls: Array<{ readonly op: string; readonly payload?: Record<string, unknown> }>
    readonly notices: Array<{
      readonly text: string
      readonly success?: boolean
      readonly action?: ToastAction
    }>
    setHandler(handler: (op: string, payload?: Record<string, unknown>) => Promise<unknown>): void
  }

  function createFixture(initialState: PanelState): Fixture {
    const calls: Array<{ readonly op: string; readonly payload?: Record<string, unknown> }> = []
    const notices: Array<{
      readonly text: string
      readonly success?: boolean
      readonly action?: ToastAction
    }> = []
    let handler: (op: string, payload?: Record<string, unknown>) => Promise<unknown> = (op) => {
      if (op === 'status') return Promise.resolve(statusOf())
      if (op === 'history') return Promise.resolve(historyResult())
      return Promise.resolve({ ok: true })
    }
    const sessionCall = (async (
      op: Parameters<SessionCall>[0],
      payload?: Record<string, unknown>,
      _options?: CallOptions,
    ): Promise<unknown> => {
      calls.push({ op, ...(payload === undefined ? {} : { payload }) })
      return handler(op, payload)
    }) as SessionCall
    const runtime = createPanelRuntime({ initialState })
    runtime.reads.configure({
      sessionCall,
      notify: (text, success, action) => {
        notices.push({
          text,
          ...(success === undefined ? {} : { success }),
          ...(action === undefined ? {} : { action }),
        })
      },
      translate: (key, params) => (params === undefined ? key : `${key}:${JSON.stringify(params)}`),
    })
    return {
      runtime,
      calls,
      notices,
      setHandler(next) {
        handler = next
      },
    }
  }

  it('runs an SCM write under the lock with notice, branch reset, status and history in order', async () => {
    const fixture = createFixture(withMenu(baseState([changedEntry])))
    const order: string[] = []
    fixture.runtime.reads.configure({
      notify: (text) => {
        order.push(`notice:${text}`)
      },
    })
    fixture.setHandler((op) => {
      order.push(op)
      if (op === 'merge') return Promise.resolve({ ok: true })
      if (op === 'status') return Promise.resolve(statusOf())
      if (op === 'history') return Promise.resolve(historyResult())
      return Promise.resolve({ ok: true })
    })
    const result = await fixture.runtime.writes.request({
      type: 'scm/command-requested',
      command: { kind: 'merge', ref: 'feature' },
    })
    assert.deepEqual(result, { ok: true })
    assert.deepEqual(order, ['merge', 'notice:scm.merged:{"ref":"feature"}', 'status', 'history'])
    assert.deepEqual(fixture.calls[0]?.payload, { ref: 'feature', repoId: 'idA' })
    assert.equal(fixture.runtime.store.getState().changes.busy, null)
    assert.equal(fixture.runtime.store.getState().surfaces.menu, null)
  })

  it('refreshes status after a failed merge but not after a failed stash, without success notices', async () => {
    const mergeFixture = createFixture(withMenu(baseState([changedEntry])))
    mergeFixture.setHandler((op) => {
      if (op === 'merge') return Promise.reject(makeFailure('merge-conflict', 'conflict'))
      if (op === 'status') return Promise.resolve(statusOf())
      if (op === 'history') return Promise.resolve(historyResult())
      return Promise.resolve({ ok: true })
    })
    const failed = await mergeFixture.runtime.writes.request({
      type: 'scm/command-requested',
      command: { kind: 'merge', ref: 'feature' },
    })
    assert.equal(failed, undefined)
    assert.deepEqual(
      mergeFixture.calls.map((call) => call.op),
      ['merge', 'status'],
    )
    assert.equal(mergeFixture.notices.length, 0)
    assert.equal(
      mergeFixture.runtime.store.getState().changes.actionFailure?.code,
      'merge-conflict',
    )
    assert.equal(mergeFixture.runtime.store.getState().changes.busy, null)

    const stashFixture = createFixture(withMenu(baseState([changedEntry])))
    stashFixture.setHandler((op) => {
      if (op === 'stash') return Promise.reject(makeFailure('git-command-failed', 'nope'))
      if (op === 'status') return Promise.resolve(statusOf())
      return Promise.resolve({ ok: true })
    })
    await stashFixture.runtime.writes.request({
      type: 'scm/command-requested',
      command: { kind: 'stash' },
    })
    assert.deepEqual(
      stashFixture.calls.map((call) => call.op),
      ['stash'],
    )
    assert.equal(stashFixture.notices.length, 0)
    assert.equal(
      stashFixture.runtime.store.getState().changes.actionFailure?.code,
      'git-command-failed',
    )
    assert.equal(stashFixture.runtime.store.getState().changes.busy, null)
  })

  it('runs the inherited remote write and branch reset through the same runtime scope', async () => {
    const fixture = createFixture(withMenu(baseState([])))
    const before = fixture.runtime.store.getState().branches
    fixture.setHandler((op) => {
      if (op === 'pull') return Promise.resolve({ ok: true })
      if (op === 'status') return Promise.resolve(statusOf())
      if (op === 'history') return Promise.resolve(historyResult())
      return Promise.resolve({ ok: true })
    })
    const result = await fixture.runtime.writes.request({
      type: 'remote/command-requested',
      command: 'pull-rebase',
    })
    assert.deepEqual(result, { ok: true })
    assert.deepEqual(
      fixture.calls.map((call) => call.op),
      ['pull', 'status', 'history'],
    )
    assert.deepEqual(fixture.calls[0]?.payload, { rebase: true, repoId: 'idA' })
    assert.deepEqual(fixture.runtime.store.getState().branches, {
      branches: null,
      remoteBranches: null,
      loading: false,
      failure: null,
      requestId: before.requestId + 1,
    })
    assert.equal(fixture.notices[0]?.text, 'remote.pullRebaseDone')
    assert.equal(fixture.runtime.store.getState().surfaces.menu, null)
  })
})
