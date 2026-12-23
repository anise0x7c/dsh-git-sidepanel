import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { makeFailure } from '../src/client/data/caller.ts'
import type { PanelEvent, PanelState } from '../src/client/panel/panel-model.ts'
import { INITIAL_PANEL_STATE, transitionPanel } from '../src/client/panel/panel-model.ts'
import { createPanelRuntime } from '../src/client/panel/panel-runtime.ts'
import type {
  BranchInfo,
  CallOptions,
  CommitSummary,
  GraphReferences,
  HistoryResult,
  RemoteBranchInfo,
  RepositoriesResult,
  RepositoryEntry,
  RepositoryStatus,
  SessionCall,
  StatusResult,
  WatchState,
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

type FakeHandler = (
  op: string,
  payload: Record<string, unknown> | undefined,
  options: CallOptions | undefined,
) => Promise<unknown>

function fakeSession(handler: FakeHandler): SessionCall {
  return ((op: string, payload?: Record<string, unknown>, options?: CallOptions) =>
    handler(op, payload, options)) as unknown as SessionCall
}

const repoA: RepositoryEntry = {
  repoId: 'idA',
  name: 'a',
  root: '/work/a',
  relativePath: 'a',
  containsSession: true,
  kind: 'repository',
}

const repoB: RepositoryEntry = {
  repoId: 'idB',
  name: 'b',
  root: '/work/b',
  relativePath: 'b',
  containsSession: false,
  kind: 'repository',
}

function statusOf(root: string): StatusResult {
  const repo: RepositoryStatus = {
    root,
    cwd: '/work',
    branch: 'main',
    detached: false,
    unborn: false,
    upstream: null,
    ahead: 0,
    behind: 0,
    headOid: 'abc123',
  }
  return { repo, files: [] }
}

function commit(oid: string): CommitSummary {
  return {
    oid,
    shortOid: oid.slice(0, 7),
    author: 'A',
    authoredAt: 1,
    refs: '',
    parents: [],
    subject: `subject ${oid}`,
  }
}

const refs: GraphReferences = {
  current: { id: 'refs/heads/main', name: 'main', revision: 'abc123' },
  remote: null,
  base: null,
}

const emptyRefs: GraphReferences = { current: null, remote: null, base: null }

function history(
  commits: readonly CommitSummary[],
  overrides: Partial<HistoryResult> = {},
): HistoryResult {
  return {
    commits: [...commits],
    hasMore: false,
    references: refs,
    ...overrides,
  }
}

function watch(watching: boolean, worktree: number, references: number): WatchState {
  return { watching, worktree, references }
}

function stateAfterRepository(key: string, repoId: string): PanelState {
  return transitionPanel(INITIAL_PANEL_STATE, {
    type: 'repository/changed',
    key,
    repoId,
  }).state
}

function transition(state: PanelState, event: PanelEvent): PanelState {
  return transitionPanel(state, event).state
}

describe('repository discovery model', () => {
  it('drops stale discovery answers and applies only the newest request', () => {
    let state = transition(INITIAL_PANEL_STATE, { type: 'discovery/load-started' })
    assert.equal(state.discovery.requestId, 1)
    assert.equal(state.discovery.loading, true)
    state = transition(state, { type: 'discovery/load-started' })
    assert.equal(state.discovery.requestId, 2)

    const stale = transition(state, {
      type: 'discovery/load-succeeded',
      requestId: 1,
      value: { sessionDirectory: '/stale', repositories: [repoA], truncated: true },
    })
    assert.equal(stale, state)
    assert.equal(stale.discovery.repositories.length, 0)
    assert.equal(stale.repository.key, null)

    const fresh = transition(state, {
      type: 'discovery/load-succeeded',
      requestId: 2,
      value: { sessionDirectory: '/work', repositories: [repoB, repoA], truncated: true },
    })
    assert.equal(fresh.discovery.loading, false)
    assert.equal(fresh.discovery.sessionDirectory, '/work')
    assert.equal(fresh.discovery.truncated, true)
    assert.deepEqual(
      fresh.discovery.repositories.map((entry) => entry.root),
      ['/work/a', '/work/b'],
    )
    // The containing-session repository wins over the first sorted entry.
    assert.deepEqual(fresh.repository, { key: '/work/a', repoId: 'idA', epoch: 1 })
    assert.equal(fresh.discovery.pendingSelection, null)
  })

  it('prefers a requested identity, reports a missing selection once and keeps failures out of the list', () => {
    let state = stateAfterRepository('/work/a', 'idA')
    state = transition(state, {
      type: 'discovery/load-started',
    })
    const loaded = transitionPanel(state, {
      type: 'discovery/load-succeeded',
      requestId: 1,
      value: { sessionDirectory: '/work', repositories: [repoA, repoB], truncated: false },
      prefer: 'idB',
    })
    assert.equal(loaded.state.repository.key, '/work/b')
    assert.equal(loaded.state.repository.repoId, 'idB')
    assert.equal(loaded.state.repository.epoch, 2)
    assert.equal(loaded.effects.filter((effect) => effect.type === 'notify').length, 0)

    state = transition(loaded.state, { type: 'discovery/load-started' })
    const missing = transitionPanel(state, {
      type: 'discovery/load-succeeded',
      requestId: 2,
      value: { sessionDirectory: '/work', repositories: [repoA], truncated: false },
    })
    assert.equal(missing.state.repository.key, '/work/a')
    assert.equal(missing.state.discovery.missingReported, true)
    assert.equal(missing.effects.filter((effect) => effect.type === 'notify').length, 1)
    assert.deepEqual(
      missing.effects.find((effect) => effect.type === 'notify'),
      { type: 'notify', notice: 'repositories.missing', success: false },
    )

    // A failed read keeps the previous list and selection and clears loading.
    state = transition(missing.state, { type: 'discovery/load-started' })
    const failed = transitionPanel(state, {
      type: 'discovery/load-failed',
      requestId: 3,
      failure: { code: 'failed', message: 'nope' },
    })
    assert.equal(failed.state.discovery.loading, false)
    assert.equal(failed.state.discovery.failure?.code, 'failed')
    assert.equal(failed.state.discovery.repositories.length, 1)
    assert.equal(failed.state.repository.key, '/work/a')

    // A cancelled current request only clears loading; an older one is ignored.
    state = transition(failed.state, { type: 'discovery/load-started' })
    assert.equal(
      transition(state, { type: 'discovery/load-cancelled', requestId: 3 }).discovery.loading,
      true,
    )
    assert.equal(
      transition(state, { type: 'discovery/load-cancelled', requestId: 4 }).discovery.loading,
      false,
    )
  })

  it('queues a selection while a write holds the lock and replays it atomically', () => {
    let state = stateAfterRepository('/work/a', 'idA')
    state = transition(state, { type: 'discovery/load-started' })
    state = transition(state, {
      type: 'discovery/load-succeeded',
      requestId: 1,
      value: { sessionDirectory: '/work', repositories: [repoA, repoB], truncated: false },
    })
    state = transition(state, { type: 'changes/operation-start', name: 'stage' })
    state = transition(state, {
      type: 'discovery/load-started',
    })
    const queued = transitionPanel(state, {
      type: 'discovery/load-succeeded',
      requestId: 2,
      value: { sessionDirectory: '/work', repositories: [repoB], truncated: false },
    })
    assert.equal(queued.state.repository.key, '/work/a')
    assert.deepEqual(queued.state.discovery.pendingSelection, { key: '/work/b', repoId: 'idB' })
    assert.equal(queued.state.discovery.repositories.length, 1)

    const finished = transitionPanel(queued.state, {
      type: 'changes/operation-finished',
      operationId: 1,
      epoch: 1,
    })
    assert.equal(finished.state.changes.busy, null)
    assert.equal(finished.state.repository.key, '/work/b')
    assert.equal(finished.state.repository.repoId, 'idB')
    assert.equal(finished.state.discovery.pendingSelection, null)
    assert.equal(finished.state.status.status, null)
    assert.equal(finished.state.history.graph, null)
    assert.equal(finished.state.history.graphLoading, true)
    assert.equal(
      finished.effects.some((effect) => effect.type === 'invalidate-stale'),
      true,
    )
  })

  it('switches only to a listed repository when idle and ignores selection while busy', () => {
    let state = transition(INITIAL_PANEL_STATE, { type: 'discovery/load-started' })
    state = transition(state, {
      type: 'discovery/load-succeeded',
      requestId: 1,
      value: { sessionDirectory: '/work', repositories: [repoA, repoB], truncated: false },
    })
    const selected = transition(state, { type: 'discovery/select-requested', repoId: 'idB' })
    assert.equal(selected.repository.key, '/work/b')
    assert.equal(selected.repository.repoId, 'idB')
    assert.equal(
      transition(selected, { type: 'discovery/select-requested', repoId: 'missing' }),
      selected,
    )
    const busy = transition(selected, { type: 'changes/operation-start', name: 'stage' })
    assert.equal(transition(busy, { type: 'discovery/select-requested', repoId: 'idA' }), busy)
  })
})

describe('status model', () => {
  const key = '/work/a'
  it('scopes answers to the repository epoch and request id', () => {
    let state = stateAfterRepository(key, 'idA')
    assert.equal(state.status.loading, true)
    state = transition(state, {
      type: 'status/load-started',
      repoKey: key,
      epoch: 1,
      silent: false,
    })
    assert.equal(state.status.requestId, 1)
    assert.equal(state.status.inFlight, true)
    assert.equal(state.status.loading, true)

    state = transition(state, {
      type: 'status/queued',
      repoKey: key,
      epoch: 1,
      requestId: 1,
    })
    assert.equal(state.status.queued, true)
    const loaded = transitionPanel(state, {
      type: 'status/loaded',
      repoKey: key,
      epoch: 1,
      requestId: 1,
      status: statusOf(key),
      done: false,
    })
    assert.equal(loaded.state.status.queued, false)
    assert.equal(loaded.state.status.inFlight, true)
    assert.equal(loaded.state.status.loading, true)
    assert.equal(loaded.state.status.status?.repo.root, key)

    const finished = transition(loaded.state, {
      type: 'status/loaded',
      repoKey: key,
      epoch: 1,
      requestId: 2,
      status: statusOf(key),
      done: true,
    })
    // Request 2 was never started, so this answer is dropped.
    assert.equal(finished, loaded.state)

    const staleEpoch = transition(loaded.state, {
      type: 'status/loaded',
      repoKey: key,
      epoch: 0,
      requestId: 1,
      status: statusOf('/other'),
      done: true,
    })
    assert.equal(staleEpoch, loaded.state)

    const switched = transition(loaded.state, {
      type: 'repository/changed',
      key: '/work/b',
      repoId: 'idB',
    })
    assert.equal(switched.status.status, null)
    assert.equal(switched.status.loading, true)
    assert.equal(switched.status.inFlight, false)
    assert.equal(
      transition(switched, {
        type: 'status/loaded',
        repoKey: key,
        epoch: 1,
        requestId: 1,
        status: statusOf(key),
        done: true,
      }),
      switched,
    )
  })

  it('keeps failures on failures, clears them on success and clears them explicitly', () => {
    let state = stateAfterRepository(key, 'idA')
    state = transition(state, {
      type: 'status/load-started',
      repoKey: key,
      epoch: 1,
      silent: false,
    })
    const first = transition(state, {
      type: 'status/load-started',
      repoKey: key,
      epoch: 1,
      silent: false,
    })
    // A second start is a new request; the first result is stale.
    assert.equal(first.status.requestId, 2)
    const stale = transition(first, {
      type: 'status/loaded',
      repoKey: key,
      epoch: 1,
      requestId: 1,
      status: statusOf(key),
      done: true,
    })
    assert.equal(stale.status.status, null)

    const failed = transition(first, {
      type: 'status/load-failed',
      repoKey: key,
      epoch: 1,
      requestId: 2,
      failure: { code: 'failed', message: 'boom' },
      done: true,
    })
    assert.equal(failed.status.failure?.code, 'failed')
    assert.equal(failed.status.loading, false)
    assert.equal(failed.status.inFlight, false)

    const cleared = transition(failed, { type: 'status/failure-set', failure: null })
    assert.equal(cleared.status.failure, null)
    const retried = transition(cleared, {
      type: 'status/load-started',
      repoKey: key,
      epoch: 1,
      silent: false,
    })
    const ok = transition(retried, {
      type: 'status/loaded',
      repoKey: key,
      epoch: 1,
      requestId: 3,
      status: statusOf(key),
      done: true,
    })
    assert.equal(ok.status.failure, null)
    assert.equal(ok.status.status?.repo.root, key)
    assert.equal(ok.status.loading, false)
  })

  it('keeps state when only the repository id refreshes for the same key', () => {
    let state = stateAfterRepository(key, 'idA')
    state = transition(state, {
      type: 'status/load-started',
      repoKey: key,
      epoch: 1,
      silent: false,
    })
    state = transition(state, {
      type: 'status/loaded',
      repoKey: key,
      epoch: 1,
      requestId: 1,
      status: statusOf(key),
      done: true,
    })
    const before = state
    const refreshed = transitionPanel(state, {
      type: 'repository/changed',
      key,
      repoId: 'idA2',
    })
    assert.deepEqual(refreshed.state.repository, { key, repoId: 'idA2', epoch: 1 })
    assert.equal(refreshed.state.status, before.status)
    assert.equal(refreshed.state.history, before.history)
    assert.equal(refreshed.effects.length, 0)
  })
})

describe('status runtime queue and retries', () => {
  it('runs at most one queued follow-up and resolves every caller after it', async () => {
    const first = deferred<StatusResult>()
    const second = deferred<StatusResult>()
    const calls: string[] = []
    const runtime = createPanelRuntime()
    runtime.reads.configure({
      sessionCall: fakeSession((op, payload) => {
        calls.push(`${op}:${String(payload?.repoId)}`)
        if (op === 'status') return calls.length === 1 ? first.promise : second.promise
        return Promise.resolve({})
      }),
      notify: () => {},
      translate: (key) => key,
    })
    runtime.store.dispatch({ type: 'repository/changed', key: '/work/a', repoId: 'idA' })
    const p1 = runtime.reads.status.loadStatus()
    const p2 = runtime.reads.status.loadStatus({ silent: true })
    const p3 = runtime.reads.status.loadStatus({ silent: false })
    assert.equal(p2, p1)
    assert.equal(p3, p1)
    assert.equal(calls.length, 1)
    assert.equal(runtime.store.getState().status.queued, true)

    let p1Done = false
    void p1.then(() => {
      p1Done = true
    })
    first.resolve(statusOf('/work/a'))
    await flush()
    assert.equal(p1Done, false)
    assert.equal(calls.length, 2)
    assert.equal(runtime.store.getState().status.status?.repo.root, '/work/a')
    assert.equal(runtime.store.getState().status.loading, true)

    second.resolve(statusOf('/work/a'))
    await p1
    assert.equal(p1Done, true)
    assert.equal(calls.length, 2)
    assert.equal(runtime.store.getState().status.loading, false)
    assert.equal(runtime.store.getState().status.inFlight, false)
    assert.equal(runtime.store.getState().status.queued, false)
    assert.equal(calls[0], 'status:idA')
  })

  it('reports a failed read and retries with a fresh status request', async () => {
    let fail = true
    const runtime = createPanelRuntime()
    runtime.reads.configure({
      sessionCall: fakeSession(() =>
        fail ? Promise.reject(makeFailure('failed', 'boom')) : Promise.resolve(statusOf('/work/a')),
      ),
    })
    runtime.store.dispatch({ type: 'repository/changed', key: '/work/a', repoId: 'idA' })
    await runtime.reads.status.loadStatus({ silent: true })
    assert.equal(runtime.store.getState().status.failure?.code, 'failed')
    assert.equal(runtime.store.getState().status.loading, false)

    fail = false
    runtime.reads.status.setFailure(null)
    await runtime.reads.status.loadStatus()
    assert.equal(runtime.store.getState().status.failure, null)
    assert.equal(runtime.store.getState().status.status?.repo.root, '/work/a')
  })

  it('drops an old epoch answer and starts a fresh read for the new repository', async () => {
    const oldRead = deferred<StatusResult>()
    const newRead = deferred<StatusResult>()
    let statusCalls = 0
    const runtime = createPanelRuntime()
    runtime.reads.configure({
      sessionCall: fakeSession((op, payload) => {
        if (op !== 'status') return Promise.resolve({})
        statusCalls += 1
        return payload?.repoId === 'idA' ? oldRead.promise : newRead.promise
      }),
    })
    runtime.store.dispatch({ type: 'repository/changed', key: '/work/a', repoId: 'idA' })
    const oldPromise = runtime.reads.status.loadStatus()
    runtime.store.dispatch({ type: 'repository/changed', key: '/work/b', repoId: 'idB' })
    const newPromise = runtime.reads.status.loadStatus()
    assert.equal(statusCalls, 2)
    oldRead.resolve(statusOf('/work/a'))
    await oldPromise
    await flush()
    assert.equal(runtime.store.getState().repository.key, '/work/b')
    assert.equal(runtime.store.getState().status.status, null)
    newRead.resolve(statusOf('/work/b'))
    await newPromise
    assert.equal(runtime.store.getState().status.status?.repo.root, '/work/b')
  })

  it('recovers a renewed repository identity once without clearing read state', async () => {
    let statusCalls = 0
    const calls: string[] = []
    const runtime = createPanelRuntime()
    runtime.reads.configure({
      sessionCall: fakeSession((op, payload) => {
        calls.push(`${op}:${String(payload?.repoId)}`)
        if (op === 'status') {
          statusCalls += 1
          if (statusCalls === 1) return Promise.reject(makeFailure('repository-not-found', 'old'))
          return Promise.resolve(statusOf('/work/a'))
        }
        if (op === 'repositories') {
          return Promise.resolve<RepositoriesResult>({
            sessionDirectory: '/work',
            repositories: [{ ...repoA, repoId: 'idA2' }],
            truncated: false,
          })
        }
        return Promise.resolve({})
      }),
    })
    runtime.store.dispatch({ type: 'repository/changed', key: '/work/a', repoId: 'idA' })
    const loaded = runtime.reads.status.loadStatus()
    await loaded
    const state = runtime.store.getState()
    assert.equal(state.repository.key, '/work/a')
    assert.equal(state.repository.repoId, 'idA2')
    assert.equal(state.repository.epoch, 1)
    assert.equal(state.status.status?.repo.root, '/work/a')
    assert.equal(state.status.failure, null)
    assert.equal(calls.includes('status:idA2'), true)
  })
})

describe('history model', () => {
  const key = '/work/a'
  const base = stateAfterRepository(key, 'idA')

  it('drops stale graph, references and paging answers by generation or request id', () => {
    let state = transition(base, { type: 'history/graph-started', repoKey: key, epoch: 1 })
    const generation = state.history.generation
    assert.equal(state.history.graphLoading, true)
    const stale = transition(state, {
      type: 'history/graph-loaded',
      repoKey: key,
      epoch: 1,
      generation: generation - 1,
      value: history([commit('abc')]),
    })
    assert.equal(stale.history.graph, null)
    const loaded = transitionPanel(state, {
      type: 'history/graph-loaded',
      repoKey: key,
      epoch: 1,
      generation,
      value: history([commit('abc'), commit('def')], {
        hasMore: true,
        limit: 2,
      }),
    })
    assert.equal(loaded.state.history.graphLoading, false)
    assert.equal(loaded.state.history.graph?.length, 2)
    assert.equal(loaded.state.history.hasMore, false)
    assert.equal(loaded.state.history.offset, 2)
    assert.equal(loaded.state.history.limit, 2)

    // References answers are dropped when a newer graph generation started.
    state = transition(loaded.state, {
      type: 'history/references-started',
      repoKey: key,
      epoch: 1,
    })
    const refRequest = state.history.referencesRequestId
    const refGeneration = state.history.generation
    state = transition(state, { type: 'history/graph-started', repoKey: key, epoch: 1 })
    const staleRefs = transition(state, {
      type: 'history/references-loaded',
      repoKey: key,
      epoch: 1,
      generation: refGeneration,
      requestId: refRequest,
      references: refs,
    })
    assert.equal(staleRefs, state)
    const current = transition(state, {
      type: 'history/references-started',
      repoKey: key,
      epoch: 1,
    })
    const currentRefs = transition(current, {
      type: 'history/references-loaded',
      repoKey: key,
      epoch: 1,
      generation: current.history.generation,
      requestId: current.history.referencesRequestId,
      references: refs,
    })
    assert.equal(currentRefs.history.references?.current?.revision, 'abc123')
  })

  it('appends older pages within the limit, skips duplicates and drops old generations', () => {
    let state = transition(base, { type: 'history/graph-started', repoKey: key, epoch: 1 })
    const firstGen = state.history.generation
    state = transition(state, {
      type: 'history/graph-loaded',
      repoKey: key,
      epoch: 1,
      generation: firstGen,
      value: history([commit('c1'), commit('c2')], { hasMore: true, limit: 4 }),
    })
    assert.equal(state.history.hasMore, true)
    assert.equal(state.history.offset, 2)

    const requested = transition(state, {
      type: 'history/more-requested',
      repoKey: key,
      epoch: 1,
    })
    assert.equal(requested.history.moreLoading, true)
    const requestId = requested.history.moreRequestId
    const staleGeneration = transition(requested, {
      type: 'history/more-loaded',
      repoKey: key,
      epoch: 1,
      generation: firstGen - 1,
      requestId,
      value: history([commit('c3'), commit('c4')], { hasMore: true, limit: 4 }),
    })
    assert.equal(staleGeneration.history.graph?.length, 2)
    // A failed page keeps loaded rows and offers retry.
    const failed = transition(requested, {
      type: 'history/more-failed',
      repoKey: key,
      epoch: 1,
      generation: firstGen,
      requestId,
      failure: { code: 'failed', message: 'nope' },
    })
    assert.equal(failed.history.graph?.length, 2)
    assert.equal(failed.history.moreLoading, false)
    assert.equal(failed.history.moreFailure?.code, 'failed')

    const retried = transition(failed, {
      type: 'history/more-requested',
      repoKey: key,
      epoch: 1,
    })
    assert.equal(retried.history.moreRequestId, requestId + 1)
    const loaded = transition(retried, {
      type: 'history/more-loaded',
      repoKey: key,
      epoch: 1,
      generation: firstGen,
      requestId: requestId + 1,
      value: history([commit('c2'), commit('c3'), commit('c4')], {
        hasMore: true,
        limit: 4,
      }),
    })
    assert.deepEqual(
      loaded.history.graph?.map((entry) => entry.oid),
      ['c1', 'c2', 'c3', 'c4'],
    )
    assert.equal(loaded.history.offset, 5)
    assert.equal(loaded.history.limit, 4)
    assert.equal(loaded.history.hasMore, false)
    assert.equal(loaded.history.truncated, true)
    assert.equal(loaded.history.moreLoading, false)

    // Reaching the limit offers no further page.
    const over = transition(loaded, {
      type: 'history/more-requested',
      repoKey: key,
      epoch: 1,
    })
    assert.equal(over, loaded)
  })

  it('treats not-a-repository as an empty graph and keeps other failures with loaded rows', () => {
    let state = transition(base, { type: 'history/graph-started', repoKey: key, epoch: 1 })
    state = transition(state, {
      type: 'history/graph-loaded',
      repoKey: key,
      epoch: 1,
      generation: state.history.generation,
      value: history([commit('c1')]),
    })
    state = transition(state, { type: 'history/graph-started', repoKey: key, epoch: 1 })
    assert.equal(state.history.graphLoading, true)
    assert.equal(state.history.graph?.length, 1)
    const failed = transition(state, {
      type: 'history/graph-failed',
      repoKey: key,
      epoch: 1,
      generation: state.history.generation,
      failure: { code: 'repository-not-found' },
    })
    assert.equal(failed.history.graph?.length, 1)
    assert.equal(failed.history.graphLoading, false)
    assert.equal(failed.history.graphFailure?.code, 'repository-not-found')

    const notRepo = transition(state, {
      type: 'history/graph-failed',
      repoKey: key,
      epoch: 1,
      generation: state.history.generation,
      failure: { code: 'not-a-repository' },
    })
    assert.equal(notRepo.history.graph?.length, 0)
    assert.equal(notRepo.history.references, null)
    assert.equal(notRepo.history.graphFailure, null)
    assert.equal(notRepo.history.offset, 0)
  })

  it('clears history on a switch and preserves it on a same-key identity refresh', () => {
    let state = transition(base, { type: 'history/graph-started', repoKey: key, epoch: 1 })
    state = transition(state, {
      type: 'history/graph-loaded',
      repoKey: key,
      epoch: 1,
      generation: state.history.generation,
      value: history([commit('c1')]),
    })
    const before = state
    const refreshed = transition(state, {
      type: 'repository/changed',
      key,
      repoId: 'idA2',
    })
    assert.equal(refreshed.history, before.history)
    assert.equal(refreshed.history.graph?.length, 1)
    const switched = transition(state, {
      type: 'repository/changed',
      key: '/work/b',
      repoId: 'idB',
    })
    assert.equal(switched.history.graph, null)
    assert.equal(switched.history.references, null)
    assert.equal(switched.history.graphLoading, true)
    assert.equal(switched.history.offset, 0)
    assert.equal(switched.history.generation, before.history.generation + 1)
  })

  it('discards a fresh graph answer for the old epoch after a switch', () => {
    let state = stateAfterRepository(key, 'idA')
    state = transition(state, { type: 'history/graph-started', repoKey: key, epoch: 1 })
    const generation = state.history.generation
    const switched = transition(state, {
      type: 'repository/changed',
      key: '/work/b',
      repoId: 'idB',
    })
    const stale = transition(switched, {
      type: 'history/graph-loaded',
      repoKey: key,
      epoch: 1,
      generation,
      value: history([commit('c1')]),
    })
    assert.equal(stale, switched)
    assert.equal(stale.history.graph, null)
  })
})

describe('history runtime loaders', () => {
  it('pages with offset/generation, deduplicates and keeps retry state', async () => {
    const calls: Array<{ op: string; offset: unknown; repoId: unknown }> = []
    let page = 0
    const runtime = createPanelRuntime()
    runtime.reads.configure({
      sessionCall: fakeSession((op, payload) => {
        calls.push({ op, offset: payload?.offset, repoId: payload?.repoId })
        if (op === 'history') {
          page += 1
          if (page === 1) {
            return Promise.resolve(
              history([commit('c1'), commit('c2')], { hasMore: true, limit: 4 }),
            )
          }
          if (page === 2) {
            return Promise.resolve(
              history([commit('c2'), commit('c3'), commit('c4')], {
                hasMore: true,
                limit: 4,
              }),
            )
          }
        }
        return Promise.resolve({})
      }),
    })
    runtime.store.dispatch({ type: 'repository/changed', key: '/work/a', repoId: 'idA' })
    await runtime.reads.history.loadGraph()
    assert.deepEqual(calls[0], { op: 'history', offset: undefined, repoId: 'idA' })
    assert.deepEqual(
      runtime.store.getState().history.graph?.map((entry) => entry.oid),
      ['c1', 'c2'],
    )
    await runtime.reads.history.loadMore()
    assert.equal(calls[1]?.offset, 2)
    const after = runtime.store.getState().history
    assert.deepEqual(
      after.graph?.map((entry) => entry.oid),
      ['c1', 'c2', 'c3', 'c4'],
    )
    assert.equal(after.offset, 5)
    assert.equal(after.moreLoading, false)
  })

  it('aborts an older page when a refresh starts and drops its answer', async () => {
    const firstPage = deferred<HistoryResult>()
    const laterPage = deferred<HistoryResult>()
    const fresh = deferred<HistoryResult>()
    let historyCalls = 0
    const runtime = createPanelRuntime()
    runtime.reads.configure({
      sessionCall: fakeSession((op) => {
        if (op !== 'history') return Promise.resolve({})
        historyCalls += 1
        if (historyCalls === 1)
          return Promise.resolve(history([commit('c1')], { hasMore: true, limit: 4 }))
        if (historyCalls === 2) return laterPage.promise
        if (historyCalls === 3) return fresh.promise
        return firstPage.promise
      }),
    })
    runtime.store.dispatch({ type: 'repository/changed', key: '/work/a', repoId: 'idA' })
    await runtime.reads.history.loadGraph()
    const morePromise = runtime.reads.history.loadMore()
    assert.equal(runtime.store.getState().history.moreLoading, true)
    const refreshPromise = runtime.reads.history.loadGraph()
    assert.equal(runtime.store.getState().history.graphLoading, true)
    assert.equal(runtime.store.getState().history.moreLoading, false)
    laterPage.resolve(history([commit('old')], { hasMore: true, limit: 4 }))
    await morePromise
    await flush()
    assert.deepEqual(
      runtime.store.getState().history.graph?.map((entry) => entry.oid),
      ['c1'],
    )
    fresh.resolve(history([commit('c9')], { hasMore: true, limit: 4 }))
    await refreshPromise
    assert.deepEqual(
      runtime.store.getState().history.graph?.map((entry) => entry.oid),
      ['c9'],
    )
  })

  it('refreshes references unless a newer graph generation supersedes them', async () => {
    const refsRead = deferred<GraphReferences>()
    let calls = 0
    const runtime = createPanelRuntime()
    runtime.reads.configure({
      sessionCall: fakeSession((op) => {
        if (op === 'references') {
          calls += 1
          return refsRead.promise
        }
        if (op === 'history') {
          return Promise.resolve(history([commit('c1')], { references: emptyRefs }))
        }
        return Promise.resolve({})
      }),
    })
    runtime.store.dispatch({ type: 'repository/changed', key: '/work/a', repoId: 'idA' })
    const refPromise = runtime.reads.history.refreshReferences()
    await runtime.reads.history.loadGraph()
    refsRead.resolve(refs)
    assert.equal(await refPromise, null)
    assert.deepEqual(runtime.store.getState().history.references, emptyRefs)
    // Nothing was cached from the superseded reference read.
    assert.equal(calls, 1)
  })

  it('clears history and issues no paging request when no repository is selected', async () => {
    let calls = 0
    const runtime = createPanelRuntime()
    runtime.reads.configure({
      sessionCall: fakeSession(() => {
        calls += 1
        return Promise.resolve({})
      }),
    })
    await runtime.reads.history.loadGraph()
    await runtime.reads.history.loadMore()
    assert.equal(await runtime.reads.history.refreshReferences(), null)
    assert.equal(calls, 0)
    assert.equal(runtime.store.getState().history.graph, null)
    assert.equal(runtime.store.getState().history.graphLoading, false)
  })
})

describe('branch list model and runtime', () => {
  const key = '/work/a'
  const branchMain: BranchInfo = { name: 'main', current: true }
  const branchFeature: BranchInfo = { name: 'feature', current: false }
  const remoteTopic: RemoteBranchInfo = {
    name: 'origin/topic',
    remote: 'origin',
    branch: 'topic',
  }

  function branchFixture(handler: FakeHandler): {
    readonly runtime: ReturnType<typeof createPanelRuntime>
    readonly calls: ReadonlyArray<{
      readonly op: string
      readonly payload: Record<string, unknown> | undefined
      readonly signal: AbortSignal | undefined
    }>
  } {
    const calls: Array<{
      readonly op: string
      readonly payload: Record<string, unknown> | undefined
      readonly signal: AbortSignal | undefined
    }> = []
    const runtime = createPanelRuntime()
    runtime.reads.configure({
      sessionCall: fakeSession((op, payload, options) => {
        calls.push({ op, payload, signal: options?.signal })
        return handler(op, payload, options)
      }),
    })
    return { runtime, calls }
  }

  function branchesValue(
    branches: readonly BranchInfo[] = [branchMain],
    remoteBranches: readonly RemoteBranchInfo[] = [remoteTopic],
  ): { branches: BranchInfo[]; remoteBranches: RemoteBranchInfo[] } {
    return { branches: [...branches], remoteBranches: [...remoteBranches] }
  }

  it('lazily loads branches on picker open, resets on switch and preserves same-key identity refresh', () => {
    const state = stateAfterRepository(key, 'idA')
    const opened = transitionPanel(state, {
      type: 'surfaces/event',
      event: { type: 'open-prompt', prompt: { kind: 'picker' } },
    })
    assert.deepEqual(opened.effects, [
      {
        type: 'read-branches',
        scope: { repoKey: key, repoId: 'idA', epoch: 1, operationId: null },
      },
    ])
    assert.equal(
      transition(opened.state, { type: 'branches/load-started', repoKey: '/work/b', epoch: 1 }),
      opened.state,
    )
    const started = transition(opened.state, {
      type: 'branches/load-started',
      repoKey: key,
      epoch: 1,
    })
    assert.equal(started.branches.loading, true)
    const failed = transition(started, {
      type: 'branches/load-failed',
      repoKey: key,
      requestId: started.branches.requestId,
      epoch: 1,
      failure: { code: 'failed', message: 'nope' },
    })
    assert.equal(failed.branches.loading, false)
    assert.equal(failed.branches.failure?.code, 'failed')
    const closedFailed = transition(failed, {
      type: 'surfaces/event',
      event: { type: 'close-prompt', kind: 'picker' },
    })
    const reopenedFailure = transitionPanel(closedFailed, {
      type: 'surfaces/event',
      event: { type: 'open-prompt', prompt: { kind: 'picker' } },
    })
    assert.deepEqual(reopenedFailure.effects, [])
    const retry = transition(reopenedFailure.state, {
      type: 'branches/load-started',
      repoKey: key,
      epoch: 1,
    })
    assert.equal(retry.branches.failure?.code, 'failed')
    const loaded = transition(retry, {
      type: 'branches/loaded',
      repoKey: key,
      requestId: retry.branches.requestId,
      epoch: 1,
      branches: [branchMain],
      remoteBranches: [remoteTopic],
    })
    assert.equal(loaded.branches.loading, false)
    assert.equal(loaded.branches.failure, null)
    assert.deepEqual(loaded.branches.branches, [branchMain])
    assert.deepEqual(loaded.branches.remoteBranches, [remoteTopic])

    assert.equal(
      transition(loaded, {
        type: 'branches/loaded',
        repoKey: '/work/b',
        requestId: retry.branches.requestId,
        epoch: 1,
        branches: [branchFeature],
        remoteBranches: [],
      }),
      loaded,
    )
    assert.equal(
      transition(loaded, {
        type: 'branches/loaded',
        repoKey: key,
        requestId: retry.branches.requestId,
        epoch: 2,
        branches: [branchFeature],
        remoteBranches: [],
      }),
      loaded,
    )
    assert.equal(
      transition(loaded, {
        type: 'branches/loaded',
        repoKey: key,
        requestId: retry.branches.requestId + 1,
        epoch: 1,
        branches: [branchFeature],
        remoteBranches: [],
      }),
      loaded,
    )
    assert.equal(
      transition(loaded, {
        type: 'branches/load-failed',
        repoKey: key,
        requestId: retry.branches.requestId + 1,
        epoch: 1,
        failure: { code: 'stale' },
      }),
      loaded,
    )

    const identity = transitionPanel(loaded, {
      type: 'repository/changed',
      key,
      repoId: 'idA2',
    })
    assert.equal(identity.state.repository.repoId, 'idA2')
    assert.equal(identity.state.branches, loaded.branches)
    assert.deepEqual(identity.effects, [])

    const reset = transitionPanel(loaded, { type: 'branches/reset' })
    assert.equal(reset.state.branches.branches, null)
    assert.equal(reset.state.branches.remoteBranches, null)
    assert.equal(reset.state.branches.loading, false)
    assert.equal(reset.state.branches.failure, null)
    assert.equal(reset.state.branches.requestId, loaded.branches.requestId + 1)
    assert.deepEqual(reset.effects, [
      {
        type: 'read-branches',
        scope: { repoKey: key, repoId: 'idA', epoch: 1, operationId: null },
      },
    ])

    const switched = transitionPanel(identity.state, {
      type: 'repository/changed',
      key: '/work/b',
      repoId: 'idB',
    })
    assert.equal(switched.state.repository.epoch, 2)
    assert.equal(switched.state.branches.branches, null)
    assert.equal(switched.state.branches.remoteBranches, null)
    assert.equal(switched.state.branches.failure, null)
    assert.equal(switched.state.branches.loading, false)
    assert.equal(switched.state.branches.requestId, loaded.branches.requestId + 1)
    assert.deepEqual(switched.effects, [
      {
        type: 'invalidate-stale',
        scope: { repoKey: '/work/b', repoId: 'idB', epoch: 2, operationId: null },
        previousEpoch: 1,
      },
      {
        type: 'read-branches',
        scope: { repoKey: '/work/b', repoId: 'idB', epoch: 2, operationId: null },
      },
    ])
  })

  it('loads branch lists through the runtime and resolves each caller with its read', async () => {
    const first = deferred<{ branches: BranchInfo[]; remoteBranches: RemoteBranchInfo[] }>()
    const second = deferred<{ branches: BranchInfo[]; remoteBranches: RemoteBranchInfo[] }>()
    let reads = 0
    const fixture = branchFixture((op) => {
      if (op !== 'branches') return Promise.resolve({})
      reads += 1
      return reads === 1 ? first.promise : second.promise
    })
    fixture.runtime.store.dispatch({ type: 'repository/changed', key, repoId: 'idA' })
    const firstLoad = fixture.runtime.reads.branches.load()
    let firstDone = false
    void firstLoad.then(() => {
      firstDone = true
    })
    assert.equal(fixture.calls[0]?.op, 'branches')
    assert.deepEqual(fixture.calls[0]?.payload, { repoId: 'idA' })
    assert.equal(fixture.calls[0]?.signal?.aborted, false)
    assert.equal(fixture.runtime.store.getState().branches.loading, true)
    assert.equal(fixture.runtime.store.getState().branches.requestId, 2)
    assert.equal(firstDone, false)

    const secondLoad = fixture.runtime.reads.branches.load()
    let secondDone = false
    void secondLoad.then(() => {
      secondDone = true
    })
    assert.equal(fixture.calls[0]?.signal?.aborted, true)
    assert.equal(fixture.calls[1]?.signal?.aborted, false)
    assert.equal(fixture.runtime.store.getState().branches.requestId, 3)
    second.resolve(branchesValue([branchMain], [remoteTopic]))
    await secondLoad
    assert.equal(secondDone, true)
    assert.equal(firstDone, false)
    assert.deepEqual(fixture.runtime.store.getState().branches.branches, [branchMain])
    first.resolve(branchesValue([branchFeature], []))
    await firstLoad
    assert.equal(firstDone, true)
    assert.deepEqual(fixture.runtime.store.getState().branches.branches, [branchMain])
    assert.deepEqual(fixture.runtime.store.getState().branches.remoteBranches, [remoteTopic])
    assert.equal(fixture.runtime.store.getState().branches.loading, false)

    const empty = branchFixture(() => Promise.resolve({}))
    await empty.runtime.reads.branches.load()
    assert.equal(empty.calls.length, 0)
  })

  it('records failures, retries with a fresh request and clears the failure on success', async () => {
    let fail = true
    const fixture = branchFixture((op) => {
      if (op !== 'branches') return Promise.resolve({})
      if (fail) return Promise.reject(makeFailure('git-command-failed', 'no branches'))
      return Promise.resolve(branchesValue())
    })
    fixture.runtime.store.dispatch({ type: 'repository/changed', key, repoId: 'idA' })
    await fixture.runtime.reads.branches.load()
    let state = fixture.runtime.store.getState().branches
    assert.equal(state.loading, false)
    assert.equal(state.branches, null)
    assert.equal(state.failure?.code, 'git-command-failed')
    fail = false
    const retry = fixture.runtime.reads.branches.load()
    state = fixture.runtime.store.getState().branches
    assert.equal(state.loading, true)
    assert.equal(state.failure?.code, 'git-command-failed')
    await retry
    state = fixture.runtime.store.getState().branches
    assert.equal(state.loading, false)
    assert.equal(state.failure, null)
    assert.deepEqual(state.branches, [branchMain])
    assert.equal(fixture.calls.length, 2)

    const cancelled = branchFixture((op) => {
      if (op === 'branches') return Promise.reject(makeFailure('cancelled', 'cancelled'))
      return Promise.resolve({})
    })
    cancelled.runtime.store.dispatch({ type: 'repository/changed', key, repoId: 'idA' })
    await cancelled.runtime.reads.branches.load()
    assert.equal(cancelled.runtime.store.getState().branches.failure, null)
    assert.equal(cancelled.runtime.store.getState().branches.loading, false)
  })

  it('aborts the old branch read on switch and keeps a same-key identity refresh cached', async () => {
    const oldRead = deferred<{ branches: BranchInfo[]; remoteBranches: RemoteBranchInfo[] }>()
    const fixture = branchFixture((op, payload) => {
      if (op !== 'branches') return Promise.resolve({})
      if (payload?.repoId === 'idA') return oldRead.promise
      return Promise.resolve(branchesValue())
    })
    fixture.runtime.store.dispatch({ type: 'repository/changed', key, repoId: 'idA' })
    const oldLoad = fixture.runtime.reads.branches.load()
    const oldSignal = fixture.calls[0]?.signal
    fixture.runtime.store.dispatch({
      type: 'repository/changed',
      key: '/work/b',
      repoId: 'idB',
    })
    assert.equal(oldSignal?.aborted, true)
    assert.equal(fixture.runtime.store.getState().branches.loading, false)
    assert.equal(fixture.runtime.store.getState().branches.branches, null)
    oldRead.resolve(branchesValue([branchFeature], []))
    await oldLoad
    await flush()
    assert.equal(fixture.runtime.store.getState().repository.key, '/work/b')
    assert.equal(fixture.runtime.store.getState().branches.branches, null)
    await fixture.runtime.reads.branches.load()
    assert.deepEqual(fixture.calls[1]?.payload, { repoId: 'idB' })
    assert.deepEqual(fixture.runtime.store.getState().branches.branches, [branchMain])
    const cached = fixture.runtime.store.getState().branches
    fixture.runtime.store.dispatch({
      type: 'repository/changed',
      key: '/work/b',
      repoId: 'idB2',
    })
    assert.equal(fixture.runtime.store.getState().branches, cached)
  })

  it('reloads in place and clears the cache and controller on reset', async () => {
    let nextRead = deferred<{ branches: BranchInfo[]; remoteBranches: RemoteBranchInfo[] }>()
    const fixture = branchFixture((op) => {
      if (op !== 'branches') return Promise.resolve({})
      return nextRead.promise
    })
    fixture.runtime.store.dispatch({ type: 'repository/changed', key, repoId: 'idA' })
    nextRead.resolve(branchesValue())
    await fixture.runtime.reads.branches.load()
    const cached = fixture.runtime.store.getState().branches.branches
    nextRead = deferred()
    const reload = fixture.runtime.reads.branches.reload()
    let reloadDone = false
    void reload.then(() => {
      reloadDone = true
    })
    assert.equal(fixture.runtime.store.getState().branches.loading, true)
    assert.equal(fixture.runtime.store.getState().branches.branches, cached)
    nextRead.resolve(branchesValue([branchFeature], []))
    await reload
    assert.equal(reloadDone, true)
    assert.deepEqual(fixture.runtime.store.getState().branches.branches, [branchFeature])

    nextRead = deferred()
    const resetLoad = fixture.runtime.reads.branches.load()
    const resetSignal = fixture.calls.at(-1)?.signal
    let resetDone = false
    void resetLoad.then(() => {
      resetDone = true
    })
    fixture.runtime.reads.branches.reset()
    assert.equal(resetSignal?.aborted, true)
    assert.equal(fixture.runtime.store.getState().branches.branches, null)
    assert.equal(fixture.runtime.store.getState().branches.loading, false)
    await flush()
    assert.equal(resetDone, false)
    nextRead.resolve(branchesValue())
    await resetLoad
    assert.equal(resetDone, true)
    assert.equal(fixture.runtime.store.getState().branches.branches, null)
  })

  it('lazy-loads on picker open, retries failures and skips stale read effects', async () => {
    let fail = true
    let reads = 0
    const fixture = branchFixture((op) => {
      if (op !== 'branches') return Promise.resolve({})
      reads += 1
      if (fail) return Promise.reject(makeFailure('git-command-failed', 'failed'))
      return Promise.resolve(branchesValue())
    })
    fixture.runtime.store.dispatch({ type: 'repository/changed', key, repoId: 'idA' })
    fixture.runtime.reads.handleEffect({
      type: 'read-branches',
      scope: { repoKey: '/work/b', repoId: 'idB', epoch: 1, operationId: null },
    })
    fixture.runtime.reads.handleEffect({
      type: 'read-branches',
      scope: { repoKey: key, repoId: 'idA', epoch: 0, operationId: null },
    })
    await flush()
    assert.equal(reads, 0)
    fixture.runtime.store.dispatch({
      type: 'surfaces/event',
      event: { type: 'open-prompt', prompt: { kind: 'picker' } },
    })
    assert.equal(reads, 1)
    await flush()
    await flush()
    let state = fixture.runtime.store.getState()
    assert.equal(state.branches.failure?.code, 'git-command-failed')
    assert.equal(state.branches.loading, false)
    fixture.runtime.store.dispatch({
      type: 'surfaces/event',
      event: { type: 'close-prompt', kind: 'picker' },
    })
    fixture.runtime.store.dispatch({
      type: 'surfaces/event',
      event: { type: 'open-prompt', prompt: { kind: 'picker' } },
    })
    await flush()
    assert.equal(reads, 1)
    fail = false
    await fixture.runtime.reads.branches.load()
    state = fixture.runtime.store.getState()
    assert.equal(state.branches.failure, null)
    assert.deepEqual(state.branches.branches, [branchMain])
    assert.equal(reads, 2)
    fixture.runtime.store.dispatch({
      type: 'surfaces/event',
      event: { type: 'close-prompt', kind: 'picker' },
    })
    fixture.runtime.store.dispatch({
      type: 'surfaces/event',
      event: { type: 'open-prompt', prompt: { kind: 'picker' } },
    })
    await flush()
    assert.equal(reads, 2)
  })
})

describe('live watch model', () => {
  const key = '/work/a'
  const base = stateAfterRepository(key, 'idA')

  function started(state: PanelState): PanelState {
    return transition(state, {
      type: 'live/subscribe-started',
      repoKey: key,
      epoch: 1,
    })
  }

  function pollStarted(state: PanelState): PanelState {
    return transition(state, {
      type: 'live/poll-started',
      repoKey: key,
      epoch: 1,
    })
  }

  it('stores the watch baseline and subscription state, warns once and resets on success', () => {
    let state = started(base)
    const requestId = state.live.subscribeRequestId
    state = transition(state, {
      type: 'live/subscribe-succeeded',
      repoKey: key,
      epoch: 1,
      requestId,
      result: watch(true, 3, 4),
    })
    assert.equal(state.live.watching, true)
    assert.deepEqual(state.live.baseline, { worktree: 3, references: 4 })

    state = started(state)
    const failed = transitionPanel(state, {
      type: 'live/subscribe-failed',
      repoKey: key,
      epoch: 1,
      requestId: state.live.subscribeRequestId,
      cause: new Error('unavailable'),
    })
    assert.equal(failed.state.live.watching, false)
    assert.equal(failed.state.live.baseline, null)
    assert.equal(failed.state.live.fallbackWarned, true)
    assert.equal(failed.effects.length, 1)
    assert.equal(failed.effects[0]?.type, 'warn-watch-fallback')

    const again = started(failed.state)
    const second = transitionPanel(again, {
      type: 'live/subscribe-failed',
      repoKey: key,
      epoch: 1,
      requestId: again.live.subscribeRequestId,
      cause: new Error('unavailable'),
    })
    assert.equal(second.state.live.fallbackWarned, true)
    assert.equal(second.effects.length, 0)

    const recovered = transition(again, {
      type: 'live/subscribe-succeeded',
      repoKey: key,
      epoch: 1,
      requestId: again.live.subscribeRequestId,
      result: watch(true, 5, 6),
    })
    assert.equal(recovered.live.fallbackWarned, false)
    assert.equal(recovered.live.watching, true)
  })

  it('classifies worktree and reference signals and skips a busy or in-flight refresh', () => {
    let state = started(base)
    state = transition(state, {
      type: 'live/subscribe-succeeded',
      repoKey: key,
      epoch: 1,
      requestId: state.live.subscribeRequestId,
      result: watch(true, 1, 1),
    })

    state = pollStarted(state)
    assert.equal(state.live.pollInFlight, true)
    const busyPoll = pollStarted(state)
    // A second poll never starts after the first only changed the request id.
    assert.equal(busyPoll.live.pollRequestId, state.live.pollRequestId)

    const same = transitionPanel(state, {
      type: 'live/poll-succeeded',
      repoKey: key,
      epoch: 1,
      requestId: state.live.pollRequestId,
      result: watch(true, 1, 1),
    })
    assert.equal(same.effects.length, 0)

    const busyState = transition(state, { type: 'changes/operation-start', name: 'stage' })
    const suppressed = transitionPanel(busyState, {
      type: 'live/poll-succeeded',
      repoKey: key,
      epoch: 1,
      requestId: busyState.live.pollRequestId,
      result: watch(true, 2, 1),
    })
    assert.equal(suppressed.effects.length, 0)
    assert.deepEqual(suppressed.state.live.baseline, { worktree: 1, references: 1 })
    assert.equal(suppressed.state.live.pollInFlight, true)

    const worktree = transitionPanel(state, {
      type: 'live/poll-succeeded',
      repoKey: key,
      epoch: 1,
      requestId: state.live.pollRequestId,
      result: watch(true, 2, 1),
    })
    assert.deepEqual(worktree.effects, [{ type: 'refresh-worktree' }])
    assert.deepEqual(worktree.state.live.baseline, { worktree: 2, references: 1 })

    const refsChanged = transitionPanel(state, {
      type: 'live/poll-succeeded',
      repoKey: key,
      epoch: 1,
      requestId: state.live.pollRequestId,
      result: watch(true, 1, 2),
    })
    assert.deepEqual(refsChanged.effects, [{ type: 'refresh-references' }])
    assert.deepEqual(refsChanged.state.live.baseline, { worktree: 1, references: 2 })

    const confirmState = transition(state, {
      type: 'changes/confirm-requested',
      confirm: { kind: 'undoCommit' },
    })
    const quiet = transitionPanel(confirmState, {
      type: 'live/poll-succeeded',
      repoKey: key,
      epoch: 1,
      requestId: confirmState.live.pollRequestId,
      result: watch(true, 9, 9),
    })
    assert.equal(quiet.effects.length, 0)
    assert.deepEqual(quiet.state.live.baseline, { worktree: 1, references: 1 })

    const inFlight = transition(state, {
      type: 'status/load-started',
      repoKey: key,
      epoch: 1,
      silent: true,
    })
    const skipped = transitionPanel(inFlight, {
      type: 'live/poll-succeeded',
      repoKey: key,
      epoch: 1,
      requestId: inFlight.live.pollRequestId,
      result: watch(true, 9, 9),
    })
    assert.equal(skipped.effects.length, 0)
    assert.deepEqual(skipped.state.live.baseline, { worktree: 1, references: 1 })
  })

  it('refreshes references on the first watch after falling back and drops stale updates', () => {
    let state = stateAfterRepository(key, 'idA')
    state = pollStarted(state)
    const first = transitionPanel(state, {
      type: 'live/poll-succeeded',
      repoKey: key,
      epoch: 1,
      requestId: state.live.pollRequestId,
      result: watch(true, 7, 8),
    })
    assert.deepEqual(first.effects, [{ type: 'refresh-references' }])
    assert.equal(first.state.live.watching, true)
    assert.deepEqual(first.state.live.baseline, { worktree: 7, references: 8 })

    const stopped = transition(state, {
      type: 'live/poll-succeeded',
      repoKey: key,
      epoch: 1,
      requestId: state.live.pollRequestId,
      result: watch(false, 0, 0),
    })
    assert.equal(stopped.live.watching, false)
    assert.equal(stopped.live.baseline, null)

    const switched = transition(state, {
      type: 'repository/changed',
      key: '/work/b',
      repoId: 'idB',
    })
    assert.equal(switched.live.watching, false)
    assert.equal(switched.live.baseline, null)
    assert.equal(switched.live.pollInFlight, false)
    const stale = transition(switched, {
      type: 'live/poll-succeeded',
      repoKey: key,
      epoch: 1,
      requestId: state.live.pollRequestId,
      result: watch(true, 1, 1),
    })
    assert.equal(stale, switched)
  })

  it('records a failed poll without warning twice and clears the poll lock on finish', () => {
    let state = stateAfterRepository(key, 'idA')
    state = started(state)
    state = transition(state, {
      type: 'live/subscribe-succeeded',
      repoKey: key,
      epoch: 1,
      requestId: state.live.subscribeRequestId,
      result: watch(true, 1, 1),
    })
    state = pollStarted(state)
    const failed = transitionPanel(state, {
      type: 'live/poll-failed',
      repoKey: key,
      epoch: 1,
      requestId: state.live.pollRequestId,
      cause: new Error('watch failed'),
    })
    assert.equal(failed.state.live.watching, false)
    assert.equal(failed.state.live.baseline, null)
    assert.equal(failed.effects.length, 1)
    assert.equal(failed.effects[0]?.type, 'warn-watch-fallback')
    const finished = transition(failed.state, {
      type: 'live/poll-finished',
      repoKey: key,
      epoch: 1,
      requestId: failed.state.live.pollRequestId,
    })
    assert.equal(finished.live.pollInFlight, false)
    // A stale finish cannot clear a newer poll.
    const second = pollStarted(finished)
    assert.equal(
      transition(second, {
        type: 'live/poll-finished',
        repoKey: key,
        epoch: 1,
        requestId: failed.state.live.pollRequestId,
      }).live.pollInFlight,
      true,
    )
  })
})

describe('live update runtime lifecycle', () => {
  interface LiveFixture {
    readonly runtime: ReturnType<typeof createPanelRuntime>
    readonly calls: string[]
    readonly unwatch: Record<string, unknown>[]
    readonly watchReply: () => Promise<WatchState>
    readonly setWatchReply: (reply: () => Promise<WatchState>) => void
    readonly setStatusReply: (reply: () => Promise<StatusResult>) => void
  }

  function createFixture(): LiveFixture {
    let reply: () => Promise<WatchState> = () => Promise.resolve(watch(true, 1, 1))
    let statusReply: () => Promise<StatusResult> = () => Promise.resolve(statusOf('/work/a'))
    const calls: string[] = []
    const unwatch: Record<string, unknown>[] = []
    const runtime = createPanelRuntime()
    runtime.reads.configure({
      sessionCall: fakeSession((op, payload) => {
        calls.push(`${op}:${String(payload?.repoId ?? '')}`)
        if (op === 'watch') return reply()
        if (op === 'unwatch') {
          if (payload !== undefined) unwatch.push(payload)
          return Promise.resolve({ ok: true })
        }
        if (op === 'status') return statusReply()
        if (op === 'references') return Promise.resolve(refs)
        if (op === 'history') {
          return Promise.resolve(history([commit('abc123')], { references: refs }))
        }
        return Promise.resolve({})
      }),
      notify: () => {},
      translate: (key) => key,
    })
    runtime.store.dispatch({ type: 'repository/changed', key: '/work/a', repoId: 'idA' })
    return {
      runtime,
      calls,
      unwatch,
      watchReply: () => reply(),
      setWatchReply: (next) => {
        reply = next
      },
      setStatusReply: (next) => {
        statusReply = next
      },
    }
  }

  it('subscribes, polls one read at a time and stops overlapping polls', async () => {
    const fixture = createFixture()
    const { runtime, calls } = fixture
    const runtimeCallsStart = calls.length
    runtime.reads.live.subscribe('panel-1')
    await flush()
    assert.equal(calls.filter((call) => call.startsWith('watch:')).length, 1)
    assert.equal(runtime.store.getState().live.watching, true)
    assert.deepEqual(runtime.store.getState().live.baseline, { worktree: 1, references: 1 })

    const pollOne = deferred<WatchState>()
    fixture.setWatchReply(() => pollOne.promise)
    const first = runtime.reads.live.poll('panel-1')
    await flush()
    assert.equal(runtime.store.getState().live.pollInFlight, true)
    await runtime.reads.live.poll('panel-1')
    assert.equal(calls.filter((call) => call.startsWith('watch:')).length, 2)
    pollOne.resolve(watch(true, 1, 1))
    await first
    assert.equal(runtime.store.getState().live.pollInFlight, false)
    assert.equal(calls.length > runtimeCallsStart, true)
  })

  it('refreshes references, status and the graph when a poll sees a new HEAD revision', async () => {
    const refsC2: GraphReferences = {
      current: { id: 'refs/heads/main', name: 'main', revision: 'c2' },
      remote: null,
      base: emptyRefs.current,
    }
    let watchCalls = 0
    let historyCalls = 0
    let scrolls = 0
    const calls: string[] = []
    const runtime = createPanelRuntime()
    runtime.reads.configure({
      sessionCall: fakeSession((op) => {
        calls.push(op)
        if (op === 'watch') {
          watchCalls += 1
          return Promise.resolve(watch(true, 1, watchCalls))
        }
        if (op === 'history') {
          historyCalls += 1
          return Promise.resolve(
            historyCalls === 1
              ? history([commit('c1')], { references: emptyRefs })
              : history([commit('c2'), commit('c1')], { references: refsC2 }),
          )
        }
        if (op === 'references') return Promise.resolve(refsC2)
        if (op === 'status') return Promise.resolve(statusOf('/work/a'))
        return Promise.resolve({})
      }),
      notify: () => {},
      translate: (key) => key,
      scrollGraphTop: () => {
        scrolls += 1
      },
    })
    runtime.store.dispatch({ type: 'repository/changed', key: '/work/a', repoId: 'idA' })
    await runtime.reads.history.loadGraph()
    runtime.reads.live.subscribe('panel-1')
    await flush()
    assert.equal(runtime.store.getState().live.watching, true)
    await runtime.reads.live.poll('panel-1')
    assert.equal(watchCalls, 2)
    assert.equal(calls.includes('references'), true)
    assert.equal(calls.includes('status'), true)
    assert.equal(historyCalls, 2)
    assert.deepEqual(
      runtime.store.getState().history.graph?.map((entry) => entry.oid),
      ['c2', 'c1'],
    )
    assert.equal(runtime.store.getState().history.references, refsC2)
    assert.equal(scrolls, 1)
    assert.equal(runtime.store.getState().live.pollInFlight, false)
  })

  it('holds the poll lock through the resulting status refresh', async () => {
    const fixture = createFixture()
    const { runtime } = fixture
    runtime.reads.live.subscribe('panel-1')
    await flush()
    const statusRead = deferred<StatusResult>()
    const fixtureCalls = fixture.calls
    let watchCalls = 0
    fixture.setWatchReply(() => {
      watchCalls += 1
      return Promise.resolve(watch(true, 2, 1))
    })
    fixture.setStatusReply(() => statusRead.promise)
    const poll = runtime.reads.live.poll('panel-1')
    await flush()
    assert.equal(watchCalls, 1)
    assert.equal(runtime.store.getState().live.pollInFlight, true)
    await runtime.reads.live.poll('panel-1')
    assert.equal(watchCalls, 1)
    statusRead.resolve(statusOf('/work/a'))
    await poll
    assert.equal(runtime.store.getState().live.pollInFlight, false)
    assert.equal(
      fixtureCalls.some((call) => call.startsWith('status:')),
      true,
    )
  })

  it('falls back without watching and releases the latest subscription target', async () => {
    const fixture = createFixture()
    const { runtime, unwatch } = fixture
    const warnings: unknown[][] = []
    const originalWarn = console.warn
    console.warn = (...args: unknown[]) => {
      warnings.push(args)
    }
    try {
      const error = new Error('watch unavailable')
      fixture.setWatchReply(() => Promise.reject(error))
      runtime.reads.live.subscribe('panel-1')
      await flush()
      assert.equal(runtime.store.getState().live.watching, false)
      assert.equal(runtime.store.getState().live.baseline, null)
      assert.equal(runtime.store.getState().live.fallbackWarned, true)
      assert.equal(warnings.length, 1)
      // A later poll failure in the same fallback episode stays quiet.
      await runtime.reads.live.poll('panel-1')
      assert.equal(warnings.length, 1)

      fixture.setWatchReply(() => Promise.resolve(watch(true, 1, 1)))
      runtime.reads.live.rememberTarget('idA')
      runtime.store.dispatch({ type: 'repository/changed', key: '/work/b', repoId: 'idB' })
      // The repository switch resets watch state and replaces the target.
      runtime.reads.live.rememberTarget('idB')
      runtime.reads.live.subscribe('panel-1')
      await flush()
      await runtime.reads.live.release('panel-1')
      assert.deepEqual(unwatch.at(-1), { panel: 'panel-1', repoId: 'idB' })
      await runtime.reads.live.release('panel-1')
      assert.equal(unwatch.length, 1)
    } finally {
      console.warn = originalWarn
    }
  })
})
