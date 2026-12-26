import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { makeFailure } from '../src/client/data/caller.ts'
import type { ConfirmState } from '../src/client/panel/confirm.ts'
import type {
  CommitMenuDialog,
  PanelState,
  ReferencePrompt,
} from '../src/client/panel/panel-model.ts'
import {
  INITIAL_PANEL_STATE,
  selectMessage,
  transitionPanel,
} from '../src/client/panel/panel-model.ts'
import { createPanelRuntime } from '../src/client/panel/panel-runtime.ts'
import type { ToastAction } from '../src/client/toast/notify.ts'
import type {
  BranchInfo,
  CallOptions,
  ChangeEntry,
  CommitResult,
  Failure,
  GraphReferences,
  HistoryResult,
  OkResult,
  RemoteBranchInfo,
  RepositoryStatus,
  SessionCall,
  StatusResult,
} from '../src/client/types/domain.ts'

interface Deferred<T> {
  readonly promise: Promise<T>
  readonly resolve: (value: T) => void
  readonly reject: (error: unknown) => void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function flush(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve))
}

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

const renamedEntry: ChangeEntry = {
  kind: 'renamed',
  x: 'R',
  y: '.',
  path: 'src/new.ts',
  origPath: 'src/old.ts',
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

const conflictEntry: ChangeEntry = {
  kind: 'unmerged',
  x: 'U',
  y: 'U',
  path: 'conflict.txt',
  conflict: true,
  untracked: false,
}

function repoStatus(root = '/work/a', overrides: Partial<RepositoryStatus> = {}): RepositoryStatus {
  return {
    root,
    cwd: '/work',
    branch: 'main',
    detached: false,
    unborn: false,
    upstream: null,
    ahead: 0,
    behind: 0,
    headOid: 'abc123',
    ...overrides,
  }
}

function statusOf(
  root: string,
  files: readonly ChangeEntry[] = [],
  overrides: Partial<RepositoryStatus> = {},
): StatusResult {
  return { repo: repoStatus(root, overrides), files: [...files] }
}

function readyState(
  files: readonly ChangeEntry[] = [],
  key = '/work/a',
  repoId = 'idA',
  overrides: Partial<RepositoryStatus> = {},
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
    status: statusOf(key, files, overrides),
    done: true,
  }).state
  return state
}

function withMessage(state: PanelState, text: string): PanelState {
  return transitionPanel(state, { type: 'changes/message-set', text }).state
}

const refs: GraphReferences = {
  current: { id: 'refs/heads/main', name: 'main', revision: 'abc123' },
  remote: null,
  base: null,
}

function historyResult(root = '/work/a'): HistoryResult {
  return {
    commits: [],
    hasMore: false,
    references: { ...refs, current: { id: 'refs/heads/main', name: 'main', revision: root } },
  }
}

function scopeOf(state: PanelState) {
  return {
    repoKey: state.repository.key,
    repoId: state.repository.repoId,
    epoch: state.repository.epoch,
    operationId: state.changes.busy?.id ?? 0,
  }
}

describe('write intent model', () => {
  it('acquires the single busy lock in the accepting transition with one write effect', () => {
    const base = readyState([stagedEntry, changedEntry])
    const result = transitionPanel(base, {
      type: 'changes/stage-requested',
      entries: [changedEntry],
    })
    assert.equal(result.state.changes.busy?.name, 'stage')
    assert.deepEqual(result.state.changes.busy, { id: 1, name: 'stage', epoch: 1 })
    assert.equal(result.state.changes.lastOperationId, 1)
    assert.equal(result.state.write.active?.operationId, 1)
    assert.equal(result.state.write.active?.command.kind, 'stage')
    assert.deepEqual(result.state.write.active?.command, {
      kind: 'stage',
      entries: [{ path: 'src/changed.ts' }],
    })
    assert.deepEqual(result.effects, [
      {
        type: 'write-command',
        scope: scopeOf(result.state),
        command: { kind: 'stage', entries: [{ path: 'src/changed.ts' }] },
      },
    ])

    const second = transitionPanel(result.state, {
      type: 'changes/unstage-requested',
      entries: [stagedEntry],
    })
    assert.equal(second.state, result.state)
    assert.deepEqual(second.effects, [])
  })

  it('maps rename sources and untracked flags on stage, unstage, ignore and discard', () => {
    const base = readyState([renamedEntry, untrackedEntry])
    const staged = transitionPanel(base, {
      type: 'changes/stage-requested',
      entries: [renamedEntry, untrackedEntry],
    })
    assert.deepEqual(staged.effects[0], {
      type: 'write-command',
      scope: scopeOf(staged.state),
      command: {
        kind: 'stage',
        entries: [{ path: 'src/new.ts', origPath: 'src/old.ts' }, { path: 'src/new-file.ts' }],
      },
    })

    const ignored = transitionPanel(base, {
      type: 'changes/ignore-requested',
      path: 'src/new-file.ts',
      untracked: true,
    })
    assert.equal(ignored.state.changes.busy?.name, 'ignore')
    assert.deepEqual(ignored.state.write.active?.notice, {
      key: 'menu.ignored',
      params: { path: 'src/new-file.ts' },
    })

    const confirmState = transitionPanel(withMessage(readyState([untrackedEntry]), 'message'), {
      type: 'changes/confirm-requested',
      confirm: { kind: 'discard', entry: untrackedEntry },
    }).state
    const accepted = transitionPanel(confirmState, { type: 'changes/confirm-accepted' })
    assert.equal(accepted.state.surfaces.prompt, null)
    assert.deepEqual(accepted.effects[0], {
      type: 'write-command',
      scope: scopeOf(accepted.state),
      command: {
        kind: 'discard',
        side: 'worktree',
        entries: [{ path: 'src/new-file.ts', untracked: true }],
      },
    })
  })

  it('resolves a conflict path with its chosen resolution and notice', () => {
    for (const [resolution, noticeKey] of [
      ['ours', 'conflict.resolvedOurs'],
      ['theirs', 'conflict.resolvedTheirs'],
      ['worktree', 'conflict.resolvedWorktree'],
    ] as const) {
      const result = transitionPanel(readyState([conflictEntry]), {
        type: 'changes/resolve-conflict-requested',
        path: 'conflict.txt',
        resolution,
      })
      assert.equal(result.state.changes.busy?.name, 'resolveConflict')
      assert.deepEqual(result.state.write.active?.command, {
        kind: 'resolve-conflict',
        path: 'conflict.txt',
        resolution,
      })
      assert.deepEqual(result.state.write.active?.notice, { key: noticeKey })
      assert.deepEqual(result.effects, [
        {
          type: 'write-command',
          scope: scopeOf(result.state),
          command: {
            kind: 'resolve-conflict',
            path: 'conflict.txt',
            resolution,
          },
        },
      ])
    }
    const emptyPath = readyState([conflictEntry])
    assert.equal(
      transitionPanel(emptyPath, {
        type: 'changes/resolve-conflict-requested',
        path: '',
        resolution: 'ours',
      }).state,
      emptyPath,
    )
  })

  it('clears the previous action failure on an accepted intent', () => {
    const base: PanelState = {
      ...readyState([changedEntry]),
      changes: {
        ...readyState([changedEntry]).changes,
        actionFailure: { code: 'old' },
      },
    }
    const result = transitionPanel(base, {
      type: 'changes/stage-requested',
      entries: [changedEntry],
    })
    assert.equal(result.state.changes.actionFailure, null)
  })
})

describe('commit request decisions', () => {
  it('does nothing for an empty or whitespace-only message', () => {
    const base = readyState([stagedEntry])
    const empty = transitionPanel(base, {
      type: 'changes/commit-requested',
      mode: 'commit',
      nothingMessage: 'none',
    })
    assert.equal(empty.state, base)
    assert.deepEqual(empty.effects, [])
    const spaced = transitionPanel(withMessage(base, '   '), {
      type: 'changes/commit-requested',
      mode: 'commit',
      nothingMessage: 'none',
    })
    assert.equal(spaced.effects.length, 0)
    assert.equal(spaced.state.changes.busy, null)
  })

  it('commits directly when staged files exist and snapshots amend/sign-off/stage-all variants', () => {
    const base = withMessage(readyState([stagedEntry, changedEntry]), 'feat: direct')
    const mode = transitionPanel(base, {
      type: 'changes/commit-requested',
      mode: 'commit',
      nothingMessage: 'none',
    })
    assert.equal(mode.state.changes.busy?.name, 'commit')
    assert.deepEqual(mode.effects[0], {
      type: 'write-command',
      scope: scopeOf(mode.state),
      command: {
        kind: 'commit',
        mode: 'commit',
        message: 'feat: direct',
        stageAll: false,
        amend: false,
        signoff: false,
      },
    })
    const amendAll = transitionPanel(withMessage(base, 'fix'), {
      type: 'changes/commit-requested',
      mode: 'amend-all',
      nothingMessage: 'none',
    })
    assert.deepEqual(amendAll.state.write.active?.command, {
      kind: 'commit',
      mode: 'amend-all',
      message: 'fix',
      stageAll: true,
      amend: true,
      signoff: false,
    })
    const signoff = transitionPanel(base, {
      type: 'changes/commit-requested',
      mode: 'signoff',
      nothingMessage: 'none',
    })
    assert.deepEqual(signoff.state.write.active?.command, {
      kind: 'commit',
      mode: 'signoff',
      message: 'feat: direct',
      stageAll: false,
      amend: false,
      signoff: true,
    })
  })

  it('asks to stage all when smart modes have no staged files but changes exist', () => {
    const base = withMessage(readyState([changedEntry]), 'feat: all')
    const result = transitionPanel(base, {
      type: 'changes/commit-requested',
      mode: 'commit-push',
      nothingMessage: 'none',
    })
    assert.equal(result.state.changes.busy, null)
    assert.deepEqual(result.effects, [])
    assert.deepEqual(result.state.surfaces.prompt, {
      kind: 'confirm',
      value: { kind: 'commitAll', mode: 'commit-push' },
    })

    const accept = transitionPanel(result.state, { type: 'changes/confirm-accepted' })
    assert.equal(accept.state.surfaces.prompt, null)
    assert.equal(accept.state.changes.busy?.name, 'commit-push')
    assert.deepEqual(accept.state.write.active?.command, {
      kind: 'commit',
      mode: 'commit-push',
      message: 'feat: all',
      stageAll: true,
      amend: false,
      signoff: false,
    })
    assert.equal(accept.state.write.active?.graph, true)
  })

  it('reports nothing-staged with the bound copy when there are no changes', () => {
    const base = withMessage(readyState([]), 'feat: empty')
    const result = transitionPanel(base, {
      type: 'changes/commit-requested',
      mode: 'commit',
      nothingMessage: 'There are no changes to commit.',
    })
    assert.equal(result.state.changes.busy, null)
    assert.equal(result.state.write.active, null)
    assert.deepEqual(result.effects, [])
    assert.equal(result.state.changes.actionFailure?.code, 'nothing-staged')
    assert.equal(result.state.changes.actionFailure?.message, 'There are no changes to commit.')
  })

  it('commits directly when a merge in progress has no diff even with no stale file rows', () => {
    const base = withMessage(readyState([], '/work/a', 'idA', { state: 'merge' }), 'finish merge')
    const result = transitionPanel(base, {
      type: 'changes/commit-requested',
      mode: 'commit',
      nothingMessage: 'none',
    })
    assert.equal(result.state.surfaces.prompt, null)
    assert.equal(result.state.changes.busy?.name, 'commit')
    assert.equal(result.state.changes.actionFailure, null)
    assert.deepEqual(result.state.write.active?.command, {
      kind: 'commit',
      mode: 'commit',
      message: 'finish merge',
      stageAll: false,
      amend: false,
      signoff: false,
    })
  })

  it('does not stage anything for amend when nothing is staged', () => {
    const base = withMessage(readyState([changedEntry]), 'fix')
    const result = transitionPanel(base, {
      type: 'changes/commit-requested',
      mode: 'amend',
      nothingMessage: 'none',
    })
    assert.equal(result.state.surfaces.prompt, null)
    assert.equal(result.state.changes.busy?.name, 'amend')
    assert.deepEqual(result.state.write.active?.command, {
      kind: 'commit',
      mode: 'amend',
      message: 'fix',
      stageAll: false,
      amend: true,
      signoff: false,
    })
  })
})

describe('confirmation acceptance and cancellation', () => {
  it('accepts only the currently open confirmation and rejects a second accept while busy', () => {
    let state = readyState([changedEntry, untrackedEntry])
    state = transitionPanel(state, {
      type: 'changes/confirm-requested',
      confirm: { kind: 'discard', entry: changedEntry },
    }).state
    // A newer prompt replaces the old one; acceptance must only run the new one.
    state = transitionPanel(state, {
      type: 'changes/confirm-requested',
      confirm: { kind: 'discard', entry: untrackedEntry },
    }).state
    const accepted = transitionPanel(state, { type: 'changes/confirm-accepted' })
    assert.equal(accepted.state.changes.busy?.name, 'discard')
    assert.deepEqual(accepted.effects[0], {
      type: 'write-command',
      scope: scopeOf(accepted.state),
      command: {
        kind: 'discard',
        side: 'worktree',
        entries: [{ path: 'src/new-file.ts', untracked: true }],
      },
    })
    assert.equal(accepted.state.write.active?.refreshOnFailure, true)
    const again = transitionPanel(accepted.state, { type: 'changes/confirm-accepted' })
    assert.equal(again.state, accepted.state)
    assert.deepEqual(again.effects, [])
  })

  it('maps every confirmation kind to its write command and policy', () => {
    const cases: Array<{
      readonly confirm: ConfirmState
      readonly command: unknown
      readonly busy: string
      readonly notice: unknown
      readonly graph: boolean
      readonly refreshOnFailure: boolean
    }> = [
      {
        confirm: { kind: 'discardAll', entries: [changedEntry, untrackedEntry] },
        command: {
          kind: 'discard',
          side: 'worktree',
          entries: [
            { path: 'src/changed.ts', untracked: false },
            { path: 'src/new-file.ts', untracked: true },
          ],
        },
        busy: 'discard',
        notice: null,
        graph: false,
        refreshOnFailure: true,
      },
      {
        confirm: { kind: 'commitAll', mode: 'commit-sync' },
        command: {
          kind: 'commit',
          mode: 'commit-sync',
          message: 'message',
          stageAll: true,
          amend: false,
          signoff: false,
        },
        busy: 'commit-sync',
        notice: null,
        graph: true,
        refreshOnFailure: false,
      },
      {
        confirm: { kind: 'undoCommit' },
        command: { kind: 'undo-commit' },
        busy: 'undo-commit',
        notice: { key: 'commit.undoDone' },
        graph: true,
        refreshOnFailure: false,
      },
      {
        confirm: { kind: 'abortMerge' },
        command: { kind: 'merge-abort' },
        busy: 'merge-abort',
        notice: { key: 'commit.abortMergeDone' },
        graph: true,
        refreshOnFailure: false,
      },
      {
        confirm: { kind: 'dropStash', ref: 'stash@{1}' },
        command: { kind: 'stash-drop', ref: 'stash@{1}' },
        busy: 'stash-drop',
        notice: { key: 'stash.dropped', params: { ref: 'stash@{1}' } },
        graph: false,
        refreshOnFailure: false,
      },
      {
        confirm: { kind: 'dropAllStashes', count: 3 },
        command: { kind: 'stash-drop-all' },
        busy: 'stash-drop-all',
        notice: { key: 'stash.droppedAll' },
        graph: false,
        refreshOnFailure: false,
      },
      {
        confirm: { kind: 'deleteTag', tag: 'v1' },
        command: { kind: 'delete-tag', tag: 'v1' },
        busy: 'delete-tag',
        notice: { key: 'scm.deletedTag', params: { name: 'v1' } },
        graph: true,
        refreshOnFailure: false,
      },
      {
        confirm: { kind: 'deleteRemoteBranch', remote: 'origin', branch: 'feature' },
        command: {
          kind: 'delete-remote-branch',
          remote: 'origin',
          branch: 'feature',
        },
        busy: 'delete-remote-branch',
        notice: {
          key: 'scm.deletedRemoteBranch',
          params: { remote: 'origin', branch: 'feature' },
        },
        graph: true,
        refreshOnFailure: false,
      },
    ]
    for (const testCase of cases) {
      let state = withMessage(readyState([changedEntry]), 'message')
      state = transitionPanel(state, {
        type: 'changes/confirm-requested',
        confirm: testCase.confirm,
      }).state
      const result = transitionPanel(state, { type: 'changes/confirm-accepted' })
      assert.equal(result.state.surfaces.prompt, null)
      assert.equal(result.state.changes.busy?.name, testCase.busy)
      assert.deepEqual(result.state.write.active?.command, testCase.command)
      assert.deepEqual(result.state.write.active?.notice, testCase.notice)
      assert.equal(result.state.write.active?.graph, testCase.graph)
      assert.equal(result.state.write.active?.refreshOnFailure, testCase.refreshOnFailure)
      assert.equal(result.effects.length, 1)
      assert.equal(result.effects[0]?.type, 'write-command')
    }
  })

  it('cancelling or closing a discard confirmation runs no write and keeps the state idle', () => {
    const opened = transitionPanel(readyState([changedEntry]), {
      type: 'changes/confirm-requested',
      confirm: { kind: 'discard', entry: changedEntry },
    }).state
    assert.equal(opened.changes.busy, null)
    const cancelled = transitionPanel(opened, {
      type: 'changes/confirm-requested',
      confirm: null,
    })
    assert.equal(cancelled.state.surfaces.prompt, null)
    assert.equal(cancelled.state.changes.busy, null)
    assert.deepEqual(cancelled.effects, [])

    const reopened = transitionPanel(cancelled.state, {
      type: 'changes/confirm-requested',
      confirm: { kind: 'discard', entry: changedEntry },
    }).state
    const escaped = transitionPanel(reopened, {
      type: 'surfaces/event',
      event: { type: 'close-prompt', kind: 'confirm' },
    })
    assert.equal(escaped.state.surfaces.prompt, null)
    assert.equal(escaped.state.changes.busy, null)
    assert.deepEqual(escaped.effects, [])
  })
})

describe('write result transitions', () => {
  it('clears the draft and invalidates a suggestion on commit success before refreshing', () => {
    let state = withMessage(readyState([stagedEntry]), 'feat: commit')
    state = transitionPanel(state, { type: 'changes/suggestion-requested' }).state
    const suggestionId = state.suggestion.active?.requestId
    const started = transitionPanel(state, {
      type: 'changes/commit-requested',
      mode: 'commit',
      nothingMessage: 'none',
    }).state
    const scope = scopeOf(started)
    const result = transitionPanel(started, {
      type: 'changes/write-succeeded',
      operationId: scope.operationId,
      epoch: scope.epoch,
      result: { ok: true, commit: 'abc1234' },
    })
    assert.equal(selectMessage(result.state), '')
    assert.equal(result.state.changes.drafts['/work/a'], '')
    assert.equal(result.state.suggestion.active, null)
    assert.equal(result.state.changes.busy?.name, 'commit')
    assert.deepEqual(result.effects, [
      { type: 'abort-suggestion', requestId: suggestionId },
      {
        type: 'notify',
        notice: 'commit.done',
        params: { hash: 'abc1234' },
        success: true,
      },
      { type: 'refresh-status-after-write', scope },
      { type: 'refresh-history-after-write', scope },
      { type: 'finish-write', scope },
    ])
  })

  it('runs commit-push and commit-sync follow-ups before refreshing and reports follow-up failure', () => {
    const base = withMessage(readyState([stagedEntry]), 'feat: push')
    const started = transitionPanel(base, {
      type: 'changes/commit-requested',
      mode: 'commit-push',
      nothingMessage: 'none',
    })
    const scope = scopeOf(started.state)
    const committed = transitionPanel(started.state, {
      type: 'changes/write-succeeded',
      operationId: scope.operationId,
      epoch: scope.epoch,
      result: { ok: true, commit: 'abc1234' } satisfies CommitResult,
    })
    assert.equal(selectMessage(committed.state), '')
    assert.deepEqual(committed.effects, [
      {
        type: 'notify',
        notice: 'commit.done',
        params: { hash: 'abc1234' },
        success: true,
      },
      { type: 'write-followup', scope, command: 'push' },
    ])
    const pushed = transitionPanel(committed.state, {
      type: 'changes/write-followup-succeeded',
      operationId: scope.operationId,
      epoch: scope.epoch,
    })
    assert.deepEqual(pushed.effects, [
      { type: 'notify', notice: 'remote.pushDone', success: true },
      { type: 'refresh-status-after-write', scope },
      { type: 'refresh-history-after-write', scope },
      { type: 'finish-write', scope },
    ])

    const syncStarted = transitionPanel(withMessage(readyState([stagedEntry]), 'feat: sync'), {
      type: 'changes/commit-requested',
      mode: 'commit-sync',
      nothingMessage: 'none',
    })
    const syncScope = scopeOf(syncStarted.state)
    const syncCommitted = transitionPanel(syncStarted.state, {
      type: 'changes/write-succeeded',
      operationId: syncScope.operationId,
      epoch: syncScope.epoch,
      result: { ok: true, commit: 'def5678' },
    })
    assert.deepEqual(syncCommitted.effects.at(-1), {
      type: 'write-followup',
      scope: syncScope,
      command: 'sync',
    })
    const followUpFailure: Failure = { code: 'git-command-failed', message: 'push rejected' }
    const failed = transitionPanel(syncCommitted.state, {
      type: 'changes/write-followup-failed',
      operationId: syncScope.operationId,
      epoch: syncScope.epoch,
      failure: followUpFailure,
    })
    assert.equal(failed.state.changes.actionFailure, followUpFailure)
    assert.equal(selectMessage(failed.state), '')
    assert.deepEqual(failed.effects, [
      { type: 'refresh-status-after-write', scope: syncScope },
      { type: 'refresh-history-after-write', scope: syncScope },
      { type: 'finish-write', scope: syncScope },
    ])
  })

  it('keeps the draft on commit failure and finishes without refreshing unless policy asks', () => {
    const started = transitionPanel(withMessage(readyState([stagedEntry]), 'feat: keep'), {
      type: 'changes/commit-requested',
      mode: 'commit',
      nothingMessage: 'none',
    })
    const scope = scopeOf(started.state)
    const failure: Failure = { code: 'git-command-failed', message: 'rejected' }
    const failed = transitionPanel(started.state, {
      type: 'changes/write-failed',
      operationId: scope.operationId,
      epoch: scope.epoch,
      failure,
    })
    assert.equal(selectMessage(failed.state), 'feat: keep')
    assert.equal(failed.state.changes.actionFailure, failure)
    assert.deepEqual(failed.effects, [{ type: 'finish-write', scope }])

    const discardOpened = transitionPanel(
      transitionPanel(readyState([changedEntry]), {
        type: 'changes/confirm-requested',
        confirm: { kind: 'discard', entry: changedEntry },
      }).state,
      { type: 'changes/confirm-accepted' },
    )
    const discardScope = scopeOf(discardOpened.state)
    const discardFailed = transitionPanel(discardOpened.state, {
      type: 'changes/write-failed',
      operationId: discardScope.operationId,
      epoch: discardScope.epoch,
      failure,
    })
    assert.equal(discardFailed.state.changes.actionFailure, failure)
    assert.deepEqual(discardFailed.effects, [
      { type: 'refresh-status-after-write', scope: discardScope },
      { type: 'finish-write', scope: discardScope },
    ])
  })

  it('shows notices and graph refreshes for non-commit commands', () => {
    const started = transitionPanel(readyState([untrackedEntry]), {
      type: 'changes/ignore-requested',
      path: 'src/new-file.ts',
      untracked: false,
    })
    const scope = scopeOf(started.state)
    const result = transitionPanel(started.state, {
      type: 'changes/write-succeeded',
      operationId: scope.operationId,
      epoch: scope.epoch,
      result: { ok: true } satisfies OkResult,
    })
    assert.deepEqual(result.effects, [
      {
        type: 'notify',
        notice: 'menu.ignoredTracked',
        params: { path: 'src/new-file.ts' },
        success: true,
      },
      { type: 'refresh-status-after-write', scope },
      { type: 'finish-write', scope },
    ])

    const tagConfirm = transitionPanel(
      transitionPanel(readyState([stagedEntry]), {
        type: 'changes/confirm-requested',
        confirm: { kind: 'deleteTag', tag: 'v1' },
      }).state,
      { type: 'changes/confirm-accepted' },
    )
    const tagScope = scopeOf(tagConfirm.state)
    const tagDone = transitionPanel(tagConfirm.state, {
      type: 'changes/write-succeeded',
      operationId: tagScope.operationId,
      epoch: tagScope.epoch,
      result: { ok: true },
    })
    assert.deepEqual(tagDone.effects, [
      {
        type: 'notify',
        notice: 'scm.deletedTag',
        params: { name: 'v1' },
        success: true,
      },
      { type: 'refresh-status-after-write', scope: tagScope },
      { type: 'refresh-history-after-write', scope: tagScope },
      { type: 'finish-write', scope: tagScope },
    ])
  })

  it('drops stale operation ids, epochs and follow-up results', () => {
    const started = transitionPanel(withMessage(readyState([stagedEntry]), 'feat'), {
      type: 'changes/commit-requested',
      mode: 'commit-push',
      nothingMessage: 'none',
    })
    const scope = scopeOf(started.state)
    const results = [
      transitionPanel(started.state, {
        type: 'changes/write-succeeded',
        operationId: scope.operationId + 1,
        epoch: scope.epoch,
        result: { ok: true, commit: 'old' },
      }),
      transitionPanel(started.state, {
        type: 'changes/write-succeeded',
        operationId: scope.operationId,
        epoch: scope.epoch + 1,
        result: { ok: true, commit: 'old' },
      }),
      transitionPanel(started.state, {
        type: 'changes/write-followup-succeeded',
        operationId: scope.operationId + 1,
        epoch: scope.epoch,
      }),
      transitionPanel(started.state, {
        type: 'changes/write-followup-failed',
        operationId: scope.operationId,
        epoch: scope.epoch + 1,
        failure: { code: 'stale' },
      }),
    ]
    for (const result of results) {
      assert.equal(result.state, started.state)
      assert.deepEqual(result.effects, [])
    }
  })

  it('clears busy and the write plan while replaying a queued repository switch', () => {
    let state = readyState([stagedEntry], '/work/a', 'idA')
    state = transitionPanel(state, {
      type: 'changes/stage-requested',
      entries: [stagedEntry],
    }).state
    const scope = scopeOf(state)
    const rejected = transitionPanel(state, {
      type: 'repository/changed',
      key: '/work/b',
      repoId: 'idB',
    })
    assert.equal(rejected.state, state)

    state = transitionPanel(state, { type: 'discovery/load-started' }).state
    state = transitionPanel(state, {
      type: 'discovery/load-succeeded',
      requestId: state.discovery.requestId,
      value: {
        sessionDirectory: '/work',
        repositories: [
          {
            repoId: 'idB',
            name: 'b',
            root: '/work/b',
            relativePath: 'b',
            containsSession: true,
            kind: 'repository',
          },
        ],
        truncated: false,
      },
    }).state
    assert.equal(state.repository.key, '/work/a')
    assert.deepEqual(state.discovery.pendingSelection, { key: '/work/b', repoId: 'idB' })

    const finished = transitionPanel(state, {
      type: 'changes/operation-finished',
      operationId: scope.operationId,
      epoch: scope.epoch,
    })
    assert.equal(finished.state.changes.busy, null)
    assert.equal(finished.state.write.active, null)
    assert.equal(finished.state.repository.key, '/work/b')
    assert.equal(finished.state.repository.repoId, 'idB')
    assert.equal(
      finished.effects.some((effect) => effect.type === 'invalidate-stale'),
      true,
    )
    const stale = transitionPanel(finished.state, {
      type: 'changes/write-succeeded',
      operationId: scope.operationId,
      epoch: scope.epoch,
      result: { ok: true },
    })
    assert.equal(stale.state, finished.state)
    assert.deepEqual(stale.effects, [])
  })
})

describe('suggestion state and stale answers', () => {
  it('runs one suggestion at a time and fills only while the original draft is unchanged', () => {
    let state = readyState([changedEntry])
    const requested = transitionPanel(state, { type: 'changes/suggestion-requested' })
    state = requested.state
    assert.equal(state.suggestion.active?.requestId, 1)
    assert.equal(state.suggestion.active?.originDraft, '')
    assert.deepEqual(requested.effects, [
      {
        type: 'request-commit-suggestion',
        scope: {
          repoKey: '/work/a',
          repoId: 'idA',
          epoch: 1,
          operationId: null,
        },
        requestId: 1,
      },
    ])
    const duplicate = transitionPanel(state, { type: 'changes/suggestion-requested' })
    assert.equal(duplicate.state, state)
    assert.deepEqual(duplicate.effects, [])

    const succeeded = transitionPanel(state, {
      type: 'changes/suggestion-succeeded',
      repoKey: '/work/a',
      epoch: 1,
      requestId: 1,
      message: 'Generated message',
    })
    assert.equal(selectMessage(succeeded.state), 'Generated message')
    assert.equal(succeeded.state.suggestion.active, null)
    assert.deepEqual(succeeded.effects, [
      {
        type: 'notify',
        notice: 'commit.suggestDone',
        success: true,
        action: {
          labelKey: 'commit.suggestUndo',
          event: {
            type: 'changes/message-undo-requested',
            repoKey: '/work/a',
            expectedMessage: 'Generated message',
            restoreMessage: '',
          },
        },
      },
    ])
    const undone = transitionPanel(succeeded.state, {
      type: 'changes/message-undo-requested',
      repoKey: '/work/a',
      expectedMessage: 'Generated message',
      restoreMessage: '',
    })
    assert.equal(selectMessage(undone.state), '')
  })

  it('discards an answer after typing, empty answers and stale ids, and keeps undo guarded', () => {
    let state = readyState([changedEntry])
    state = transitionPanel(state, { type: 'changes/suggestion-requested' }).state
    state = withMessage(state, 'typed')
    const raced = transitionPanel(state, {
      type: 'changes/suggestion-succeeded',
      repoKey: '/work/a',
      epoch: 1,
      requestId: 1,
      message: 'late answer',
    })
    assert.equal(raced.state.suggestion.active, null)
    assert.equal(selectMessage(raced.state), 'typed')
    assert.deepEqual(raced.effects, [])

    const wrongId = transitionPanel(state, {
      type: 'changes/suggestion-succeeded',
      repoKey: '/work/a',
      epoch: 2,
      requestId: 99,
      message: 'wrong',
    })
    assert.equal(wrongId.state, state)
    assert.deepEqual(wrongId.effects, [])

    const empty = readyState([changedEntry])
    const started = transitionPanel(empty, { type: 'changes/suggestion-requested' }).state
    const settled = transitionPanel(started, {
      type: 'changes/suggestion-succeeded',
      repoKey: '/work/a',
      epoch: 1,
      requestId: 1,
      message: '',
    })
    assert.equal(settled.state.suggestion.active, null)
    assert.equal(selectMessage(settled.state), '')
    assert.deepEqual(settled.effects, [])

    const undoIgnored = transitionPanel(withMessage(succeededState(), 'manual'), {
      type: 'changes/message-undo-requested',
      repoKey: '/work/a',
      expectedMessage: 'generated',
      restoreMessage: 'before',
    })
    assert.equal(selectMessage(undoIgnored.state), 'manual')
  })

  it('maps suggestion failures, drops cancelled ones and resets on repository switch', () => {
    const state = readyState([changedEntry])
    const started = transitionPanel(state, { type: 'changes/suggestion-requested' }).state
    const timedOut = transitionPanel(started, {
      type: 'changes/suggestion-failed',
      repoKey: '/work/a',
      epoch: 1,
      requestId: 1,
      failure: { code: 'timeout', message: 'late' },
    })
    assert.equal(timedOut.state.suggestion.active, null)
    assert.equal(timedOut.state.changes.actionFailure?.code, 'model-timeout')

    const cancelled = transitionPanel(started, {
      type: 'changes/suggestion-failed',
      repoKey: '/work/a',
      epoch: 1,
      requestId: 1,
      failure: { code: 'cancelled', message: 'cancelled' },
    })
    assert.equal(cancelled.state.suggestion.active, null)
    assert.equal(cancelled.state.changes.actionFailure, null)

    const switched = transitionPanel(started, {
      type: 'repository/changed',
      key: '/work/b',
      repoId: 'idB',
    })
    assert.equal(switched.state.suggestion.active, null)
    const stale = transitionPanel(switched.state, {
      type: 'changes/suggestion-succeeded',
      repoKey: '/work/a',
      epoch: 1,
      requestId: 1,
      message: 'late',
    })
    assert.equal(stale.state, switched.state)
    assert.equal(selectMessage(stale.state), '')
  })
})

function succeededState(): PanelState {
  const state = readyState([changedEntry])
  const started = transitionPanel(state, { type: 'changes/suggestion-requested' }).state
  return transitionPanel(started, {
    type: 'changes/suggestion-succeeded',
    repoKey: '/work/a',
    epoch: 1,
    requestId: 1,
    message: 'generated',
  }).state
}

function withBranches(
  state: PanelState,
  branches: readonly BranchInfo[] = [
    { name: 'main', current: true },
    { name: 'feature', current: false },
  ],
  remoteBranches: readonly RemoteBranchInfo[] = [
    { name: 'origin/topic', remote: 'origin', branch: 'topic' },
  ],
): PanelState {
  const started = transitionPanel(state, {
    type: 'branches/load-started',
    repoKey: state.repository.key ?? '',
    epoch: state.repository.epoch,
  }).state
  return transitionPanel(started, {
    type: 'branches/loaded',
    repoKey: started.repository.key ?? '',
    requestId: started.branches.requestId,
    epoch: started.repository.epoch,
    branches,
    remoteBranches,
  }).state
}

function pickerState(state: PanelState): PanelState {
  return transitionPanel(state, {
    type: 'surfaces/event',
    event: { type: 'open-prompt', prompt: { kind: 'picker' } },
  }).state
}

function openReference(
  state: PanelState,
  dialog: CommitMenuDialog,
  invoker: ReferencePrompt['invoker'] = null,
): { readonly state: PanelState; readonly prompt: ReferencePrompt } {
  const prompt: ReferencePrompt = { dialog, invoker, id: Symbol('reference prompt') }
  return {
    state: transitionPanel(state, { type: 'changes/reference-requested', prompt }).state,
    prompt,
  }
}

describe('branch checkout write intents', () => {
  it('acquires the busy lock for menu and picker checkouts with one scoped write effect', () => {
    const base = pickerState(withBranches(readyState([])))
    const menu = transitionPanel(base, {
      type: 'branches/checkout-requested',
      branch: 'feature',
    })
    assert.deepEqual(menu.state.changes.busy, { id: 1, name: 'checkout', epoch: 1 })
    assert.equal(menu.state.surfaces.prompt, null)
    assert.deepEqual(menu.state.write.active?.command, { kind: 'checkout', branch: 'feature' })
    assert.equal(menu.state.write.active?.notice, null)
    assert.equal(menu.state.write.active?.graph, true)
    assert.equal(menu.state.write.active?.branchRefresh, 'reset')
    assert.equal(menu.state.write.active?.referencePromptId, null)
    assert.deepEqual(menu.effects, [
      {
        type: 'write-command',
        scope: scopeOf(menu.state),
        command: { kind: 'checkout', branch: 'feature' },
      },
    ])
    const second = transitionPanel(menu.state, {
      type: 'branches/picker-checkout-requested',
      choice: { kind: 'local', name: 'feature' },
    })
    assert.equal(second.state, menu.state)
    assert.deepEqual(second.effects, [])
  })

  it('closes an open picker or panel menu when a menu checkout starts', () => {
    const withPicker = pickerState(withBranches(readyState([])))
    const menu = transitionPanel(withPicker, {
      type: 'branches/checkout-requested',
      branch: 'feature',
    })
    assert.equal(menu.state.surfaces.prompt, null)
    const withMenu = transitionPanel(withBranches(readyState([])), {
      type: 'surfaces/event',
      event: { type: 'toggle-menu', menu: 'workspace' },
    }).state
    assert.equal(withMenu.surfaces.menu, 'workspace')
    const closed = transitionPanel(withMenu, {
      type: 'branches/checkout-requested',
      branch: 'feature',
    })
    assert.equal(closed.state.surfaces.menu, null)
  })

  it('keeps the picker open, refreshes branches and notices only remote choices', () => {
    const picker = pickerState(withBranches(readyState([])))
    const local = transitionPanel(picker, {
      type: 'branches/picker-checkout-requested',
      choice: { kind: 'local', name: 'feature' },
    })
    assert.equal(local.state.surfaces.prompt, picker.surfaces.prompt)
    assert.equal(local.state.changes.busy?.name, 'checkout')
    assert.equal(local.state.write.active?.branchRefresh, 'reload')
    assert.equal(local.state.write.active?.notice, null)
    assert.equal(local.state.write.active?.graph, true)
    const remote = transitionPanel(picker, {
      type: 'branches/picker-checkout-requested',
      choice: { kind: 'remote', remote: 'origin', branch: 'topic' },
    })
    assert.equal(remote.state.surfaces.prompt, picker.surfaces.prompt)
    assert.equal(remote.state.changes.busy?.name, 'checkout-remote')
    assert.deepEqual(remote.state.write.active?.command, {
      kind: 'checkout-remote',
      remote: 'origin',
      branch: 'topic',
    })
    assert.deepEqual(remote.state.write.active?.notice, {
      key: 'branch.checkedOutRemote',
      params: { name: 'origin/topic' },
    })
    assert.equal(remote.state.write.active?.branchRefresh, 'reload')
    assert.equal(remote.state.write.active?.graph, true)
  })

  it('ignores the current picker branch, invalid names and an absent repository', () => {
    const picker = pickerState(withBranches(readyState([])))
    const current = transitionPanel(picker, {
      type: 'branches/picker-checkout-requested',
      choice: { kind: 'local', name: 'main' },
    })
    assert.equal(current.state, picker)
    assert.deepEqual(current.effects, [])
    const empty = transitionPanel(withBranches(readyState([])), {
      type: 'branches/checkout-requested',
      branch: '',
    })
    assert.equal(empty.state.changes.busy, null)
    assert.deepEqual(empty.effects, [])
    const noRepository = transitionPanel(INITIAL_PANEL_STATE, {
      type: 'branches/checkout-requested',
      branch: 'feature',
    })
    assert.equal(noRepository.state, INITIAL_PANEL_STATE)
    assert.deepEqual(noRepository.effects, [])
  })
})

describe('reference form write intents', () => {
  it('submits branch, tag and deletion forms with trimmed names and reset policy', () => {
    const base = readyState([])
    const branchOpened = openReference(base, {
      kind: 'createBranch',
      oid: 'a'.repeat(40),
      name: '  feature/new  ',
    })
    const branch = transitionPanel(branchOpened.state, {
      type: 'changes/reference-submit-requested',
    })
    assert.equal(branch.state.changes.busy?.name, 'createBranch')
    assert.deepEqual(branch.state.write.active?.command, {
      kind: 'create-branch',
      oid: 'a'.repeat(40),
      name: 'feature/new',
    })
    assert.deepEqual(branch.state.write.active?.notice, {
      key: 'menu.branchCreated',
      params: { name: 'feature/new' },
    })
    assert.equal(branch.state.write.active?.graph, true)
    assert.equal(branch.state.write.active?.branchRefresh, 'reset')
    assert.equal(branch.state.write.active?.referencePromptId, branchOpened.prompt.id)
    assert.equal(branch.state.surfaces.prompt, branchOpened.state.surfaces.prompt)
    assert.deepEqual(branch.effects, [
      {
        type: 'write-command',
        scope: scopeOf(branch.state),
        command: { kind: 'create-branch', oid: 'a'.repeat(40), name: 'feature/new' },
      },
    ])

    const lightOpened = openReference(base, {
      kind: 'createTag',
      oid: 'b'.repeat(40),
      name: ' v1 ',
      message: '   ',
    })
    const light = transitionPanel(lightOpened.state, {
      type: 'changes/reference-submit-requested',
    })
    assert.equal(light.state.changes.busy?.name, 'createTag')
    assert.deepEqual(light.state.write.active?.command, {
      kind: 'create-tag',
      oid: 'b'.repeat(40),
      name: 'v1',
      message: '',
    })
    assert.deepEqual(light.state.write.active?.notice, {
      key: 'menu.tagCreated',
      params: { name: 'v1' },
    })

    const annotatedOpened = openReference(base, {
      kind: 'createTag',
      oid: 'b'.repeat(40),
      name: 'v2',
      message: '  release notes  ',
    })
    const annotated = transitionPanel(annotatedOpened.state, {
      type: 'changes/reference-submit-requested',
    })
    assert.deepEqual(annotated.state.write.active?.command, {
      kind: 'create-tag',
      oid: 'b'.repeat(40),
      name: 'v2',
      message: 'release notes',
    })

    const deleteOpened = openReference(base, { kind: 'deleteBranch', branch: 'old' })
    const deleted = transitionPanel(deleteOpened.state, {
      type: 'changes/reference-submit-requested',
    })
    assert.equal(deleted.state.changes.busy?.name, 'deleteBranch')
    assert.deepEqual(deleted.state.write.active?.command, {
      kind: 'delete-branch',
      branch: 'old',
    })
    assert.deepEqual(deleted.state.write.active?.notice, {
      key: 'menu.branchDeleted',
      params: { name: 'old' },
    })
    assert.equal(deleted.state.write.active?.graph, true)
    assert.equal(deleted.state.write.active?.branchRefresh, 'reset')
    assert.equal(deleted.state.write.active?.referencePromptId, deleteOpened.prompt.id)
  })

  it('rejects empty branch and tag names without starting a write', () => {
    for (const dialog of [
      { kind: 'createBranch', oid: 'a'.repeat(40), name: '   ' } as const,
      { kind: 'createTag', oid: 'a'.repeat(40), name: '   ', message: 'note' } as const,
    ]) {
      const opened = openReference(readyState([]), dialog)
      const result = transitionPanel(opened.state, {
        type: 'changes/reference-submit-requested',
      })
      assert.equal(result.state, opened.state)
      assert.equal(result.state.changes.busy, null)
      assert.deepEqual(result.effects, [])
    }
  })

  it('starts detached checkout with the detached notice and a branch reset', () => {
    const result = transitionPanel(readyState([]), {
      type: 'changes/checkout-detached-requested',
      oid: 'c'.repeat(40),
    })
    assert.equal(result.state.changes.busy?.name, 'checkout')
    assert.deepEqual(result.state.write.active?.command, {
      kind: 'checkout-detached',
      oid: 'c'.repeat(40),
    })
    assert.deepEqual(result.state.write.active?.notice, { key: 'menu.detached' })
    assert.equal(result.state.write.active?.graph, true)
    assert.equal(result.state.write.active?.branchRefresh, 'reset')
    assert.equal(result.state.write.active?.referencePromptId, null)
    assert.deepEqual(result.effects, [
      {
        type: 'write-command',
        scope: scopeOf(result.state),
        command: { kind: 'checkout-detached', oid: 'c'.repeat(40) },
      },
    ])
  })

  it('edits the open form fields while preserving its identity and invoker', () => {
    const invoker = { focus() {} }
    const opened = openReference(
      readyState([]),
      { kind: 'createTag', oid: 'd'.repeat(40), name: '', message: '' },
      invoker,
    )
    const named = transitionPanel(opened.state, {
      type: 'changes/reference-field-set',
      field: 'name',
      value: 'v1',
    })
    const messaged = transitionPanel(named.state, {
      type: 'changes/reference-field-set',
      field: 'message',
      value: 'note',
    })
    assert.deepEqual(messaged.state.surfaces.prompt, {
      kind: 'reference',
      value: {
        ...opened.prompt,
        dialog: { kind: 'createTag', oid: 'd'.repeat(40), name: 'v1', message: 'note' },
      },
    })
    const deleteOpened = openReference(readyState([]), {
      kind: 'deleteBranch',
      branch: 'old',
    })
    const ignored = transitionPanel(deleteOpened.state, {
      type: 'changes/reference-field-set',
      field: 'name',
      value: 'new',
    })
    assert.equal(ignored.state, deleteOpened.state)
  })

  it('closes idle forms without Git and keeps busy forms inert', () => {
    const opened = openReference(readyState([]), {
      kind: 'createBranch',
      oid: 'e'.repeat(40),
      name: 'feature',
    })
    const closed = transitionPanel(opened.state, {
      type: 'changes/reference-close-requested',
    })
    assert.equal(closed.state.surfaces.prompt, null)
    assert.equal(closed.state.changes.busy, null)
    assert.deepEqual(closed.effects, [])

    const submitted = transitionPanel(opened.state, {
      type: 'changes/reference-submit-requested',
    })
    const busy = submitted.state
    const rejected = [
      transitionPanel(busy, { type: 'changes/reference-close-requested' }),
      transitionPanel(busy, {
        type: 'changes/reference-field-set',
        field: 'name',
        value: 'other',
      }),
      transitionPanel(busy, { type: 'changes/reference-submit-requested' }),
      transitionPanel(busy, {
        type: 'surfaces/event',
        event: { type: 'close-prompt', kind: 'reference' },
      }),
      transitionPanel(busy, {
        type: 'surfaces/event',
        event: {
          type: 'update-prompt',
          prompt: {
            kind: 'reference',
            value: {
              ...opened.prompt,
              dialog: { kind: 'createBranch', oid: 'e'.repeat(40), name: 'changed' },
            },
          },
        },
      }),
    ]
    for (const result of rejected) {
      assert.equal(result.state, busy)
      assert.deepEqual(result.effects, [])
    }
  })

  it('closes only the target reference prompt on success and consumes the completion', () => {
    const opened = openReference(readyState([]), {
      kind: 'createBranch',
      oid: 'a'.repeat(40),
      name: 'feature',
    })
    const submitted = transitionPanel(opened.state, {
      type: 'changes/reference-submit-requested',
    })
    const scope = scopeOf(submitted.state)
    const closed = transitionPanel(submitted.state, {
      type: 'changes/write-succeeded',
      operationId: scope.operationId,
      epoch: scope.epoch,
      result: { ok: true },
    })
    assert.equal(closed.state.surfaces.prompt, null)
    assert.equal(closed.state.write.active?.referencePromptId, null)
    assert.equal(closed.state.changes.busy?.name, 'createBranch')
    assert.deepEqual(closed.effects, [
      {
        type: 'notify',
        notice: 'menu.branchCreated',
        params: { name: 'feature' },
        success: true,
      },
      { type: 'refresh-branches-after-write', scope, mode: 'reset' },
      { type: 'refresh-status-after-write', scope },
      { type: 'refresh-history-after-write', scope },
      { type: 'finish-write', scope },
    ])

    const replacement: ReferencePrompt = {
      dialog: { kind: 'createTag', oid: 'b'.repeat(40), name: 'v1', message: '' },
      invoker: null,
      id: Symbol('newer reference prompt'),
    }
    const replaced = {
      ...submitted.state,
      surfaces: {
        ...submitted.state.surfaces,
        prompt: { kind: 'reference' as const, value: replacement },
      },
    }
    const mismatched = transitionPanel(replaced, {
      type: 'changes/write-succeeded',
      operationId: scope.operationId,
      epoch: scope.epoch,
      result: { ok: true },
    })
    assert.deepEqual(mismatched.state.surfaces.prompt, {
      kind: 'reference',
      value: replacement,
    })
    assert.equal(mismatched.state.write.active?.referencePromptId, null)

    const reopened = {
      ...closed.state,
      surfaces: {
        ...closed.state.surfaces,
        prompt: { kind: 'reference' as const, value: replacement },
      },
    }
    const replayed = transitionPanel(reopened, {
      type: 'changes/write-succeeded',
      operationId: scope.operationId,
      epoch: scope.epoch,
      result: { ok: true },
    })
    assert.deepEqual(replayed.state.surfaces.prompt, {
      kind: 'reference',
      value: replacement,
    })
  })

  it('keeps the form and invoker on failure and drops stale results', () => {
    const invoker = { focus() {} }
    const opened = openReference(
      readyState([]),
      { kind: 'createBranch', oid: 'a'.repeat(40), name: 'feature' },
      invoker,
    )
    const submitted = transitionPanel(opened.state, {
      type: 'changes/reference-submit-requested',
    })
    const scope = scopeOf(submitted.state)
    const failure: Failure = { code: 'git-command-failed', message: 'already exists' }
    const failed = transitionPanel(submitted.state, {
      type: 'changes/write-failed',
      operationId: scope.operationId,
      epoch: scope.epoch,
      failure,
    })
    assert.equal(failed.state.surfaces.prompt, submitted.state.surfaces.prompt)
    assert.equal(failed.state.changes.actionFailure, failure)
    assert.deepEqual(failed.effects, [{ type: 'finish-write', scope }])
    const finished = transitionPanel(failed.state, {
      type: 'changes/operation-finished',
      operationId: scope.operationId,
      epoch: scope.epoch,
    })
    assert.equal(finished.state.surfaces.prompt, submitted.state.surfaces.prompt)
    assert.equal(finished.state.changes.busy, null)

    const staleOperation = transitionPanel(submitted.state, {
      type: 'changes/write-succeeded',
      operationId: scope.operationId + 1,
      epoch: scope.epoch,
      result: { ok: true },
    })
    assert.equal(staleOperation.state, submitted.state)
    assert.deepEqual(staleOperation.effects, [])
    const staleEpoch = transitionPanel(submitted.state, {
      type: 'changes/write-succeeded',
      operationId: scope.operationId,
      epoch: scope.epoch + 1,
      result: { ok: true },
    })
    assert.equal(staleEpoch.state, submitted.state)
    assert.deepEqual(staleEpoch.effects, [])

    const started = transitionPanel(readyState([]), {
      type: 'branches/checkout-requested',
      branch: 'feature',
    })
    const checkoutScope = scopeOf(started.state)
    const switchRejected = transitionPanel(started.state, {
      type: 'repository/changed',
      key: '/work/b',
      repoId: 'idB',
    })
    assert.equal(switchRejected.state, started.state)
    const checkoutFinished = transitionPanel(started.state, {
      type: 'changes/operation-finished',
      operationId: checkoutScope.operationId,
      epoch: checkoutScope.epoch,
    })
    const switched = transitionPanel(checkoutFinished.state, {
      type: 'repository/changed',
      key: '/work/b',
      repoId: 'idB',
    })
    assert.equal(switched.state.repository.key, '/work/b')
    const late = transitionPanel(switched.state, {
      type: 'changes/write-succeeded',
      operationId: checkoutScope.operationId,
      epoch: checkoutScope.epoch,
      result: { ok: true },
    })
    assert.equal(late.state, switched.state)
    assert.deepEqual(late.effects, [])
  })
})

describe('write runtime execution and scope', () => {
  interface RuntimeFixture {
    readonly runtime: ReturnType<typeof createPanelRuntime>
    readonly calls: Array<{ readonly op: string; readonly payload?: Record<string, unknown> }>
    readonly notices: Array<{
      readonly text: string
      readonly success?: boolean
      readonly action?: ToastAction
    }>
    setHandler(handler: (op: string, payload?: Record<string, unknown>) => Promise<unknown>): void
  }

  function createFixture(initialState: PanelState = readyState([changedEntry])): RuntimeFixture {
    const calls: Array<{ readonly op: string; readonly payload?: Record<string, unknown> }> = []
    const notices: Array<{
      readonly text: string
      readonly success?: boolean
      readonly action?: ToastAction
    }> = []
    let handler: (op: string, payload?: Record<string, unknown>) => Promise<unknown> = (op) => {
      if (op === 'status') return Promise.resolve(statusOf('/work/a'))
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

  it('runs one stage write under the lock, awaits status, and preserves Promise results', async () => {
    const fixture = createFixture(readyState([stagedEntry, changedEntry]))
    const pending = deferred<OkResult>()
    fixture.setHandler((op) => {
      if (op === 'stage') return pending.promise
      if (op === 'status') return Promise.resolve(statusOf('/work/a'))
      return Promise.resolve({ ok: true })
    })
    const first = fixture.runtime.writes.request({
      type: 'changes/stage-requested',
      entries: [changedEntry],
    })
    assert.equal(fixture.runtime.store.getState().changes.busy?.name, 'stage')
    const second = fixture.runtime.writes.request({
      type: 'changes/stage-requested',
      entries: [changedEntry],
    })
    assert.equal(await second, undefined)
    assert.equal(fixture.calls.filter((call) => call.op === 'stage').length, 1)
    pending.resolve({ ok: true })
    assert.deepEqual(await first, { ok: true })
    assert.equal(fixture.runtime.store.getState().changes.busy, null)
    assert.deepEqual(
      fixture.calls.map((call) => call.op),
      ['stage', 'status'],
    )
    assert.deepEqual(fixture.calls[0]?.payload, {
      entries: [{ path: 'src/changed.ts' }],
      repoId: 'idA',
    })
  })

  it('runs conflict resolution and merge abort through their Host operations', async () => {
    const merging = readyState([conflictEntry], '/work/a', 'idA', { state: 'merge' })
    const fixture = createFixture(merging)
    fixture.setHandler((op) => {
      if (op === 'status') return Promise.resolve(statusOf('/work/a'))
      if (op === 'history') return Promise.resolve(historyResult())
      return Promise.resolve({ ok: true })
    })
    assert.deepEqual(
      await fixture.runtime.writes.request({
        type: 'changes/resolve-conflict-requested',
        path: 'conflict.txt',
        resolution: 'theirs',
      }),
      { ok: true },
    )
    assert.deepEqual(fixture.calls[0], {
      op: 'resolve-conflict',
      payload: { path: 'conflict.txt', resolution: 'theirs', repoId: 'idA' },
    })
    assert.equal(fixture.notices.at(-1)?.text, 'conflict.resolvedTheirs')
    assert.equal(fixture.notices.at(-1)?.success, true)

    const opened = transitionPanel(merging, {
      type: 'changes/confirm-requested',
      confirm: { kind: 'abortMerge' },
    }).state
    const abortFixture = createFixture(opened)
    abortFixture.setHandler((op) => {
      if (op === 'status') return Promise.resolve(statusOf('/work/a', [], { state: 'idle' }))
      if (op === 'history') return Promise.resolve(historyResult())
      return Promise.resolve({ ok: true })
    })
    assert.deepEqual(
      await abortFixture.runtime.writes.request({ type: 'changes/confirm-accepted' }),
      { ok: true },
    )
    assert.deepEqual(abortFixture.calls[0], {
      op: 'merge-abort',
      payload: { repoId: 'idA' },
    })
    assert.equal(abortFixture.notices.at(-1)?.text, 'commit.abortMergeDone')
    assert.equal(abortFixture.notices.at(-1)?.success, true)
  })

  it('returns undefined and records actionFailure when a write fails without refreshOnFailure', async () => {
    const fixture = createFixture(readyState([changedEntry]))
    fixture.setHandler((op) => {
      if (op === 'stage') return Promise.reject(makeFailure('git-command-failed', 'nope'))
      if (op === 'status') return Promise.resolve(statusOf('/work/a'))
      return Promise.resolve({ ok: true })
    })
    const result = await fixture.runtime.writes.request({
      type: 'changes/stage-requested',
      entries: [changedEntry],
    })
    assert.equal(result, undefined)
    assert.equal(fixture.runtime.store.getState().changes.actionFailure?.code, 'git-command-failed')
    assert.equal(fixture.runtime.store.getState().changes.busy, null)
    assert.deepEqual(
      fixture.calls.map((call) => call.op),
      ['stage'],
    )
  })

  it('shows ignore notices with translated params', async () => {
    const fixture = createFixture(readyState([untrackedEntry]))
    const result = await fixture.runtime.writes.request({
      type: 'changes/ignore-requested',
      path: 'src/new-file.ts',
      untracked: true,
    })
    assert.deepEqual(result, { ok: true })
    assert.equal(fixture.notices[0]?.text, 'menu.ignored:{"path":"src/new-file.ts"}')
    assert.equal(fixture.notices[0]?.success, true)
    const ops = fixture.calls.map((call) => call.op)
    assert.deepEqual(ops.slice(0, 2), ['ignore', 'status'])
  })

  it('runs commit, push follow-up and refreshes in order before releasing the lock', async () => {
    const fixture = createFixture(withMessage(readyState([stagedEntry]), 'feat: push'))
    const push = deferred<OkResult>()
    fixture.setHandler((op) => {
      if (op === 'commit') return Promise.resolve({ ok: true, commit: 'abc1234' })
      if (op === 'push') return push.promise
      if (op === 'status') return Promise.resolve(statusOf('/work/a'))
      if (op === 'history') return Promise.resolve(historyResult())
      return Promise.resolve({ ok: true })
    })
    const operation = fixture.runtime.writes.request({
      type: 'changes/commit-requested',
      mode: 'commit-push',
      nothingMessage: 'none',
    })
    await flush()
    assert.equal(fixture.runtime.store.getState().changes.busy?.name, 'commit-push')
    assert.equal(selectMessage(fixture.runtime.store.getState()), '')
    assert.deepEqual(
      fixture.calls.map((call) => call.op),
      ['commit', 'push'],
    )
    push.resolve({ ok: true })
    assert.deepEqual(await operation, { ok: true, commit: 'abc1234' })
    assert.equal(fixture.runtime.store.getState().changes.busy, null)
    assert.deepEqual(
      fixture.calls.map((call) => call.op),
      ['commit', 'push', 'status', 'history'],
    )
    assert.equal(
      fixture.notices.some((notice) => notice.text.startsWith('commit.done')),
      true,
    )
    assert.equal(
      fixture.notices.some((notice) => notice.text === 'remote.pushDone'),
      true,
    )
  })

  it('records follow-up push failure after a successful commit and still refreshes', async () => {
    const fixture = createFixture(withMessage(readyState([stagedEntry]), 'feat: push'))
    fixture.setHandler((op) => {
      if (op === 'commit') return Promise.resolve({ ok: true, commit: 'abc1234' })
      if (op === 'push') return Promise.reject(makeFailure('remote-timeout', 'timed out'))
      if (op === 'status') return Promise.resolve(statusOf('/work/a'))
      if (op === 'history') return Promise.resolve(historyResult())
      return Promise.resolve({ ok: true })
    })
    const result = await fixture.runtime.writes.request({
      type: 'changes/commit-requested',
      mode: 'commit-push',
      nothingMessage: 'none',
    })
    assert.deepEqual(result, { ok: true, commit: 'abc1234' })
    assert.equal(fixture.runtime.store.getState().changes.actionFailure?.code, 'remote-timeout')
    assert.equal(fixture.runtime.store.getState().changes.busy, null)
    assert.deepEqual(
      fixture.calls.map((call) => call.op),
      ['commit', 'push', 'status', 'history'],
    )
  })

  it('preserves commit failure draft and does not clear suggestion', async () => {
    const fixture = createFixture(withMessage(readyState([stagedEntry]), 'feat: keep'))
    fixture.setHandler((op) => {
      if (op === 'commit') return Promise.reject(makeFailure('nothing-staged', 'nothing'))
      if (op === 'status') return Promise.resolve(statusOf('/work/a'))
      return Promise.resolve({ ok: true })
    })
    const result = await fixture.runtime.writes.request({
      type: 'changes/commit-requested',
      mode: 'commit',
      nothingMessage: 'none',
    })
    assert.equal(result, undefined)
    assert.equal(selectMessage(fixture.runtime.store.getState()), 'feat: keep')
    assert.equal(fixture.runtime.store.getState().changes.actionFailure?.code, 'nothing-staged')
    assert.equal(fixture.runtime.store.getState().changes.busy, null)
    assert.deepEqual(
      fixture.calls.map((call) => call.op),
      ['commit'],
    )
  })

  it('refreshes status after a failed discard confirmation', async () => {
    const fixture = createFixture(readyState([changedEntry]))
    fixture.runtime.store.dispatch({
      type: 'changes/confirm-requested',
      confirm: { kind: 'discard', entry: changedEntry },
    })
    fixture.setHandler((op) => {
      if (op === 'discard') return Promise.reject(makeFailure('discard-partial', 'partial'))
      if (op === 'status') return Promise.resolve(statusOf('/work/a'))
      return Promise.resolve({ ok: true })
    })
    const pending = fixture.runtime.writes.request({ type: 'changes/confirm-accepted' })
    assert.equal(fixture.runtime.store.getState().changes.busy?.name, 'discard')
    assert.equal(await pending, undefined)
    assert.equal(fixture.runtime.store.getState().changes.actionFailure?.code, 'discard-partial')
    assert.equal(fixture.runtime.store.getState().changes.busy, null)
    assert.deepEqual(
      fixture.calls.map((call) => call.op),
      ['discard', 'status'],
    )
  })

  it('drops a stale suggestion answer after typing and switches, and aborts on commit', async () => {
    const fixture = createFixture(readyState([changedEntry]))
    const suggestion = deferred<{ message: string }>()
    fixture.setHandler((op) => {
      if (op === 'generate-commit-message') return suggestion.promise
      if (op === 'status') return Promise.resolve(statusOf('/work/a'))
      return Promise.resolve({ ok: true })
    })
    await fixture.runtime.writes.request({ type: 'changes/suggestion-requested' })
    assert.equal(fixture.runtime.store.getState().suggestion.active?.requestId, 1)
    fixture.runtime.store.dispatch({ type: 'changes/message-set', text: 'typed' })
    suggestion.resolve({ message: 'late' })
    await flush()
    assert.equal(selectMessage(fixture.runtime.store.getState()), 'typed')
    assert.equal(fixture.runtime.store.getState().suggestion.active, null)
    assert.equal(fixture.notices.length, 0)

    const second = createFixture(readyState([changedEntry]))
    const oldSuggestion = deferred<{ message: string }>()
    second.setHandler((op) => {
      if (op === 'generate-commit-message') return oldSuggestion.promise
      if (op === 'status') return Promise.resolve(statusOf('/work/a'))
      return Promise.resolve({ ok: true })
    })
    await second.runtime.writes.request({ type: 'changes/suggestion-requested' })
    second.runtime.store.dispatch({ type: 'repository/changed', key: '/work/b', repoId: 'idB' })
    assert.equal(second.runtime.store.getState().suggestion.active, null)
    oldSuggestion.resolve({ message: 'stale' })
    await flush()
    assert.equal(selectMessage(second.runtime.store.getState()), '')
    assert.equal(second.runtime.store.getState().suggestion.active, null)
    assert.equal(second.notices.length, 0)

    const third = createFixture(withMessage(readyState([stagedEntry, changedEntry]), 'feat: clear'))
    const running = deferred<{ message: string }>()
    third.setHandler((op) => {
      if (op === 'generate-commit-message') return running.promise
      if (op === 'commit') return Promise.resolve({ ok: true, commit: 'abc' })
      if (op === 'status') return Promise.resolve(statusOf('/work/a'))
      if (op === 'history') return Promise.resolve(historyResult())
      return Promise.resolve({ ok: true })
    })
    await third.runtime.writes.request({ type: 'changes/suggestion-requested' })
    await third.runtime.writes.request({
      type: 'changes/commit-requested',
      mode: 'commit',
      nothingMessage: 'none',
    })
    assert.equal(selectMessage(third.runtime.store.getState()), '')
    assert.equal(third.runtime.store.getState().suggestion.active, null)
    running.resolve({ message: 'stale after commit' })
    await flush()
    assert.equal(selectMessage(third.runtime.store.getState()), '')
    assert.equal(
      third.notices.some((notice) => notice.text === 'commit.suggestDone'),
      false,
    )
  })

  it('runs branch checkouts under the lock and refreshes branches before status and history', async () => {
    const fixture = createFixture(pickerState(withBranches(readyState([]))))
    const order: string[] = []
    const before = fixture.runtime.store.getState().branches
    fixture.setHandler((op) => {
      order.push(op)
      if (op === 'checkout') return Promise.resolve({ ok: true, branch: 'feature' })
      if (op === 'status') return Promise.resolve(statusOf('/work/a'))
      if (op === 'history') return Promise.resolve(historyResult())
      return Promise.resolve({ ok: true })
    })
    const result = await fixture.runtime.writes.request({
      type: 'branches/checkout-requested',
      branch: 'feature',
    })
    assert.deepEqual(result, { ok: true, branch: 'feature' })
    assert.deepEqual(order, ['checkout', 'status', 'history'])
    assert.deepEqual(fixture.calls[0]?.payload, { branch: 'feature', repoId: 'idA' })
    assert.deepEqual(fixture.runtime.store.getState().branches, {
      branches: null,
      remoteBranches: null,
      loading: false,
      failure: null,
      requestId: before.requestId + 1,
    })
    assert.equal(fixture.runtime.store.getState().changes.busy, null)
    assert.equal(fixture.runtime.store.getState().surfaces.prompt, null)
    assert.equal(fixture.notices.length, 0)
  })

  it('notices picker remote checkout, reloads branches and keeps the picker open', async () => {
    const fixture = createFixture(pickerState(withBranches(readyState([]))))
    const reloaded = [
      { name: 'main', current: false },
      { name: 'topic', current: true },
    ]
    fixture.setHandler((op) => {
      if (op === 'checkout-remote') return Promise.resolve({ ok: true, branch: 'topic' })
      if (op === 'branches') {
        return Promise.resolve({
          branches: reloaded,
          remoteBranches: [{ name: 'origin/topic', remote: 'origin', branch: 'topic' }],
        })
      }
      if (op === 'status') return Promise.resolve(statusOf('/work/a'))
      if (op === 'history') return Promise.resolve(historyResult())
      return Promise.resolve({ ok: true })
    })
    const result = await fixture.runtime.writes.request({
      type: 'branches/picker-checkout-requested',
      choice: { kind: 'remote', remote: 'origin', branch: 'topic' },
    })
    assert.deepEqual(result, { ok: true, branch: 'topic' })
    assert.deepEqual(
      fixture.calls.map((call) => call.op),
      ['checkout-remote', 'branches', 'status', 'history'],
    )
    assert.deepEqual(fixture.calls[0]?.payload, {
      remote: 'origin',
      branch: 'topic',
      repoId: 'idA',
    })
    assert.deepEqual(fixture.runtime.store.getState().branches.branches, reloaded)
    assert.equal(fixture.runtime.store.getState().branches.loading, false)
    assert.equal(fixture.runtime.store.getState().surfaces.prompt?.kind, 'picker')
    assert.equal(fixture.notices[0]?.text, 'branch.checkedOutRemote:{"name":"origin/topic"}')
    assert.equal(fixture.notices[0]?.success, true)
  })

  it('keeps the picker open and records a branch reload failure after picker checkout', async () => {
    const fixture = createFixture(pickerState(withBranches(readyState([]))))
    const cached = fixture.runtime.store.getState().branches.branches
    fixture.setHandler((op) => {
      if (op === 'checkout-remote') return Promise.resolve({ ok: true, branch: 'topic' })
      if (op === 'branches') {
        return Promise.reject(makeFailure('git-command-failed', 'branches failed'))
      }
      if (op === 'status') return Promise.resolve(statusOf('/work/a'))
      if (op === 'history') return Promise.resolve(historyResult())
      return Promise.resolve({ ok: true })
    })
    const result = await fixture.runtime.writes.request({
      type: 'branches/picker-checkout-requested',
      choice: { kind: 'remote', remote: 'origin', branch: 'topic' },
    })
    assert.deepEqual(result, { ok: true, branch: 'topic' })
    assert.deepEqual(
      fixture.calls.map((call) => call.op),
      ['checkout-remote', 'branches', 'status', 'history'],
    )
    const state = fixture.runtime.store.getState()
    assert.equal(state.surfaces.prompt?.kind, 'picker')
    assert.equal(state.branches.loading, false)
    assert.equal(state.branches.failure?.code, 'git-command-failed')
    assert.equal(state.branches.branches, cached)
    assert.equal(state.changes.busy, null)
    assert.equal(fixture.notices[0]?.text, 'branch.checkedOutRemote:{"name":"origin/topic"}')
    assert.equal(fixture.notices[0]?.success, true)
  })

  it('keeps branches unchanged and the picker open when picker checkout fails', async () => {
    const fixture = createFixture(pickerState(withBranches(readyState([]))))
    const before = fixture.runtime.store.getState().branches
    fixture.setHandler((op) => {
      if (op === 'checkout-remote') {
        return Promise.reject(makeFailure('git-command-failed', 'cannot checkout'))
      }
      return Promise.resolve({ ok: true })
    })
    const result = await fixture.runtime.writes.request({
      type: 'branches/picker-checkout-requested',
      choice: { kind: 'remote', remote: 'origin', branch: 'topic' },
    })
    assert.equal(result, undefined)
    assert.deepEqual(
      fixture.calls.map((call) => call.op),
      ['checkout-remote'],
    )
    const state = fixture.runtime.store.getState()
    assert.equal(state.branches, before)
    assert.equal(state.surfaces.prompt?.kind, 'picker')
    assert.equal(state.changes.actionFailure?.code, 'git-command-failed')
    assert.equal(state.changes.busy, null)
    assert.equal(fixture.notices.length, 0)
  })

  it('does not refresh branches after the runtime is disposed during a write', async () => {
    const fixture = createFixture(pickerState(withBranches(readyState([]))))
    const pending = deferred<{ ok: boolean }>()
    const before = fixture.runtime.store.getState().branches
    fixture.setHandler((op) => {
      if (op === 'checkout-remote') return pending.promise
      return Promise.resolve({ ok: true })
    })
    const request = fixture.runtime.writes.request({
      type: 'branches/picker-checkout-requested',
      choice: { kind: 'remote', remote: 'origin', branch: 'topic' },
    })
    await flush()
    assert.deepEqual(
      fixture.calls.map((call) => call.op),
      ['checkout-remote'],
    )
    fixture.runtime.dispose()
    pending.resolve({ ok: true })
    assert.deepEqual(await request, { ok: true })
    assert.deepEqual(
      fixture.calls.map((call) => call.op),
      ['checkout-remote'],
    )
    assert.equal(fixture.runtime.store.getState().branches, before)
  })

  it('runs detached checkout with its notice and branch reset', async () => {
    const fixture = createFixture(withBranches(readyState([])))
    const before = fixture.runtime.store.getState().branches
    fixture.setHandler((op) => {
      if (op === 'checkout-detached') return Promise.resolve({ ok: true })
      if (op === 'status') return Promise.resolve(statusOf('/work/a'))
      if (op === 'history') return Promise.resolve(historyResult())
      return Promise.resolve({ ok: true })
    })
    const result = await fixture.runtime.writes.request({
      type: 'changes/checkout-detached-requested',
      oid: 'c'.repeat(40),
    })
    assert.deepEqual(result, { ok: true })
    assert.deepEqual(
      fixture.calls.map((call) => call.op),
      ['checkout-detached', 'status', 'history'],
    )
    assert.deepEqual(fixture.calls[0]?.payload, { oid: 'c'.repeat(40), repoId: 'idA' })
    assert.deepEqual(fixture.runtime.store.getState().branches, {
      branches: null,
      remoteBranches: null,
      loading: false,
      failure: null,
      requestId: before.requestId + 1,
    })
    assert.equal(fixture.notices[0]?.text, 'menu.detached')
    assert.equal(fixture.notices[0]?.success, true)
  })

  it('runs reference writes, closes the prompt on success and keeps it on failure', async () => {
    const opened = openReference(readyState([]), {
      kind: 'createTag',
      oid: 'a'.repeat(40),
      name: ' v1 ',
      message: '  note  ',
    })
    const fixture = createFixture(opened.state)
    const order: string[] = []
    fixture.setHandler((op) => {
      order.push(op)
      if (op === 'create-tag') return Promise.resolve({ ok: true })
      if (op === 'status') return Promise.resolve(statusOf('/work/a'))
      if (op === 'history') return Promise.resolve(historyResult())
      return Promise.resolve({ ok: true })
    })
    const result = await fixture.runtime.writes.request({
      type: 'changes/reference-submit-requested',
    })
    assert.deepEqual(result, { ok: true })
    assert.deepEqual(order, ['create-tag', 'status', 'history'])
    assert.deepEqual(fixture.calls[0]?.payload, {
      oid: 'a'.repeat(40),
      name: 'v1',
      message: 'note',
      repoId: 'idA',
    })
    assert.equal(fixture.runtime.store.getState().surfaces.prompt, null)
    assert.equal(fixture.runtime.store.getState().changes.busy, null)
    assert.equal(fixture.notices[0]?.text, 'menu.tagCreated:{"name":"v1"}')
    assert.equal(fixture.notices[0]?.success, true)

    const failedOpened = openReference(readyState([]), {
      kind: 'createBranch',
      oid: 'b'.repeat(40),
      name: 'feature',
    })
    const failedFixture = createFixture(failedOpened.state)
    const failedBranches = failedFixture.runtime.store.getState().branches
    failedFixture.setHandler((op) => {
      if (op === 'create-branch') {
        return Promise.reject(makeFailure('git-command-failed', 'already exists'))
      }
      return Promise.resolve({ ok: true })
    })
    const failed = await failedFixture.runtime.writes.request({
      type: 'changes/reference-submit-requested',
    })
    assert.equal(failed, undefined)
    assert.equal(
      failedFixture.runtime.store.getState().surfaces.prompt,
      failedOpened.state.surfaces.prompt,
    )
    assert.equal(
      failedFixture.runtime.store.getState().changes.actionFailure?.code,
      'git-command-failed',
    )
    assert.equal(failedFixture.runtime.store.getState().changes.busy, null)
    assert.equal(failedFixture.runtime.store.getState().branches, failedBranches)
    assert.deepEqual(
      failedFixture.calls.map((call) => call.op),
      ['create-branch'],
    )
    assert.equal(failedFixture.notices.length, 0)
  })

  it('drops result events dispatched for an old repository scope', async () => {
    const fixture = createFixture(readyState([changedEntry]))
    const oldScope = {
      repoKey: '/work/a',
      repoId: 'idA',
      epoch: 1,
      operationId: null,
    }
    fixture.runtime.store.dispatch({
      type: 'repository/changed',
      key: '/work/b',
      repoId: 'idB',
    })
    assert.equal(
      fixture.runtime.dispatchResult(oldScope, { type: 'changes/message-set', text: 'kept' }),
      false,
    )
    assert.equal(selectMessage(fixture.runtime.store.getState()), '')
    assert.equal(fixture.runtime.store.getState().changes.busy, null)
  })
})
