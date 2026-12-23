import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { MAX_OUTPUT_LINES } from '../src/client/constants.ts'
import { makeFailure } from '../src/client/data/caller.ts'
import type {
  PanelEffect,
  PanelEvent,
  PanelState,
  ReadCommitDetailsEffect,
  ReadCommitExpansionEffect,
} from '../src/client/panel/panel-model.ts'
import {
  INITIAL_PANEL_STATE,
  selectCommitDetails,
  selectOutput,
  selectOutputCommit,
  selectOutputGit,
  selectOutputPlugin,
  transitionPanel,
} from '../src/client/panel/panel-model.ts'
import { createPanelRuntime } from '../src/client/panel/panel-runtime.ts'
import type {
  CallOptions,
  ChangedFile,
  CommitDetailsCommit,
  CommitFileRow,
  CommitSummary,
  OutputEntry,
  SessionCall,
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

const key = '/work/a'
const keyB = '/work/b'
const repoId = 'idA'

const commit: CommitSummary = {
  oid: 'abc123',
  shortOid: 'abc123',
  author: 'A',
  authoredAt: 1,
  refs: '',
  parents: [],
  subject: 'subject',
}

const detailsCommit: CommitDetailsCommit = { ...commit, body: 'body' }
const changedFile: ChangedFile = { path: 'src/a.ts', letter: 'M' }

function stateWithRepository(repoKey = key, id = repoId): PanelState {
  return transitionPanel(INITIAL_PANEL_STATE, {
    type: 'repository/changed',
    key: repoKey,
    repoId: id,
  }).state
}

function transition(state: PanelState, event: PanelEvent): PanelState {
  return transitionPanel(state, event).state
}

function openDetails(state: PanelState, target: CommitSummary = commit): PanelState {
  return transition(state, {
    type: 'surfaces/event',
    event: { type: 'show-details', commit: target },
  })
}

function showOutput(state: PanelState): PanelState {
  return transition(state, { type: 'changes/show-output-requested' })
}

function loadedDetails(
  state: PanelState,
  overrides: Partial<{
    repoKey: string | null
    epoch: number
    selectionId: number
    requestId: number
    commit: CommitDetailsCommit | null
    files: readonly ChangedFile[]
    truncated: boolean
  }> = {},
): PanelEvent {
  return {
    type: 'commit-details/loaded',
    repoKey: state.repository.key,
    epoch: state.repository.epoch,
    selectionId: state.details.selectionId,
    requestId: state.details.requestId,
    commit: detailsCommit,
    files: [changedFile],
    truncated: true,
    ...overrides,
  }
}

function failedDetails(
  state: PanelState,
  overrides: Partial<{
    repoKey: string | null
    epoch: number
    selectionId: number
    requestId: number
  }> = {},
): PanelEvent {
  return {
    type: 'commit-details/failed',
    repoKey: state.repository.key,
    epoch: state.repository.epoch,
    selectionId: state.details.selectionId,
    requestId: state.details.requestId,
    failure: { code: 'git-command-failed', message: 'bad' },
    ...overrides,
  }
}

function readDetailsEffect(state: PanelState): ReadCommitDetailsEffect {
  return {
    type: 'read-commit-details',
    scope: {
      repoKey: state.repository.key,
      repoId: state.repository.repoId,
      epoch: state.repository.epoch,
      operationId: null,
    },
    oid: commit.oid,
    selectionId: state.details.selectionId,
    requestId: state.details.requestId,
  }
}

function entry(seq: number): OutputEntry {
  return { seq, at: seq, level: 'info', scope: 'git', message: `line ${seq}` }
}

function visibleOutput(state: PanelState): PanelState {
  const opened = showOutput(state)
  return transition(opened, { type: 'output/visibility-set', visible: true })
}

function loadedOutput(
  state: PanelState,
  channel: 'git' | 'commit' | 'plugin',
  overrides: Partial<{
    requestId: number
    entries: readonly OutputEntry[]
    cursor: number
    truncated: boolean
  }> = {},
): PanelEvent {
  return {
    type: 'output/loaded',
    channel,
    requestId: state.output[channel].requestId,
    entries: [],
    cursor: state.output[channel].cursor,
    truncated: false,
    ...overrides,
  }
}

function outputEffectTypes(effects: readonly PanelEffect[]): string[] {
  return effects.map((effect) => effect.type)
}

describe('commit details model', () => {
  it('opens a fresh selection for every details card and resets folders', () => {
    let state = stateWithRepository()
    const first = transitionPanel(state, {
      type: 'surfaces/event',
      event: { type: 'show-details', commit },
    })
    state = first.state
    assert.equal(state.surfaces.card?.kind, 'details')
    assert.equal(state.details.selectionId, 1)
    assert.equal(state.details.lastSelectionId, 1)
    assert.equal(state.details.requestId, 1)
    assert.equal(state.details.loading, true)
    assert.equal(state.details.details, null)
    assert.equal(state.details.failure, null)
    assert.equal(state.details.collapsedFolders.size, 0)
    assert.deepEqual(first.effects, [readDetailsEffect(state)])

    state = transition(state, loadedDetails(state))
    assert.equal(state.details.loading, false)
    assert.deepEqual(state.details.details, {
      commit: detailsCommit,
      files: [changedFile],
      truncated: true,
    })
    assert.equal(state.details.failure, null)

    state = transition(state, {
      type: 'commit-details/folder-toggled',
      selectionId: state.details.selectionId,
      path: 'src',
    })
    assert.deepEqual([...state.details.collapsedFolders], ['src'])

    // Opening the same commit again is a new selection with fresh folders.
    const reopened = transitionPanel(state, {
      type: 'surfaces/event',
      event: { type: 'show-details', commit },
    })
    state = reopened.state
    assert.equal(state.details.selectionId, 2)
    assert.equal(state.details.lastSelectionId, 2)
    assert.equal(state.details.requestId, 2)
    assert.equal(state.details.loading, true)
    assert.equal(state.details.details, null)
    assert.equal(state.details.collapsedFolders.size, 0)
    assert.deepEqual(reopened.effects, [readDetailsEffect(state)])

    // An answer and a folder toggle for the superseded selection do nothing.
    const stale = loadedDetails(state, { selectionId: 1, requestId: 1 })
    assert.equal(transition(state, stale), state)
    assert.equal(
      transition(state, {
        type: 'commit-details/folder-toggled',
        selectionId: 1,
        path: 'src',
      }),
      state,
    )

    state = transition(state, loadedDetails(state))
    state = transition(state, {
      type: 'commit-details/folder-toggled',
      selectionId: 2,
      path: 'lib',
    })
    assert.deepEqual([...state.details.collapsedFolders], ['lib'])
  })

  it('retries the current selection while preserving folders and rejecting old retries', () => {
    let state = openDetails(stateWithRepository())
    state = transition(state, failedDetails(state))
    assert.equal(state.details.loading, false)
    assert.equal(state.details.details, null)
    assert.equal(state.details.failure?.code, 'git-command-failed')

    const firstId = state.details.selectionId
    state = transition(state, {
      type: 'commit-details/folder-toggled',
      selectionId: firstId,
      path: 'src',
    })
    const retried = transitionPanel(state, {
      type: 'commit-details/retry-requested',
      selectionId: firstId,
    })
    state = retried.state
    assert.equal(state.details.selectionId, firstId)
    assert.equal(state.details.requestId, 2)
    assert.equal(state.details.loading, true)
    assert.equal(state.details.details, null)
    assert.equal(state.details.failure, null)
    assert.deepEqual([...state.details.collapsedFolders], ['src'])
    assert.deepEqual(retried.effects, [readDetailsEffect(state)])

    state = transition(state, loadedDetails(state))
    assert.deepEqual(state.details.details?.files, [changedFile])

    // A new selection invalidates a stored retry action from the old one.
    const next = transitionPanel(state, {
      type: 'surfaces/event',
      event: { type: 'show-details', commit: { ...commit, oid: 'def456' } },
    })
    state = next.state
    const oldRetry = transitionPanel(state, {
      type: 'commit-details/retry-requested',
      selectionId: firstId,
    })
    assert.equal(oldRetry.state, state)
    assert.deepEqual(oldRetry.effects, [])
  })

  it('closes, switches repository and drops stale key, epoch or request answers', () => {
    let state = openDetails(stateWithRepository())
    const oldSelection = state.details.selectionId
    const oldRequest = state.details.requestId
    const closed = transitionPanel(state, {
      type: 'surfaces/event',
      event: { type: 'close-card', kind: 'details' },
    })
    assert.equal(closed.state.surfaces.card, null)
    assert.equal(closed.state.details.selectionId, 0)
    assert.equal(closed.state.details.loading, false)
    assert.equal(closed.state.details.details, null)
    assert.equal(closed.state.details.failure, null)
    assert.equal(closed.state.details.collapsedFolders.size, 0)
    assert.deepEqual(closed.effects, [{ type: 'cancel-commit-details', requestId: oldRequest }])
    assert.equal(
      transition(
        closed.state,
        loadedDetails(state, { selectionId: oldSelection, requestId: oldRequest }),
      ),
      closed.state,
    )

    state = openDetails(state)
    assert.equal(state.details.selectionId, 2)
    state = transition(state, loadedDetails(state))
    const staleEvents: PanelEvent[] = [
      loadedDetails(state, { repoKey: keyB }),
      loadedDetails(state, { epoch: state.repository.epoch + 1 }),
      loadedDetails(state, { requestId: state.details.requestId + 1 }),
      failedDetails(state, { repoKey: keyB }),
      failedDetails(state, { epoch: state.repository.epoch + 1 }),
      failedDetails(state, { requestId: state.details.requestId + 1 }),
    ]
    for (const event of staleEvents) {
      assert.equal(transition(state, event), state)
    }

    const withFailure = transition(state, failedDetails(state))
    const switched = transitionPanel(withFailure, {
      type: 'repository/changed',
      key: keyB,
      repoId: 'idB',
    })
    assert.equal(switched.state.surfaces.card, null)
    assert.equal(switched.state.details.selectionId, 0)
    assert.equal(switched.state.details.loading, false)
    assert.equal(switched.state.details.details, null)
    assert.equal(switched.state.details.failure, null)
    assert.equal(switched.state.details.collapsedFolders.size, 0)
    assert.deepEqual(outputEffectTypes(switched.effects), [
      'invalidate-stale',
      'cancel-commit-details',
    ])
    assert.equal(transition(switched.state, loadedDetails(withFailure)), switched.state)
  })

  it('keeps the details slice identity for unrelated transitions', () => {
    const state = openDetails(stateWithRepository())
    const slice = selectCommitDetails(state)
    assert.equal(slice, state.details)
    const next = transition(state, { type: 'changes/message-set', text: 'draft' })
    assert.equal(selectCommitDetails(next), slice)
  })

  it('keeps the open selection and folders across a same-key identity refresh', () => {
    let state = openDetails(stateWithRepository())
    state = transition(state, loadedDetails(state))
    state = transition(state, {
      type: 'commit-details/folder-toggled',
      selectionId: state.details.selectionId,
      path: 'src',
    })
    const refreshed = transitionPanel(state, {
      type: 'repository/changed',
      key,
      repoId: 'idA2',
    })
    assert.equal(refreshed.state.repository.repoId, 'idA2')
    assert.equal(refreshed.state.surfaces.card, state.surfaces.card)
    assert.equal(refreshed.state.details, state.details)
    assert.deepEqual(refreshed.effects, [])
  })
})

type FakeHandler = (
  op: string,
  payload: Record<string, unknown> | undefined,
  options: CallOptions | undefined,
) => Promise<unknown>

interface Fixture {
  readonly runtime: ReturnType<typeof createPanelRuntime>
  readonly calls: Array<{
    readonly op: string
    readonly payload: Record<string, unknown> | undefined
    readonly signal: AbortSignal | undefined
  }>
}

function createFixture(handler: FakeHandler): Fixture {
  const calls: Fixture['calls'] = []
  const runtime = createPanelRuntime()
  runtime.reads.configure({
    sessionCall: ((op: string, payload?: Record<string, unknown>, options?: CallOptions) => {
      calls.push({ op, payload, signal: options?.signal })
      return handler(op, payload, options)
    }) as unknown as SessionCall,
  })
  return { runtime, calls }
}

function detailsFixture(handler: FakeHandler): Fixture {
  const fixture = createFixture(handler)
  fixture.runtime.store.dispatch({ type: 'repository/changed', key, repoId })
  return fixture
}

function openDetailsEvent(target: CommitSummary = commit): PanelEvent {
  return { type: 'surfaces/event', event: { type: 'show-details', commit: target } }
}

describe('commit details read runtime', () => {
  it('reads one selection, aborts superseded reads and drops old answers', async () => {
    const first = deferred<unknown>()
    const second = deferred<unknown>()
    let reads = 0
    const fixture = detailsFixture(() => {
      reads += 1
      return reads === 1 ? first.promise : second.promise
    })
    fixture.runtime.store.dispatch(openDetailsEvent())
    assert.equal(fixture.calls.length, 1)
    assert.equal(fixture.calls[0]?.op, 'commit-details')
    assert.deepEqual(fixture.calls[0]?.payload, { oid: commit.oid, repoId })
    assert.equal(fixture.calls[0]?.signal?.aborted, false)
    assert.equal(fixture.runtime.store.getState().details.loading, true)

    fixture.runtime.store.dispatch(openDetailsEvent())
    assert.equal(fixture.calls[0]?.signal?.aborted, true)
    assert.equal(fixture.calls.length, 2)
    const selection = fixture.runtime.store.getState().details

    first.resolve({ commit: detailsCommit, files: [changedFile], truncated: true })
    await flush()
    let state = fixture.runtime.store.getState()
    assert.deepEqual(state.details, {
      ...selection,
      details: null,
      loading: true,
      failure: null,
      collapsedFolders: state.details.collapsedFolders,
    })

    second.resolve({ commit: detailsCommit, files: [changedFile], truncated: false })
    await flush()
    state = fixture.runtime.store.getState()
    assert.equal(state.details.loading, false)
    assert.deepEqual(state.details.details, {
      commit: detailsCommit,
      files: [changedFile],
      truncated: false,
    })

    // Closing aborts the active read and drops its late answer.
    const third = deferred<unknown>()
    const closedFixture = detailsFixture(() => third.promise)
    closedFixture.runtime.store.dispatch(openDetailsEvent())
    closedFixture.runtime.store.dispatch({
      type: 'surfaces/event',
      event: { type: 'close-card', kind: 'details' },
    })
    assert.equal(closedFixture.calls[0]?.signal?.aborted, true)
    third.resolve({ commit: detailsCommit, files: [changedFile], truncated: false })
    await flush()
    state = closedFixture.runtime.store.getState()
    assert.equal(state.details.selectionId, 0)
    assert.equal(state.details.details, null)
    assert.equal(state.details.loading, false)
  })

  it('records failures, retries with a fresh request and drops cancellation', async () => {
    let fail = true
    const fixture = detailsFixture(() => {
      if (fail) return Promise.reject(makeFailure('git-command-failed', 'bad'))
      return Promise.resolve({ commit: detailsCommit, files: [changedFile], truncated: false })
    })
    fixture.runtime.store.dispatch(openDetailsEvent())
    await flush()
    let state = fixture.runtime.store.getState()
    assert.equal(state.details.loading, false)
    assert.equal(state.details.details, null)
    assert.equal(state.details.failure?.code, 'git-command-failed')

    fail = false
    fixture.runtime.store.dispatch({
      type: 'commit-details/retry-requested',
      selectionId: state.details.selectionId,
    })
    await flush()
    state = fixture.runtime.store.getState()
    assert.equal(fixture.calls.length, 2)
    assert.equal(state.details.loading, false)
    assert.equal(state.details.failure, null)
    assert.deepEqual(state.details.details?.files, [changedFile])

    const cancelled = detailsFixture(() =>
      Promise.reject(makeFailure('cancelled', 'The request was cancelled.')),
    )
    cancelled.runtime.store.dispatch(openDetailsEvent())
    await flush()
    state = cancelled.runtime.store.getState()
    assert.equal(state.details.failure, null)
    assert.equal(state.details.details, null)
    assert.equal(state.details.loading, true)
  })

  it('aborts on repository switch and dispose, and ignores stale effects', async () => {
    const pending = deferred<unknown>()
    const fixture = detailsFixture(() => pending.promise)
    fixture.runtime.store.dispatch(openDetailsEvent())
    const inFlight = fixture.calls[0]
    fixture.runtime.store.dispatch({
      type: 'repository/changed',
      key: keyB,
      repoId: 'idB',
    })
    assert.equal(inFlight?.signal?.aborted, true)
    pending.resolve({ commit: detailsCommit, files: [changedFile], truncated: false })
    await flush()
    const state = fixture.runtime.store.getState()
    assert.equal(state.repository.key, keyB)
    assert.equal(state.details.selectionId, 0)
    assert.equal(state.details.details, null)

    const disposed = detailsFixture(() => new Promise(() => {}))
    disposed.runtime.store.dispatch(openDetailsEvent())
    const disposedCall = disposed.calls[0]
    disposed.runtime.dispose()
    assert.equal(disposedCall?.signal?.aborted, true)

    const stale = detailsFixture(() => Promise.resolve({}))
    const before = stale.runtime.store.getState().details
    await stale.runtime.reads.details.load({
      type: 'read-commit-details',
      scope: {
        repoKey: key,
        repoId,
        epoch: before?.requestId === 0 ? 1 : 0,
        operationId: null,
      },
      oid: commit.oid,
      selectionId: 1,
      requestId: 1,
    })
    assert.equal(stale.calls.length, 0)
  })
})

describe('output channels model', () => {
  it('polls only the visible active channel and keeps per-channel caches', () => {
    let state = showOutput(INITIAL_PANEL_STATE)
    assert.equal(state.surfaces.card?.kind, 'output')
    assert.equal(state.surfaces.channel, 'git')
    assert.equal(state.output.visible, false)
    assert.equal(state.output.pollChannel, null)

    const shown = transitionPanel(state, {
      type: 'output/visibility-set',
      visible: true,
    })
    state = shown.state
    assert.equal(state.output.visible, true)
    assert.equal(state.output.pollChannel, 'git')
    assert.equal(state.output.pollId, 1)
    assert.equal(state.output.git.requestId, 1)
    assert.equal(state.output.git.inFlight, true)
    assert.equal(state.output.git.loading, true)
    assert.deepEqual(shown.effects, [
      { type: 'start-output-poll', channel: 'git', pollId: 1 },
      { type: 'read-output', channel: 'git', requestId: 1, cursor: 0 },
    ])

    // A poll tick while the read is in flight is deduplicated.
    const skipped = transitionPanel(state, {
      type: 'output/poll-tick',
      channel: 'git',
      pollId: 1,
    })
    assert.equal(skipped.state, state)
    assert.deepEqual(skipped.effects, [])

    state = transition(
      state,
      loadedOutput(state, 'git', { entries: [entry(1), entry(2)], cursor: 2 }),
    )
    assert.deepEqual(state.output.git.lines, [entry(1), entry(2)])
    assert.equal(state.output.git.cursor, 2)
    assert.equal(state.output.git.loading, false)
    assert.equal(state.output.git.hasLines, true)

    // Background polling catches up from the cursor without the empty loading note.
    const polled = transitionPanel(state, {
      type: 'output/poll-tick',
      channel: 'git',
      pollId: 1,
    })
    state = polled.state
    assert.deepEqual(polled.effects, [
      { type: 'read-output', channel: 'git', requestId: 2, cursor: 2 },
    ])
    assert.equal(state.output.git.loading, false)
    state = transition(
      state,
      loadedOutput(state, 'git', { entries: [entry(2), entry(3)], cursor: 3 }),
    )
    assert.deepEqual(
      state.output.git.lines.map((line) => line.seq),
      [1, 2, 3],
    )

    // Switching channels stops/switches polling and keeps the other cache.
    const switched = transitionPanel(state, {
      type: 'surfaces/event',
      event: { type: 'select-output-channel', channel: 'commit' },
    })
    state = switched.state
    assert.equal(state.surfaces.channel, 'commit')
    assert.equal(state.output.pollChannel, 'commit')
    assert.equal(state.output.pollId, 2)
    assert.equal(state.output.commit.requestId, 1)
    assert.equal(state.output.commit.inFlight, true)
    assert.equal(state.output.commit.loading, true)
    assert.deepEqual(switched.effects, [
      { type: 'stop-output-poll', channel: 'git', pollId: 1 },
      { type: 'start-output-poll', channel: 'commit', pollId: 2 },
      { type: 'read-output', channel: 'commit', requestId: 1, cursor: 0 },
    ])
    assert.deepEqual(state.output.git.lines, [entry(1), entry(2), entry(3)])
    assert.equal(state.output.git.cursor, 3)

    // An empty channel's background poll never announces loading.
    state = transition(state, loadedOutput(state, 'commit'))
    assert.equal(state.output.commit.hasLines, false)
    const emptyTick = transitionPanel(state, {
      type: 'output/poll-tick',
      channel: 'commit',
      pollId: 2,
    })
    assert.equal(emptyTick.state.output.commit.loading, false)
    assert.equal(emptyTick.state.output.commit.inFlight, true)

    // Hiding stops polling and invalidates the in-flight read.
    const hidden = transitionPanel(emptyTick.state, {
      type: 'output/visibility-set',
      visible: false,
    })
    assert.equal(hidden.state.output.pollChannel, null)
    assert.equal(hidden.state.output.commit.inFlight, false)
    assert.equal(hidden.state.output.commit.loading, false)
    assert.deepEqual(hidden.effects, [
      { type: 'cancel-output-read', channel: 'commit' },
      { type: 'stop-output-poll', channel: 'commit', pollId: 2 },
    ])
    const late = transition(
      hidden.state,
      loadedOutput(emptyTick.state, 'commit', {
        entries: [entry(9)],
        cursor: 9,
      }),
    )
    assert.equal(late, hidden.state)
  })

  it('deduplicates sequence numbers, truncates the tail and keeps sticky truncation', () => {
    let state = visibleOutput(stateWithRepository())
    state = transition(state, loadedOutput(state, 'git', { entries: [entry(1)], cursor: 1 }))
    state = transition(state, {
      type: 'output/refresh-requested',
      channel: 'git',
    })
    const loaded = loadedOutput(state, 'git', {
      entries: [entry(1), entry(2)],
      cursor: 2,
      truncated: true,
    })
    state = transitionPanel(state, loaded).state
    assert.deepEqual(
      state.output.git.lines.map((line) => line.seq),
      [1, 2],
    )
    assert.equal(state.output.git.truncated, true)

    state = transition(state, { type: 'output/refresh-requested', channel: 'git' })
    const many = Array.from({ length: MAX_OUTPUT_LINES + 5 }, (_, index) => entry(index + 10))
    state = transition(state, loadedOutput(state, 'git', { entries: many, cursor: 999 }))
    assert.equal(state.output.git.lines.length, MAX_OUTPUT_LINES)
    assert.equal(state.output.git.lines[0]?.seq, 15)
    assert.equal(state.output.git.lines.at(-1)?.seq, MAX_OUTPUT_LINES + 14)
    assert.equal(state.output.git.truncated, true)
    assert.equal(state.output.git.cursor, 999)
  })

  it('keeps explicit refresh, clear success/failure and in-flight reads independent', () => {
    let state = visibleOutput(stateWithRepository())
    state = transition(state, loadedOutput(state, 'git', { entries: [entry(1)], cursor: 1 }))
    // Refresh with cached lines does not show loading, but while in flight a
    // second refresh is deduplicated.
    const refreshed = transitionPanel(state, {
      type: 'output/refresh-requested',
      channel: 'git',
    })
    state = refreshed.state
    assert.deepEqual(refreshed.effects, [
      { type: 'read-output', channel: 'git', requestId: 2, cursor: 1 },
    ])
    assert.equal(state.output.git.loading, false)
    assert.equal(state.output.git.inFlight, true)
    const duplicate = transitionPanel(state, {
      type: 'output/refresh-requested',
      channel: 'git',
    })
    assert.equal(duplicate.state, state)
    assert.deepEqual(duplicate.effects, [])

    // Clear invalidates the in-flight read; its late answer cannot write.
    const clearing = transitionPanel(state, {
      type: 'output/clear-requested',
      channel: 'git',
    })
    state = clearing.state
    assert.equal(state.output.git.clearing, true)
    assert.equal(state.output.git.inFlight, false)
    assert.equal(state.output.git.requestId, 3)
    assert.deepEqual(clearing.effects, [{ type: 'clear-output', channel: 'git', clearId: 1 }])
    const blockedPoll = transitionPanel(state, {
      type: 'output/poll-tick',
      channel: 'git',
      pollId: 1,
    })
    assert.equal(blockedPoll.state, state)
    const blockedRefresh = transitionPanel(state, {
      type: 'output/refresh-requested',
      channel: 'git',
    })
    assert.equal(blockedRefresh.state, state)
    const oldAnswer = transition(
      state,
      loadedOutput(refreshed.state, 'git', { entries: [entry(5)], cursor: 5 }),
    )
    assert.equal(oldAnswer, state)

    // Another channel keeps its own state while git clears.
    const withCommit = transition(state, {
      type: 'surfaces/event',
      event: { type: 'select-output-channel', channel: 'commit' },
    })
    state = transition(
      withCommit,
      loadedOutput(withCommit, 'commit', { entries: [entry(7)], cursor: 7 }),
    )

    const cleared = transitionPanel(state, {
      type: 'output/cleared',
      channel: 'git',
      clearId: 1,
    })
    state = cleared.state
    assert.deepEqual(state.output.git.lines, [])
    assert.equal(state.output.git.cursor, 0)
    assert.equal(state.output.git.truncated, false)
    assert.equal(state.output.git.failure, null)
    assert.equal(state.output.git.loading, false)
    assert.equal(state.output.git.clearing, false)
    assert.equal(state.output.git.hasLines, false)
    assert.deepEqual(state.output.commit.lines, [entry(7)])

    state = transition(state, {
      type: 'output/refresh-requested',
      channel: 'git',
    })
    state = transition(state, loadedOutput(state, 'git', { entries: [entry(8)], cursor: 8 }))
    const failedClear = transitionPanel(state, {
      type: 'output/clear-requested',
      channel: 'git',
    })
    state = failedClear.state
    const failed = transition(state, {
      type: 'output/clear-failed',
      channel: 'git',
      clearId: 2,
      failure: { code: 'git-command-failed', message: 'clear failed' },
    })
    assert.deepEqual(failed.output.git.lines, [entry(8)])
    assert.equal(failed.output.git.cursor, 8)
    assert.equal(failed.output.git.failure?.code, 'git-command-failed')
    assert.equal(failed.output.git.clearing, false)
    assert.equal(failed.output.git.loading, false)
    // The failure clears on the next successful read.
    state = transition(failed, {
      type: 'output/refresh-requested',
      channel: 'git',
    })
    state = transition(state, loadedOutput(state, 'git', { entries: [entry(9)], cursor: 9 }))
    assert.equal(state.output.git.failure, null)
    assert.deepEqual(
      state.output.git.lines.map((line) => line.seq),
      [8, 9],
    )
  })

  it('keeps a shared slice identity and independent channel selectors', () => {
    const state = showOutput(stateWithRepository())
    assert.equal(selectOutput(state), state.output)
    assert.equal(selectOutputGit(state), state.output.git)
    assert.equal(selectOutputCommit(state), state.output.commit)
    assert.equal(selectOutputPlugin(state), state.output.plugin)
    const next = transition(state, { type: 'changes/message-set', text: 'draft' })
    assert.equal(selectOutput(next), state.output)
    assert.equal(selectOutputGit(next), state.output.git)
  })

  it('keeps output caches and polling across a repository switch', () => {
    let state = visibleOutput(stateWithRepository())
    state = transition(state, loadedOutput(state, 'git', { entries: [entry(1)], cursor: 1 }))
    const switched = transitionPanel(state, {
      type: 'repository/changed',
      key: keyB,
      repoId: 'idB',
    })
    assert.equal(switched.state.surfaces.card?.kind, 'output')
    assert.equal(switched.state.output.pollChannel, 'git')
    assert.deepEqual(switched.state.output.git.lines, [entry(1)])
    assert.equal(switched.state.output.git.cursor, 1)
    assert.equal(
      switched.effects.some(
        (effect) =>
          effect.type === 'read-output' ||
          effect.type === 'start-output-poll' ||
          effect.type === 'stop-output-poll',
      ),
      false,
    )
  })
})

function outputFixture(handler: FakeHandler): Fixture {
  const fixture = createFixture(handler)
  fixture.runtime.store.dispatch({ type: 'changes/show-output-requested' })
  return fixture
}

function outputCalls(fixture: Fixture, op: string) {
  return fixture.calls.filter((call) => call.op === op)
}

describe('output channel read runtime', () => {
  it('reads on open, polls once per tick, catches up and stops when hidden or closed', async (t) => {
    t.mock.timers.enable({ apis: ['setInterval'] })
    try {
      const replies: Deferred<unknown>[] = []
      const fixture = outputFixture(() => {
        const reply = deferred<unknown>()
        replies.push(reply)
        return reply.promise
      })
      const runtime = fixture.runtime
      runtime.store.dispatch({ type: 'output/visibility-set', visible: true })
      assert.equal(fixture.calls.length, 1)
      assert.deepEqual(fixture.calls[0]?.payload, { since: 0, channel: 'git' })
      assert.equal(fixture.calls[0]?.signal?.aborted, false)
      let state = runtime.store.getState()
      assert.equal(state.output.git.loading, true)
      assert.equal(state.output.git.inFlight, true)

      // Ticks while the first read is in flight start no overlapping request.
      t.mock.timers.tick(1000)
      t.mock.timers.tick(1000)
      assert.equal(fixture.calls.length, 1)

      replies[0]?.resolve({ entries: [entry(1)], cursor: 1, truncated: false })
      await flush()
      state = runtime.store.getState()
      assert.equal(state.output.git.lines.length, 1)
      assert.equal(state.output.git.cursor, 1)
      assert.equal(state.output.git.inFlight, false)

      t.mock.timers.tick(1000)
      assert.equal(fixture.calls.length, 2)
      assert.deepEqual(fixture.calls[1]?.payload, { since: 1, channel: 'git' })

      replies[1]?.resolve({ entries: [entry(2)], cursor: 2, truncated: false })
      await flush()
      state = runtime.store.getState()
      assert.deepEqual(
        state.output.git.lines.map((line) => line.seq),
        [1, 2],
      )

      // Hiding cancels the timer and an in-flight read; reopening catches up
      // from the last accepted cursor.
      t.mock.timers.tick(1000)
      assert.equal(fixture.calls.length, 3)
      const inFlight = fixture.calls[2]
      runtime.store.dispatch({ type: 'output/visibility-set', visible: false })
      assert.equal(inFlight?.signal?.aborted, true)
      replies[2]?.resolve({ entries: [entry(3)], cursor: 3, truncated: false })
      await flush()
      state = runtime.store.getState()
      assert.equal(state.output.git.cursor, 2)
      assert.deepEqual(
        state.output.git.lines.map((line) => line.seq),
        [1, 2],
      )
      t.mock.timers.tick(1000)
      assert.equal(fixture.calls.length, 3)

      runtime.store.dispatch({ type: 'output/visibility-set', visible: true })
      assert.equal(fixture.calls.length, 4)
      assert.deepEqual(fixture.calls[3]?.payload, { since: 2, channel: 'git' })
      replies[3]?.resolve({ entries: [entry(3)], cursor: 3, truncated: false })
      await flush()

      // Closing the card stops its poll and aborts its read.
      t.mock.timers.tick(1000)
      assert.equal(fixture.calls.length, 5)
      const closing = fixture.calls[4]
      runtime.store.dispatch({
        type: 'surfaces/event',
        event: { type: 'close-card', kind: 'output' },
      })
      assert.equal(closing?.signal?.aborted, true)
      t.mock.timers.tick(5000)
      assert.equal(fixture.calls.length, 5)
      replies[4]?.resolve({ entries: [entry(4)], cursor: 4, truncated: false })
      await flush()
      state = runtime.store.getState()
      assert.deepEqual(
        state.output.git.lines.map((line) => line.seq),
        [1, 2, 3],
      )
    } finally {
      t.mock.timers.reset?.()
    }
  })

  it('switches channels with independent cursors and cancels old answers', async () => {
    const replies = new Map<string, Deferred<unknown>>()
    const fixture = outputFixture((op, payload) => {
      if (op !== 'output') return Promise.resolve({})
      const channel = String(payload?.channel)
      const reply = deferred<unknown>()
      replies.set(channel, reply)
      return reply.promise
    })
    const runtime = fixture.runtime
    try {
      runtime.store.dispatch({ type: 'output/visibility-set', visible: true })
      replies.get('git')?.resolve({ entries: [entry(1)], cursor: 1, truncated: false })
      await flush()
      runtime.store.dispatch({ type: 'output/refresh-requested', channel: 'git' })
      assert.equal(fixture.calls.length, 2)
      const oldGit = fixture.calls[1]

      runtime.store.dispatch({
        type: 'surfaces/event',
        event: { type: 'select-output-channel', channel: 'commit' },
      })
      assert.equal(oldGit?.signal?.aborted, true)
      assert.equal(fixture.calls.length, 3)
      assert.deepEqual(fixture.calls[2]?.payload, { since: 0, channel: 'commit' })
      replies.get('commit')?.resolve({ entries: [entry(2)], cursor: 2, truncated: false })
      await flush()

      runtime.store.dispatch({
        type: 'surfaces/event',
        event: { type: 'select-output-channel', channel: 'git' },
      })
      assert.equal(fixture.calls.length, 4)
      assert.deepEqual(fixture.calls[3]?.payload, { since: 1, channel: 'git' })
      const state = runtime.store.getState()
      assert.deepEqual(state.output.git.lines, [entry(1)])
      assert.deepEqual(state.output.commit.lines, [entry(2)])
      assert.equal(state.output.git.cursor, 1)
      assert.equal(state.output.commit.cursor, 2)
    } finally {
      runtime.dispose()
    }
  })

  it('clears one channel, preserves lines on failure and drops in-flight reads', async () => {
    const replies: Deferred<unknown>[] = []
    let clearResult: 'resolve' | 'reject' = 'resolve'
    const fixture = outputFixture((op) => {
      if (op === 'clear-output') {
        return clearResult === 'resolve'
          ? Promise.resolve({ ok: true })
          : Promise.reject(makeFailure('git-command-failed', 'clear failed'))
      }
      const reply = deferred<unknown>()
      replies.push(reply)
      return reply.promise
    })
    const runtime = fixture.runtime
    try {
      runtime.store.dispatch({ type: 'output/visibility-set', visible: true })
      replies[0]?.resolve({ entries: [entry(1)], cursor: 1, truncated: true })
      await flush()
      runtime.store.dispatch({ type: 'output/refresh-requested', channel: 'git' })
      runtime.store.dispatch({ type: 'output/clear-requested', channel: 'git' })
      assert.equal(outputCalls(fixture, 'clear-output').length, 1)
      assert.deepEqual(outputCalls(fixture, 'clear-output')[0]?.payload, { channel: 'git' })
      // The pre-clear read is not written once it lands.
      replies[1]?.resolve({ entries: [entry(2)], cursor: 2, truncated: false })
      await flush()
      let state = runtime.store.getState()
      assert.deepEqual(state.output.git.lines, [])
      assert.equal(state.output.git.cursor, 0)
      assert.equal(state.output.git.truncated, false)
      assert.equal(state.output.git.clearing, false)

      runtime.store.dispatch({ type: 'output/refresh-requested', channel: 'git' })
      assert.equal(fixture.calls.at(-1)?.payload?.since, 0)
      replies[2]?.resolve({ entries: [entry(3)], cursor: 3, truncated: false })
      await flush()
      state = runtime.store.getState()
      assert.deepEqual(state.output.git.lines, [entry(3)])

      clearResult = 'reject'
      runtime.store.dispatch({ type: 'output/clear-requested', channel: 'git' })
      await flush()
      state = runtime.store.getState()
      assert.deepEqual(state.output.git.lines, [entry(3)])
      assert.equal(state.output.git.failure?.code, 'git-command-failed')
      assert.equal(state.output.git.clearing, false)
    } finally {
      runtime.dispose()
    }
  })

  it('classifies cancelled failures and aborts/disposes active work', async () => {
    const cancelled = outputFixture(() =>
      Promise.reject(makeFailure('cancelled', 'The request was cancelled.')),
    )
    try {
      cancelled.runtime.store.dispatch({ type: 'output/visibility-set', visible: true })
      await flush()
      const state = cancelled.runtime.store.getState()
      assert.equal(state.output.git.failure, null)
      assert.equal(state.output.git.loading, false)
      assert.equal(state.output.git.inFlight, false)
    } finally {
      cancelled.runtime.dispose()
    }

    const pending = deferred<unknown>()
    const disposing = outputFixture(() => pending.promise)
    disposing.runtime.store.dispatch({ type: 'output/visibility-set', visible: true })
    const inFlight = disposing.calls[0]
    disposing.runtime.dispose()
    assert.equal(inFlight?.signal?.aborted, true)
    pending.resolve({ entries: [entry(1)], cursor: 1, truncated: false })
    await flush()
    const state = disposing.runtime.store.getState()
    assert.deepEqual(state.output.git.lines, [])

    const stale = outputFixture(() => Promise.resolve({}))
    await stale.runtime.reads.output.read({
      type: 'read-output',
      channel: 'git',
      requestId: 99,
      cursor: 0,
    })
    await stale.runtime.reads.output.clear({
      type: 'clear-output',
      channel: 'git',
      clearId: 99,
    })
    assert.equal(stale.calls.length, 0)
  })
})

function readExpansionEffect(state: PanelState): ReadCommitExpansionEffect {
  const entry = state.expansion.expanded.get(commit.oid)
  return {
    type: 'read-commit-expansion',
    scope: {
      repoKey: state.repository.key,
      repoId: state.repository.repoId,
      epoch: state.repository.epoch,
      operationId: null,
    },
    oid: commit.oid,
    requestId: entry?.requestId ?? 0,
  }
}

function loadedExpansion(
  state: PanelState,
  overrides: Partial<{
    repoKey: string | null
    oid: string
    requestId: number
    epoch: number
    files: readonly CommitFileRow[]
    truncated: boolean
  }> = {},
): PanelEvent {
  return {
    type: 'expansion/load-succeeded',
    repoKey: state.repository.key,
    oid: commit.oid,
    requestId: state.expansion.expanded.get(commit.oid)?.requestId ?? 0,
    epoch: state.repository.epoch,
    files: [{ ...changedFile, kind: 'commit' }],
    truncated: true,
    ...overrides,
  }
}

function failedExpansion(
  state: PanelState,
  overrides: Partial<{
    repoKey: string | null
    oid: string
    requestId: number
    epoch: number
  }> = {},
): PanelEvent {
  return {
    type: 'expansion/load-failed',
    repoKey: state.repository.key,
    oid: commit.oid,
    requestId: state.expansion.expanded.get(commit.oid)?.requestId ?? 0,
    epoch: state.repository.epoch,
    failure: { code: 'git-command-failed', message: 'bad' },
    ...overrides,
  }
}

function expansionFixture(handler: FakeHandler): Fixture {
  const fixture = createFixture(handler)
  fixture.runtime.store.dispatch({ type: 'repository/changed', key, repoId })
  return fixture
}

function expansionEntry(fixture: Fixture) {
  return fixture.runtime.store.getState().expansion.expanded.get(commit.oid)
}

describe('commit expansion model', () => {
  it('opens once with a scoped read, retries, cancels on close and clear, and rejects stale answers', () => {
    let state = stateWithRepository()
    const opened = transitionPanel(state, { type: 'expansion/open-requested', oid: commit.oid })
    state = opened.state
    assert.deepEqual(state.expansion.expanded.get(commit.oid), {
      loading: true,
      failure: null,
      files: [],
      truncated: false,
      requestId: 1,
    })
    assert.deepEqual(opened.effects, [readExpansionEffect(state)])
    assert.deepEqual(opened.effects, [
      {
        type: 'read-commit-expansion',
        scope: { repoKey: key, repoId, epoch: 1, operationId: null },
        oid: commit.oid,
        requestId: 1,
      },
    ])
    const duplicate = transitionPanel(state, {
      type: 'expansion/open-requested',
      oid: commit.oid,
    })
    assert.equal(duplicate.state, state)
    assert.deepEqual(duplicate.effects, [])

    const stale: PanelEvent[] = [
      loadedExpansion(state, { repoKey: keyB }),
      loadedExpansion(state, { epoch: state.repository.epoch + 1 }),
      loadedExpansion(state, {
        requestId: (state.expansion.expanded.get(commit.oid)?.requestId ?? 0) + 1,
      }),
      failedExpansion(state, { repoKey: keyB }),
      failedExpansion(state, { epoch: state.repository.epoch + 1 }),
      failedExpansion(state, {
        requestId: (state.expansion.expanded.get(commit.oid)?.requestId ?? 0) + 1,
      }),
    ]
    for (const event of stale) assert.equal(transition(state, event), state)

    state = transition(state, loadedExpansion(state))
    assert.equal(state.expansion.expanded.get(commit.oid)?.loading, false)
    assert.deepEqual(state.expansion.expanded.get(commit.oid)?.files, [
      { ...changedFile, kind: 'commit' },
    ])
    assert.equal(state.expansion.expanded.get(commit.oid)?.truncated, true)
    assert.equal(state.expansion.expanded.get(commit.oid)?.failure, null)

    const retried = transitionPanel(state, {
      type: 'expansion/retry-requested',
      oid: commit.oid,
    })
    state = retried.state
    assert.equal(state.expansion.expanded.get(commit.oid)?.loading, true)
    assert.equal(state.expansion.expanded.get(commit.oid)?.requestId, 2)
    assert.deepEqual(retried.effects, [readExpansionEffect(state)])
    assert.deepEqual(state.expansion.expanded.get(commit.oid)?.files, [])
    assert.equal(state.expansion.expanded.get(commit.oid)?.truncated, false)

    state = transition(state, failedExpansion(state))
    assert.equal(state.expansion.expanded.get(commit.oid)?.loading, false)
    assert.equal(state.expansion.expanded.get(commit.oid)?.failure?.code, 'git-command-failed')
    assert.deepEqual(state.expansion.expanded.get(commit.oid)?.files, [])
    assert.equal(state.expansion.expanded.get(commit.oid)?.truncated, false)

    // A cancelled/failed read for a closed entry never applies.
    const answer = loadedExpansion(state)
    const closed = transitionPanel(state, { type: 'expansion/close-requested', oid: commit.oid })
    assert.deepEqual(closed.effects, [
      { type: 'cancel-commit-expansion', oid: commit.oid, requestId: 2 },
    ])
    assert.equal(closed.state.expansion.expanded.has(commit.oid), false)
    assert.equal(transition(closed.state, answer), closed.state)

    const reopened = transitionPanel(closed.state, {
      type: 'expansion/open-requested',
      oid: commit.oid,
    })
    const cleared = transitionPanel(reopened.state, { type: 'expansion/clear' })
    assert.deepEqual(cleared.effects, [{ type: 'cancel-all-commit-expansions' }])
    assert.equal(cleared.state.expansion.expanded.size, 0)
    assert.equal(transition(cleared.state, loadedExpansion(reopened.state)), cleared.state)
    const emptyClear = transitionPanel(cleared.state, { type: 'expansion/clear' })
    assert.equal(emptyClear.state, cleared.state)
    assert.deepEqual(emptyClear.effects, [])
  })

  it('clears expanded commits on a repository switch and rejects the old scope', () => {
    let state = stateWithRepository()
    state = transition(state, { type: 'expansion/open-requested', oid: commit.oid })
    const stale = loadedExpansion(state)
    const switched = transitionPanel(state, {
      type: 'repository/changed',
      key: keyB,
      repoId: 'idB',
    })
    assert.equal(switched.state.expansion.expanded.size, 0)
    assert.deepEqual(
      switched.effects.map((effect) => effect.type),
      ['invalidate-stale', 'cancel-all-commit-expansions'],
    )
    assert.equal(transition(switched.state, stale), switched.state)

    const reopened = transitionPanel(switched.state, {
      type: 'expansion/open-requested',
      oid: commit.oid,
    })
    assert.equal(reopened.state.expansion.expanded.get(commit.oid)?.requestId, 2)
    assert.deepEqual(reopened.effects, [
      {
        type: 'read-commit-expansion',
        scope: { repoKey: keyB, repoId: 'idB', epoch: 2, operationId: null },
        oid: commit.oid,
        requestId: 2,
      },
    ])
  })
})

describe('commit expansion read runtime', () => {
  it('reads sorted files and truncation once, and keeps failure semantics', async () => {
    const pending = deferred<unknown>()
    const fixture = expansionFixture(() => pending.promise)
    fixture.runtime.store.dispatch({ type: 'expansion/open-requested', oid: commit.oid })
    assert.equal(fixture.calls.length, 1)
    assert.equal(fixture.calls[0]?.op, 'commit-details')
    assert.deepEqual(fixture.calls[0]?.payload, { oid: commit.oid, repoId })
    assert.equal(fixture.calls[0]?.signal?.aborted, false)

    // Reopening or reusing the current effect is idempotent.
    fixture.runtime.store.dispatch({ type: 'expansion/open-requested', oid: commit.oid })
    const state = fixture.runtime.store.getState()
    const duplicate = fixture.runtime.reads.expansion.load(readExpansionEffect(state))
    assert.equal(fixture.calls.length, 1)

    pending.resolve({
      files: [
        { path: 'src/z.ts', letter: 'M' },
        { path: 'src/a10.ts', letter: 'A' },
        { path: 'src/a2.ts', letter: 'D' },
      ],
      truncated: true,
    })
    await duplicate
    await flush()
    const entry = expansionEntry(fixture)
    assert.equal(entry?.loading, false)
    assert.equal(entry?.failure, null)
    assert.equal(entry?.truncated, true)
    assert.deepEqual(
      entry?.files.map((file) => ({ path: file.path, letter: file.letter, kind: file.kind })),
      [
        { path: 'src/a2.ts', letter: 'D', kind: 'commit' },
        { path: 'src/a10.ts', letter: 'A', kind: 'commit' },
        { path: 'src/z.ts', letter: 'M', kind: 'commit' },
      ],
    )

    let failure = true
    const failing = expansionFixture(() => {
      if (failure) return Promise.reject(makeFailure('git-command-failed', 'bad'))
      return Promise.resolve({ files: [changedFile], truncated: false })
    })
    failing.runtime.store.dispatch({ type: 'expansion/open-requested', oid: commit.oid })
    await flush()
    let failed = expansionEntry(failing)
    assert.equal(failed?.loading, false)
    assert.equal(failed?.failure?.code, 'git-command-failed')
    assert.deepEqual(failed?.files, [])
    assert.equal(failed?.truncated, false)

    failure = false
    failing.runtime.store.dispatch({ type: 'expansion/retry-requested', oid: commit.oid })
    await flush()
    failed = expansionEntry(failing)
    assert.equal(failing.calls.length, 2)
    assert.equal(failed?.loading, false)
    assert.equal(failed?.failure, null)
    assert.deepEqual(failed?.files, [{ ...changedFile, kind: 'commit' }])
    assert.equal(failed?.truncated, false)

    const cancelled = expansionFixture(() =>
      Promise.reject(makeFailure('cancelled', 'The request was cancelled.')),
    )
    cancelled.runtime.store.dispatch({ type: 'expansion/open-requested', oid: commit.oid })
    await flush()
    const pendingEntry = expansionEntry(cancelled)
    assert.equal(pendingEntry?.loading, true)
    assert.equal(pendingEntry?.failure, null)
  })

  it('aborts on collapse, replaces a retried request and drops its old answer', async () => {
    const replies: Deferred<unknown>[] = []
    const fixture = expansionFixture(() => {
      const reply = deferred<unknown>()
      replies.push(reply)
      return reply.promise
    })
    fixture.runtime.store.dispatch({ type: 'expansion/open-requested', oid: commit.oid })
    const first = fixture.calls[0]
    fixture.runtime.store.dispatch({ type: 'expansion/close-requested', oid: commit.oid })
    assert.equal(first?.signal?.aborted, true)
    replies[0]?.resolve({ files: [changedFile], truncated: false })
    await flush()
    assert.equal(expansionEntry(fixture), undefined)

    fixture.runtime.store.dispatch({ type: 'expansion/open-requested', oid: commit.oid })
    assert.equal(fixture.calls.length, 2)
    const second = fixture.calls[1]
    fixture.runtime.store.dispatch({ type: 'expansion/retry-requested', oid: commit.oid })
    assert.equal(second?.signal?.aborted, true)
    assert.equal(fixture.calls.length, 3)
    replies[1]?.resolve({ files: [changedFile], truncated: false })
    await flush()
    const retried = expansionEntry(fixture)
    assert.equal(retried?.loading, true)
    assert.deepEqual(retried?.files, [])

    replies[2]?.resolve({
      files: [
        { path: 'src/b.ts', letter: 'M' },
        { path: 'src/a.ts', letter: 'A' },
      ],
      truncated: false,
    })
    await flush()
    const loaded = expansionEntry(fixture)
    assert.equal(loaded?.loading, false)
    assert.deepEqual(
      loaded?.files.map((file) => file.path),
      ['src/a.ts', 'src/b.ts'],
    )
  })

  it('aborts on repository switch, clear and dispose, and ignores stale effects', async () => {
    const pending = deferred<unknown>()
    const fixture = expansionFixture(() => pending.promise)
    fixture.runtime.store.dispatch({ type: 'expansion/open-requested', oid: commit.oid })
    const inFlight = fixture.calls[0]
    fixture.runtime.store.dispatch({ type: 'repository/changed', key: keyB, repoId: 'idB' })
    assert.equal(inFlight?.signal?.aborted, true)
    pending.resolve({ files: [changedFile], truncated: false })
    await flush()
    const switched = fixture.runtime.store.getState()
    assert.equal(switched.repository.key, keyB)
    assert.equal(switched.expansion.expanded.size, 0)

    const clearPending = deferred<unknown>()
    const clearFixture = expansionFixture(() => clearPending.promise)
    clearFixture.runtime.store.dispatch({ type: 'expansion/open-requested', oid: commit.oid })
    const clearing = clearFixture.calls[0]
    clearFixture.runtime.store.dispatch({ type: 'expansion/clear' })
    assert.equal(clearing?.signal?.aborted, true)
    clearPending.resolve({ files: [changedFile], truncated: false })
    await flush()
    assert.equal(clearFixture.runtime.store.getState().expansion.expanded.size, 0)

    const disposing = expansionFixture(() => new Promise(() => {}))
    disposing.runtime.store.dispatch({ type: 'expansion/open-requested', oid: commit.oid })
    const disposedCall = disposing.calls[0]
    disposing.runtime.dispose()
    assert.equal(disposedCall?.signal?.aborted, true)

    const stale = expansionFixture(() => Promise.resolve({}))
    const before = stale.runtime.store.getState()
    const scope = {
      repoKey: key,
      repoId,
      epoch: before.repository.epoch,
      operationId: null,
    }
    await stale.runtime.reads.expansion.load({
      type: 'read-commit-expansion',
      scope: { ...scope, repoKey: keyB },
      oid: commit.oid,
      requestId: 1,
    })
    await stale.runtime.reads.expansion.load({
      type: 'read-commit-expansion',
      scope: { ...scope, repoId: 'idB' },
      oid: commit.oid,
      requestId: 1,
    })
    await stale.runtime.reads.expansion.load({
      type: 'read-commit-expansion',
      scope: { ...scope, epoch: before.repository.epoch + 1 },
      oid: commit.oid,
      requestId: 1,
    })
    await stale.runtime.reads.expansion.load({
      type: 'read-commit-expansion',
      scope,
      oid: commit.oid,
      requestId: 1,
    })
    assert.equal(stale.calls.length, 0)
  })
})

describe('card read hook boundaries', () => {
  it('keeps state, guards and RPC out of details and output hooks', async () => {
    const details = await readFile(
      new URL('../src/client/panel/hooks/useCommitDetails.ts', import.meta.url),
      'utf8',
    )
    for (const forbidden of [
      'useState',
      'useRef',
      'useEffect',
      'useLayoutEffect',
      'useRequestGuard',
      'AbortController',
      'repositoryCall',
    ]) {
      assert.equal(details.includes(forbidden), false, `details hook must not contain ${forbidden}`)
    }
    const log = await readFile(
      new URL('../src/client/panel/hooks/useOutputLog.ts', import.meta.url),
      'utf8',
    )
    for (const forbidden of [
      'useState',
      'useRef',
      'useEffect',
      'useRequestGuard',
      'AbortController',
      'setInterval',
      'setTimeout',
      'sessionCall',
      "'output'",
      'clear-output',
    ]) {
      assert.equal(log.includes(forbidden), false, `output log hook must not contain ${forbidden}`)
    }
    const channels = await readFile(
      new URL('../src/client/panel/hooks/useOutputChannels.ts', import.meta.url),
      'utf8',
    )
    for (const forbidden of [
      'useState',
      'useRef',
      'useEffect',
      'useRequestGuard',
      'AbortController',
      'setInterval',
      'sessionCall',
    ]) {
      assert.equal(
        channels.includes(forbidden),
        false,
        `output channels hook must not contain ${forbidden}`,
      )
    }
    const expansion = await readFile(
      new URL('../src/client/panel/hooks/useCommitExpansion.ts', import.meta.url),
      'utf8',
    )
    for (const forbidden of [
      'useState',
      'useRef',
      'useEffect',
      'useLayoutEffect',
      'useRequestGuard',
      'AbortController',
      'repositoryCall',
      'sessionCall',
      'runtime.track',
      'dispatchResult',
      'toFailure',
      'sortChangeEntries',
      'commit-details',
    ]) {
      assert.equal(
        expansion.includes(forbidden),
        false,
        `expansion hook must not contain ${forbidden}`,
      )
    }
  })
})
