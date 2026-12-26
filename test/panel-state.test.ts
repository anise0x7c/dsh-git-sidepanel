import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { resolveMenuActions } from '../src/client/menu/actions.ts'
import { createCommandBus } from '../src/client/menu/bus.ts'
import type { PanelState } from '../src/client/panel/panel-model.ts'
import {
  canAcceptConfirm,
  canStartWrite,
  INITIAL_PANEL_STATE,
  selectMessage,
  transitionPanel,
} from '../src/client/panel/panel-model.ts'
import { createPanelRuntime } from '../src/client/panel/panel-runtime.ts'
import { createPanelStore } from '../src/client/panel/panel-store.ts'
import type {
  BranchInfo,
  ChangeEntry,
  CommitFileRow,
  CommitSummary,
  RemoteBranchInfo,
} from '../src/client/types/domain.ts'

const entry: ChangeEntry = {
  kind: 'ordinary',
  x: 'M',
  y: '.',
  path: 'src/a.ts',
  conflict: false,
  untracked: false,
}

const commit: CommitSummary = {
  oid: 'abc123',
  shortOid: 'abc123',
  author: 'A',
  authoredAt: 1,
  refs: '',
  parents: [],
  subject: 'subject',
}

const branch: BranchInfo = { name: 'main', current: true }
const remoteBranch: RemoteBranchInfo = { name: 'origin/main', remote: 'origin', branch: 'main' }
const file: CommitFileRow = { path: 'src/a.ts', letter: 'M', kind: 'commit' }

function stateWith(overrides: Partial<PanelState>): PanelState {
  return { ...INITIAL_PANEL_STATE, ...overrides }
}

describe('repository switch', () => {
  it('clears transient state atomically and keeps drafts per repository', () => {
    const initial = stateWith({
      repository: { key: 'A', repoId: 'idA', epoch: 3 },
      surfaces: {
        menu: 'remote',
        prompt: { kind: 'confirm', value: { kind: 'discard', entry } },
        card: { kind: 'details', commit },
        channel: 'commit',
        remoteIntent: Symbol('intent'),
      },
      changes: {
        busy: null,
        lastOperationId: 5,
        drafts: { A: 'draftA', B: 'draftB' },
        actionFailure: { code: 'old' },
      },
      expansion: {
        expanded: new Map([
          [
            'abc123',
            { loading: false, failure: null, files: [file], truncated: false, requestId: 2 },
          ],
        ]),
        nextRequestId: 2,
      },
      branches: {
        branches: [branch],
        remoteBranches: [remoteBranch],
        loading: false,
        failure: null,
        requestId: 4,
      },
      changeView: {
        collapsedFolders: {
          merge: new Set(),
          staged: new Set(['src']),
          changes: new Set(),
        },
      },
    })
    const result = transitionPanel(initial, {
      type: 'repository/changed',
      key: 'B',
      repoId: 'idB',
    })
    const next = result.state
    assert.deepEqual(next.repository, { key: 'B', repoId: 'idB', epoch: 4 })
    assert.deepEqual(next.surfaces, {
      menu: null,
      prompt: null,
      card: null,
      channel: 'commit',
      remoteIntent: null,
    })
    assert.equal(next.changes.busy, null)
    assert.equal(next.changes.actionFailure, null)
    assert.equal(selectMessage(next), 'draftB')
    assert.equal(next.changes.drafts.A, 'draftA')
    assert.equal(next.changes.drafts.B, 'draftB')
    assert.equal(next.changes.lastOperationId, 5)
    assert.equal(next.expansion.expanded.size, 0)
    assert.equal(next.expansion.nextRequestId, 2)
    assert.equal(next.branches.branches, null)
    assert.equal(next.branches.remoteBranches, null)
    assert.equal(next.branches.failure, null)
    assert.equal(next.branches.loading, false)
    assert.equal(next.branches.requestId, 5)
    assert.equal(next.changeView.collapsedFolders.staged.size, 0)
    assert.deepEqual(
      result.effects.map((effect) => effect.type),
      ['invalidate-stale', 'cancel-all-commit-expansions'],
    )
    assert.equal(result.effects[0]?.type, 'invalidate-stale')
    assert.deepEqual(result.effects[0]?.scope, {
      repoKey: 'B',
      repoId: 'idB',
      epoch: 4,
      operationId: null,
    })

    const back = transitionPanel(next, { type: 'repository/changed', key: 'A', repoId: 'idA' })
    assert.equal(selectMessage(back.state), 'draftA')
  })

  it('keeps the picker prompt and output card on a switch', () => {
    const initial = stateWith({
      repository: { key: 'A', repoId: 'idA', epoch: 1 },
      surfaces: {
        menu: 'repository',
        prompt: { kind: 'picker' },
        card: { kind: 'output' },
        channel: 'plugin',
        remoteIntent: null,
      },
    })
    const next = transitionPanel(initial, {
      type: 'repository/changed',
      key: 'B',
      repoId: 'idB',
    }).state
    assert.deepEqual(next.surfaces.prompt, { kind: 'picker' })
    assert.deepEqual(next.surfaces.card, { kind: 'output' })
    assert.equal(next.surfaces.menu, null)
    assert.equal(next.surfaces.channel, 'plugin')
  })

  it('rejects a key switch while a write holds the busy lock', () => {
    const initial = stateWith({
      repository: { key: 'A', repoId: 'idA', epoch: 1 },
      changes: {
        busy: { id: 1, name: 'stage', epoch: 1 },
        lastOperationId: 1,
        drafts: { A: 'draftA' },
        actionFailure: null,
      },
    })
    const result = transitionPanel(initial, {
      type: 'repository/changed',
      key: 'B',
      repoId: 'idB',
    })
    assert.equal(result.state, initial)
    assert.equal(result.effects.length, 0)
  })

  it('refreshes repoId for the same root without clearing state or advancing epoch', () => {
    const initial = stateWith({
      repository: { key: 'A', repoId: 'idA', epoch: 2 },
      surfaces: {
        menu: null,
        prompt: { kind: 'confirm', value: { kind: 'discard', entry } },
        card: { kind: 'details', commit },
        channel: 'git',
        remoteIntent: null,
      },
      changes: {
        busy: null,
        lastOperationId: 1,
        drafts: { A: 'draftA' },
        actionFailure: null,
      },
      expansion: {
        expanded: new Map([
          ['abc123', { loading: false, failure: null, files: [], truncated: false, requestId: 1 }],
        ]),
        nextRequestId: 1,
      },
      branches: {
        branches: [branch],
        remoteBranches: [remoteBranch],
        loading: false,
        failure: null,
        requestId: 1,
      },
      changeView: {
        collapsedFolders: { merge: new Set(), staged: new Set(['src']), changes: new Set() },
      },
    })
    const result = transitionPanel(initial, {
      type: 'repository/changed',
      key: 'A',
      repoId: 'idA2',
    })
    assert.deepEqual(result.state.repository, { key: 'A', repoId: 'idA2', epoch: 2 })
    assert.equal(result.state.surfaces, initial.surfaces)
    assert.equal(result.state.changes, initial.changes)
    assert.equal(result.state.expansion, initial.expansion)
    assert.equal(result.state.branches, initial.branches)
    assert.equal(result.state.changeView, initial.changeView)
    assert.equal(result.effects.length, 0)
  })
})

describe('merge conflict actions', () => {
  it('offers no generic stage, unstage or discard on conflict rows or the merge group', () => {
    const bus = createCommandBus()
    const t = (key: string): string => key
    const notify = (): void => {}
    const fileActions = resolveMenuActions(
      { sessionId: 's', kind: 'file', section: 'merge', path: 'conflict.txt' },
      t,
      notify,
      bus,
    )
    const ids = fileActions.map((action) => action.id)
    assert.ok(ids.includes('open'))
    assert.ok(ids.includes('ignore'))
    assert.ok(ids.includes('resolve-ours'))
    assert.ok(ids.includes('resolve-theirs'))
    assert.ok(ids.includes('mark-resolved'))
    for (const id of ['stage', 'unstage', 'discard']) {
      assert.equal(ids.includes(id), false)
    }
    const emitted: unknown[] = []
    bus.subscribe((command) => emitted.push(command))
    fileActions.find((action) => action.id === 'resolve-theirs')?.run?.()
    assert.deepEqual(emitted, [
      {
        sessionId: 's',
        panelId: undefined,
        type: 'resolveConflict',
        path: 'conflict.txt',
        resolution: 'theirs',
      },
    ])
    const sectionActions = resolveMenuActions(
      { sessionId: 's', kind: 'section', section: 'merge' },
      t,
      notify,
      bus,
    )
    assert.deepEqual(sectionActions, [])
  })
})

describe('single write lock', () => {
  it('takes the lock atomically and ignores a second start', () => {
    const store = createPanelStore()
    store.dispatch({ type: 'changes/operation-start', name: 'stage' })
    const first = store.getState().changes.busy
    assert.deepEqual(first, { id: 1, name: 'stage', epoch: 0 })
    assert.equal(canStartWrite(store.getState()), false)

    store.dispatch({ type: 'changes/operation-start', name: 'commit' })
    assert.deepEqual(store.getState().changes.busy, first)
    assert.equal(store.getState().changes.lastOperationId, 1)

    store.dispatch({
      type: 'changes/write-failed',
      operationId: 1,
      epoch: 0,
      failure: { code: 'failed', message: 'nope' },
    })
    assert.equal(store.getState().changes.actionFailure?.code, 'failed')
    assert.deepEqual(store.getState().changes.busy, first)

    store.dispatch({ type: 'changes/operation-finished', operationId: 99, epoch: 0 })
    assert.deepEqual(store.getState().changes.busy, first)

    store.dispatch({ type: 'changes/operation-finished', operationId: 1, epoch: 0 })
    assert.equal(store.getState().changes.busy, null)
    assert.equal(canStartWrite(store.getState()), true)

    store.dispatch({ type: 'changes/operation-start', name: 'commit' })
    assert.equal(store.getState().changes.busy?.id, 2)
  })

  it('drops results from a stale epoch or operation id', () => {
    const stale = stateWith({
      repository: { key: 'A', repoId: 'idA', epoch: 2 },
      changes: {
        busy: { id: 3, name: 'stage', epoch: 1 },
        lastOperationId: 3,
        drafts: {},
        actionFailure: null,
      },
    })
    const failed = transitionPanel(stale, {
      type: 'changes/write-failed',
      operationId: 3,
      epoch: 1,
      failure: { code: 'old' },
    })
    assert.equal(failed.state, stale)
    const finished = transitionPanel(stale, {
      type: 'changes/operation-finished',
      operationId: 3,
      epoch: 1,
    })
    assert.equal(finished.state, stale)
    const wrongId = transitionPanel(stale, {
      type: 'changes/operation-finished',
      operationId: 4,
      epoch: 2,
    })
    assert.equal(wrongId.state, stale)
  })
})

describe('confirmation flow', () => {
  it('opens and closes a confirmation, clearing the previous failure', () => {
    const store = createPanelStore()
    store.dispatch({ type: 'changes/failure-set', failure: { code: 'old' } })
    store.dispatch({ type: 'changes/confirm-requested', confirm: { kind: 'discard', entry } })
    const surfaces = store.getState().surfaces
    assert.deepEqual(surfaces.prompt, { kind: 'confirm', value: { kind: 'discard', entry } })
    assert.equal(store.getState().changes.actionFailure, null)
    assert.equal(surfaces.menu, null)
    assert.equal(canAcceptConfirm(store.getState()), true)

    store.dispatch({ type: 'changes/confirm-requested', confirm: null })
    assert.equal(store.getState().surfaces.prompt, null)
    assert.equal(canAcceptConfirm(store.getState()), false)
  })

  it('ignores confirmation changes while a write is running', () => {
    const store = createPanelStore()
    store.dispatch({ type: 'changes/operation-start', name: 'stage' })
    store.dispatch({ type: 'changes/confirm-requested', confirm: { kind: 'discard', entry } })
    assert.equal(store.getState().surfaces.prompt, null)
    store.dispatch({ type: 'changes/confirm-requested', confirm: { kind: 'undoCommit' } })
    assert.equal(store.getState().surfaces.prompt, null)
  })

  it('closes the confirmation through a surfaces event', () => {
    const store = createPanelStore()
    store.dispatch({ type: 'changes/confirm-requested', confirm: { kind: 'discard', entry } })
    store.dispatch({
      type: 'surfaces/event',
      event: { type: 'close-prompt', kind: 'confirm' },
    })
    assert.equal(store.getState().surfaces.prompt, null)
  })
})

describe('stale expansion and branch answers', () => {
  it('drops commit-file answers from an old epoch, request id or closed entry', () => {
    const store = createPanelStore()
    store.dispatch({ type: 'repository/changed', key: 'A', repoId: 'idA' })
    const opened = store.dispatch({ type: 'expansion/open-requested', oid: 'abc123' })
    assert.deepEqual(opened.effects, [
      {
        type: 'read-commit-expansion',
        scope: { repoKey: 'A', repoId: 'idA', epoch: 1, operationId: null },
        oid: 'abc123',
        requestId: 1,
      },
    ])
    // Opening the same commit again is idempotent and starts no second read.
    const duplicate = store.dispatch({ type: 'expansion/open-requested', oid: 'abc123' })
    assert.equal(duplicate.state, opened.state)
    assert.deepEqual(duplicate.effects, [])
    const first = store.getState().expansion.expanded.get('abc123')
    assert.equal(first?.loading, true)
    assert.equal(first?.requestId, 1)

    store.dispatch({
      type: 'expansion/load-succeeded',
      repoKey: 'A',
      oid: 'abc123',
      requestId: 1,
      epoch: 0,
      files: [file],
      truncated: false,
    })
    assert.equal(store.getState().expansion.expanded.get('abc123')?.loading, true)

    store.dispatch({
      type: 'expansion/load-succeeded',
      repoKey: 'A',
      oid: 'abc123',
      requestId: 99,
      epoch: 1,
      files: [file],
      truncated: false,
    })
    assert.equal(store.getState().expansion.expanded.get('abc123')?.loading, true)

    store.dispatch({
      type: 'expansion/load-succeeded',
      repoKey: 'B',
      oid: 'abc123',
      requestId: 1,
      epoch: 1,
      files: [file],
      truncated: false,
    })
    assert.equal(store.getState().expansion.expanded.get('abc123')?.loading, true)

    store.dispatch({
      type: 'expansion/load-succeeded',
      repoKey: 'A',
      oid: 'abc123',
      requestId: 1,
      epoch: 1,
      files: [file],
      truncated: true,
    })
    assert.equal(store.getState().expansion.expanded.get('abc123')?.loading, false)
    assert.deepEqual(store.getState().expansion.expanded.get('abc123')?.files, [file])
    assert.equal(store.getState().expansion.expanded.get('abc123')?.truncated, true)

    const retry = store.dispatch({ type: 'expansion/retry-requested', oid: 'abc123' })
    assert.deepEqual(retry.effects, [
      {
        type: 'read-commit-expansion',
        scope: { repoKey: 'A', repoId: 'idA', epoch: 1, operationId: null },
        oid: 'abc123',
        requestId: 2,
      },
    ])
    const retried = store.getState().expansion.expanded.get('abc123')
    assert.equal(retried?.requestId, 2)
    store.dispatch({
      type: 'expansion/load-succeeded',
      repoKey: 'A',
      oid: 'abc123',
      requestId: 1,
      epoch: 1,
      files: [],
      truncated: false,
    })
    assert.equal(store.getState().expansion.expanded.get('abc123')?.loading, true)

    const closed = store.dispatch({ type: 'expansion/close-requested', oid: 'abc123' })
    assert.deepEqual(closed.effects, [
      { type: 'cancel-commit-expansion', oid: 'abc123', requestId: 2 },
    ])
    store.dispatch({
      type: 'expansion/load-succeeded',
      repoKey: 'A',
      oid: 'abc123',
      requestId: 2,
      epoch: 1,
      files: [],
      truncated: false,
    })
    assert.equal(store.getState().expansion.expanded.has('abc123'), false)

    store.dispatch({ type: 'expansion/open-requested', oid: 'abc123' })
    const switched = store.dispatch({ type: 'repository/changed', key: 'B', repoId: 'idB' })
    assert.deepEqual(
      switched.effects.map((effect) => effect.type),
      ['invalidate-stale', 'cancel-all-commit-expansions'],
    )
    assert.equal(store.getState().expansion.expanded.size, 0)
    const reopened = store.dispatch({ type: 'expansion/open-requested', oid: 'abc123' })
    assert.deepEqual(reopened.effects, [
      {
        type: 'read-commit-expansion',
        scope: { repoKey: 'B', repoId: 'idB', epoch: 2, operationId: null },
        oid: 'abc123',
        requestId: 4,
      },
    ])
    const newEntry = store.getState().expansion.expanded.get('abc123')
    assert.equal(newEntry?.requestId, 4)
    store.dispatch({
      type: 'expansion/load-succeeded',
      repoKey: 'B',
      oid: 'abc123',
      requestId: 3,
      epoch: 2,
      files: [],
      truncated: false,
    })
    assert.equal(store.getState().expansion.expanded.get('abc123')?.loading, true)
    const cleared = store.dispatch({ type: 'expansion/clear' })
    assert.deepEqual(cleared.effects, [{ type: 'cancel-all-commit-expansions' }])
    assert.equal(store.getState().expansion.expanded.size, 0)
  })

  it('drops branch answers from an old epoch or request id and after reset', () => {
    const store = createPanelStore()
    store.dispatch({ type: 'repository/changed', key: 'A', repoId: 'idA' })
    store.dispatch({ type: 'branches/load-started', repoKey: 'A', epoch: 1 })
    const firstRequest = store.getState().branches.requestId
    assert.equal(firstRequest, 2)
    assert.equal(store.getState().branches.loading, true)

    store.dispatch({
      type: 'branches/loaded',
      repoKey: 'A',
      requestId: firstRequest,
      epoch: 0,
      branches: [branch],
      remoteBranches: [remoteBranch],
    })
    assert.equal(store.getState().branches.branches, null)

    store.dispatch({
      type: 'branches/loaded',
      repoKey: 'A',
      requestId: 99,
      epoch: 1,
      branches: [branch],
      remoteBranches: [remoteBranch],
    })
    assert.equal(store.getState().branches.branches, null)

    store.dispatch({
      type: 'branches/loaded',
      repoKey: 'A',
      requestId: firstRequest,
      epoch: 1,
      branches: [branch],
      remoteBranches: [remoteBranch],
    })
    assert.deepEqual(store.getState().branches.branches, [branch])
    assert.equal(store.getState().branches.loading, false)

    store.dispatch({ type: 'branches/reset' })
    assert.equal(store.getState().branches.branches, null)
    assert.equal(store.getState().branches.requestId, firstRequest + 1)
    store.dispatch({
      type: 'branches/load-started',
      repoKey: 'A',
      epoch: 1,
    })
    const secondRequest = store.getState().branches.requestId
    assert.equal(secondRequest, firstRequest + 2)
    store.dispatch({
      type: 'branches/loaded',
      repoKey: 'A',
      requestId: firstRequest + 1,
      epoch: 1,
      branches: [branch],
      remoteBranches: [],
    })
    assert.equal(store.getState().branches.branches, null)
    store.dispatch({
      type: 'branches/loaded',
      repoKey: 'A',
      requestId: secondRequest,
      epoch: 1,
      branches: [branch],
      remoteBranches: [],
    })
    assert.deepEqual(store.getState().branches.branches, [branch])
  })
})

describe('message drafts and folder state', () => {
  it('keeps one draft per repository key and derives the visible message', () => {
    const store = createPanelStore()
    store.dispatch({ type: 'repository/changed', key: 'A', repoId: 'idA' })
    store.dispatch({ type: 'changes/message-set', text: 'first' })
    store.dispatch({ type: 'repository/changed', key: 'B', repoId: 'idB' })
    assert.equal(selectMessage(store.getState()), '')
    store.dispatch({ type: 'changes/message-set', text: 'second' })
    store.dispatch({ type: 'repository/changed', key: 'A', repoId: 'idA' })
    assert.equal(selectMessage(store.getState()), 'first')
    store.dispatch({ type: 'repository/changed', key: null, repoId: null })
    assert.equal(selectMessage(store.getState()), '')
    store.dispatch({ type: 'changes/message-set', text: 'ignored' })
    assert.deepEqual(store.getState().changes.drafts, { A: 'first', B: 'second' })
  })

  it('toggles and resets collapsed folders', () => {
    const store = createPanelStore()
    store.dispatch({ type: 'changeView/folder-toggled', mode: 'staged', path: 'src' })
    assert.equal(store.getState().changeView.collapsedFolders.staged.has('src'), true)
    assert.equal(store.getState().changeView.collapsedFolders.changes.has('src'), false)
    store.dispatch({ type: 'changeView/folders-reset' })
    assert.equal(store.getState().changeView.collapsedFolders.staged.size, 0)
  })
})

describe('runtime scope, abort and disposal', () => {
  it('aborts tracked controllers on a repository switch', () => {
    const runtime = createPanelRuntime()
    runtime.store.dispatch({ type: 'repository/changed', key: 'A', repoId: 'idA' })
    const controller = new AbortController()
    runtime.track(controller)
    assert.equal(controller.signal.aborted, false)
    runtime.store.dispatch({ type: 'repository/changed', key: 'B', repoId: 'idB' })
    assert.equal(controller.signal.aborted, true)
  })

  it('drops results for an old scope and after disposal', () => {
    const runtime = createPanelRuntime()
    runtime.store.dispatch({ type: 'repository/changed', key: 'A', repoId: 'idA' })
    const scope = { repoKey: 'A', repoId: 'idA', epoch: 1, operationId: null }
    assert.equal(runtime.dispatchResult(scope, { type: 'changes/message-set', text: 'kept' }), true)
    assert.equal(selectMessage(runtime.store.getState()), 'kept')
    runtime.store.dispatch({ type: 'repository/changed', key: 'B', repoId: 'idB' })
    assert.equal(
      runtime.dispatchResult(scope, { type: 'changes/message-set', text: 'dropped' }),
      false,
    )
    assert.equal(selectMessage(runtime.store.getState()), '')

    const controller = new AbortController()
    runtime.track(controller)
    runtime.dispose()
    assert.equal(controller.signal.aborted, true)
    assert.equal(
      runtime.dispatchResult(
        { repoKey: 'B', repoId: 'idB', epoch: 2, operationId: null },
        { type: 'changes/message-set', text: 'after' },
      ),
      false,
    )
    assert.equal(runtime.beginOperation('stage'), null)
  })

  it('acquires the write lock atomically and exposes operation results', () => {
    const runtime = createPanelRuntime()
    runtime.store.dispatch({ type: 'repository/changed', key: 'A', repoId: 'idA' })
    const handle = runtime.beginOperation('stage')
    assert.equal(handle?.operationId, 1)
    assert.equal(handle?.epoch, 1)
    if (handle === null) throw new Error('expected an operation handle')
    assert.equal(runtime.beginOperation('commit'), null)
    runtime.failOperation(handle, { code: 'failed' })
    assert.equal(runtime.store.getState().changes.actionFailure?.code, 'failed')
    runtime.finishOperation(handle)
    assert.equal(runtime.store.getState().changes.busy, null)
  })
})
