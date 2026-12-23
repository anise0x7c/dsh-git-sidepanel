import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { makeFailure } from '../src/client/data/caller.ts'
import type {
  PanelEffect,
  PanelEvent,
  PanelState,
  RepositorySyncSlice,
} from '../src/client/panel/panel-model.ts'
import {
  INITIAL_PANEL_STATE,
  selectRepositorySync,
  selectRepositorySyncActions,
  transitionPanel,
} from '../src/client/panel/panel-model.ts'
import { createPanelRuntime } from '../src/client/panel/panel-runtime.ts'
import {
  normalizeRepositorySyncStates,
  type RepositoryRowSyncState,
  rememberRepositorySyncState,
  repositorySyncState,
  retainRepositorySyncStates,
  syncCount,
} from '../src/client/panel/repository-sync.ts'
import type {
  CallOptions,
  RemoteInfo,
  RepositoryEntry,
  RepositoryStatus,
  RepositorySyncActionEntry,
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

const entryA: RepositoryEntry = {
  repoId: 'idA',
  name: 'a',
  root: '/work/a',
  relativePath: 'a',
  containsSession: true,
  kind: 'repository',
}

const entryB: RepositoryEntry = {
  repoId: 'idB',
  name: 'b',
  root: '/work/b',
  relativePath: 'b',
  containsSession: false,
  kind: 'repository',
}

const origin: RemoteInfo = {
  name: 'origin',
  fetchUrl: 'https://host/repo.git',
  pushUrl: 'https://host/repo.git',
}

const publish: RepositoryRowSyncState = { action: 'publish', ahead: 0, behind: 0 }

function statusOf(root: string, overrides: Partial<RepositoryStatus> = {}): StatusResult {
  return {
    repo: {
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
    },
    files: [],
  }
}

function transition(state: PanelState, event: PanelEvent): PanelState {
  return transitionPanel(state, event).state
}

function loadRepositories(
  state: PanelState,
  repositories: readonly RepositoryEntry[],
): { readonly state: PanelState; readonly effects: readonly PanelEffect[] } {
  const started = transitionPanel(state, { type: 'discovery/load-started' })
  const requestId = started.state.discovery.requestId
  return transitionPanel(started.state, {
    type: 'discovery/load-succeeded',
    requestId,
    value: { sessionDirectory: '/work', repositories: [...repositories], truncated: false },
  })
}

function visibleState(): PanelState {
  return transition(INITIAL_PANEL_STATE, {
    type: 'repository-sync/visibility-set',
    visible: true,
  })
}

function visibleWithRepositories(
  repositories: readonly RepositoryEntry[] = [entryA, entryB],
): PanelState {
  return loadRepositories(visibleState(), repositories).state
}

function loadedSyncState(
  state: PanelState,
  actions: readonly RepositorySyncActionEntry[],
): PanelState {
  return transition(state, {
    type: 'repository-sync/loaded',
    requestId: state.repositorySync.requestId,
    actions,
  })
}

function loadStatus(state: PanelState, status: StatusResult): PanelState {
  const key = state.repository.key
  const epoch = state.repository.epoch
  assert.notEqual(key, null)
  if (key === null) return state
  const started = transition(state, {
    type: 'status/load-started',
    repoKey: key,
    epoch,
    silent: false,
  })
  return transition(started, {
    type: 'status/loaded',
    repoKey: key,
    epoch,
    requestId: started.status.requestId,
    status,
    done: true,
  })
}

function loadRemotes(state: PanelState, remotes: readonly RemoteInfo[]): PanelState {
  const key = state.repository.key
  const epoch = state.repository.epoch
  assert.notEqual(key, null)
  if (key === null) return state
  const started = transition(state, {
    type: 'remote/load-started',
    repoKey: key,
    epoch,
  })
  return transition(started, {
    type: 'remote/loaded',
    repoKey: key,
    epoch,
    requestId: started.remote.requestId,
    remotes: [...remotes],
  })
}

function stateWithHostActions(actions: readonly RepositorySyncActionEntry[]): PanelState {
  return loadedSyncState(visibleWithRepositories(), actions)
}

function actionOf(state: PanelState, repoId: string): RepositoryRowSyncState | undefined {
  return selectRepositorySyncActions(state).get(repoId)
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

interface SyncCall {
  readonly op: string
  readonly payload: Record<string, unknown> | undefined
  readonly signal: AbortSignal | undefined
}

interface Fixture {
  readonly runtime: ReturnType<typeof createPanelRuntime>
  readonly calls: SyncCall[]
}

function createFixture(handler: FakeHandler): Fixture {
  const calls: SyncCall[] = []
  const runtime = createPanelRuntime()
  runtime.reads.configure({
    sessionCall: fakeSession((op, payload, options) => {
      calls.push({ op, payload, signal: options?.signal })
      return handler(op, payload, options)
    }),
  })
  return { runtime, calls }
}

function syncCallOf(fixture: Fixture, index: number): SyncCall {
  const calls = fixture.calls.filter((call) => call.op === 'repository-sync-states')
  const call = calls[index]
  assert.ok(call, `expected repository-sync-states call ${index}`)
  return call
}

function syncRequestIds(fixture: Fixture): string[][] {
  return fixture.calls
    .filter((call) => call.op === 'repository-sync-states')
    .map((call) => (call.payload?.repoIds as string[] | undefined) ?? [])
}

function triggerDiscovery(fixture: Fixture, repositories: readonly RepositoryEntry[]): void {
  fixture.runtime.store.dispatch({ type: 'discovery/load-started' })
  const state = fixture.runtime.store.getState()
  fixture.runtime.store.dispatch({
    type: 'discovery/load-succeeded',
    requestId: state.discovery.requestId,
    value: { sessionDirectory: '/work', repositories: [...repositories], truncated: false },
  })
}

describe('repository sync-state rules', () => {
  it('resolves the selected live override, detached, unborn, upstream and remotes', () => {
    const fallback: RepositoryRowSyncState = { action: 'sync', ahead: 4, behind: 2 }
    assert.equal(repositorySyncState(null, null, fallback), fallback)
    assert.equal(
      repositorySyncState(statusOf('/work/a', { detached: true }).repo, null, fallback),
      undefined,
    )
    assert.equal(
      repositorySyncState(statusOf('/work/a', { unborn: true }).repo, null, fallback),
      undefined,
    )
    const noUpstream = statusOf('/work/a').repo
    assert.equal(repositorySyncState(noUpstream, null, undefined), undefined)
    assert.deepEqual(repositorySyncState(noUpstream, null, fallback), publish)
    assert.equal(repositorySyncState(noUpstream, [], fallback), undefined)
    assert.deepEqual(repositorySyncState(noUpstream, [origin], undefined), publish)
    const tracked = statusOf('/work/a', {
      upstream: 'origin/main',
      ahead: 5,
      behind: 2,
    }).repo
    assert.deepEqual(repositorySyncState(tracked, [], undefined), {
      action: 'sync',
      ahead: 5,
      behind: 2,
    })
    assert.deepEqual(repositorySyncState(tracked, null, publish), {
      action: 'sync',
      ahead: 5,
      behind: 2,
    })
  })

  it('normalizes Host counts, filters unrequested identities and keeps usable actions only', () => {
    assert.equal(syncCount(Number.NaN), 0)
    assert.equal(syncCount(Number.POSITIVE_INFINITY), 0)
    assert.equal(syncCount(-3), 0)
    assert.equal(syncCount(0), 0)
    assert.equal(syncCount(2.9), 2)

    const normalized = normalizeRepositorySyncStates(
      [
        { repoId: 'idA', action: 'sync', ahead: -2, behind: 3.7 },
        { repoId: 'idB', action: 'publish', ahead: Number.NaN, behind: -1 },
        { repoId: 'idC', action: 'none', ahead: 9, behind: 9 },
        { repoId: 'idX', action: 'sync', ahead: 1, behind: 1 },
      ],
      ['idA', 'idB'],
    )
    assert.deepEqual(
      [...normalized.entries()],
      [
        ['idA', { action: 'sync', ahead: 0, behind: 3 }],
        ['idB', { action: 'publish', ahead: 0, behind: 0 }],
      ],
    )

    const previous = new Map<string, RepositoryRowSyncState>([
      ['idA', { action: 'sync', ahead: 1, behind: 1 }],
      ['idB', publish],
    ])
    const retained = retainRepositorySyncStates(previous, ['idB'])
    assert.deepEqual([...retained.entries()], [['idB', publish]])
    const unchanged = rememberRepositorySyncState(previous, 'idA', {
      action: 'sync',
      ahead: 1,
      behind: 1,
    })
    assert.equal(unchanged, previous)
    const remembered = rememberRepositorySyncState(previous, 'idC', publish)
    assert.notEqual(remembered, previous)
    assert.equal(remembered.get('idC'), publish)
    assert.equal(previous.has('idC'), false)
    const removed = rememberRepositorySyncState(previous, 'idA', undefined)
    assert.deepEqual([...removed.keys()], ['idB'])
  })
})

describe('repository sync-state model', () => {
  it('reads only while the Repositories partition is visible and the list is non-empty', () => {
    const hiddenInitial = transition(INITIAL_PANEL_STATE, {
      type: 'repository-sync/visibility-set',
      visible: false,
    })
    assert.equal(hiddenInitial, INITIAL_PANEL_STATE)

    const visibleEmpty = transitionPanel(INITIAL_PANEL_STATE, {
      type: 'repository-sync/visibility-set',
      visible: true,
    })
    assert.equal(visibleEmpty.state.repositorySync.visible, true)
    assert.deepEqual(visibleEmpty.effects, [])
    assert.equal(visibleEmpty.state.repositorySync.loading, false)

    const hiddenList = loadRepositories(INITIAL_PANEL_STATE, [entryA, entryB])
    assert.equal(
      hiddenList.effects.some((effect) => effect.type === 'read-repository-sync-states'),
      false,
    )
    assert.equal(hiddenList.state.repositorySync.visible, false)
    assert.equal(hiddenList.state.repositorySync.loading, false)

    const shown = loadRepositories(visibleEmpty.state, [entryA, entryB])
    const readEffects = shown.effects.filter(
      (effect) => effect.type === 'read-repository-sync-states',
    )
    assert.deepEqual(readEffects, [
      {
        type: 'read-repository-sync-states',
        requestId: 1,
        repoIds: ['idA', 'idB'],
      },
    ])
    assert.equal(shown.state.repositorySync.loading, true)
    assert.deepEqual(shown.state.repositorySync.requestedIds, ['idA', 'idB'])

    const sameVisibility = transitionPanel(shown.state, {
      type: 'repository-sync/visibility-set',
      visible: true,
    })
    assert.equal(sameVisibility.state, shown.state)
    assert.deepEqual(sameVisibility.effects, [])

    const hidden = transitionPanel(shown.state, {
      type: 'repository-sync/visibility-set',
      visible: false,
    })
    assert.equal(hidden.state.repositorySync.visible, false)
    assert.equal(hidden.state.repositorySync.loading, false)
    assert.equal(hidden.state.repositorySync.requestId, 2)
    assert.deepEqual(hidden.effects, [{ type: 'cancel-repository-sync-states', requestId: 1 }])

    const hiddenChange = loadRepositories(hidden.state, [entryA])
    assert.equal(
      hiddenChange.effects.some((effect) => effect.type === 'read-repository-sync-states'),
      false,
    )
    assert.equal(hiddenChange.state.repositorySync.visible, false)
    assert.equal(hiddenChange.state.repositorySync.loading, false)

    const shownAgain = transitionPanel(hiddenChange.state, {
      type: 'repository-sync/visibility-set',
      visible: true,
    })
    assert.deepEqual(
      shownAgain.effects.filter((effect) => effect.type === 'read-repository-sync-states'),
      [
        {
          type: 'read-repository-sync-states',
          requestId: 3,
          repoIds: ['idA'],
        },
      ],
    )
    assert.equal(shownAgain.state.repositorySync.loading, true)
  })

  it('cancels and drops the old answer when the visible list changes', () => {
    const visible = visibleState()
    const first = loadRepositories(visible, [entryA, entryB])
    const firstState = first.state
    assert.equal(firstState.repositorySync.requestId, 1)
    assert.equal(firstState.repositorySync.loading, true)

    const second = loadRepositories(firstState, [entryA, entryB])
    assert.equal(second.state.repositorySync.requestId, 2)
    assert.deepEqual(
      second.effects.filter((effect) => effect.type === 'read-repository-sync-states'),
      [
        {
          type: 'read-repository-sync-states',
          requestId: 2,
          repoIds: ['idA', 'idB'],
        },
      ],
    )

    const stale = transitionPanel(second.state, {
      type: 'repository-sync/loaded',
      requestId: 1,
      actions: [
        { repoId: 'idA', action: 'sync', ahead: 9, behind: 9 },
        { repoId: 'idB', action: 'publish', ahead: 0, behind: 0 },
      ],
    })
    assert.equal(stale.state, second.state)
    assert.deepEqual(stale.effects, [])

    const accepted = transition(second.state, {
      type: 'repository-sync/loaded',
      requestId: 2,
      actions: [{ repoId: 'idA', action: 'sync', ahead: 1, behind: 0 }],
    })
    assert.deepEqual(
      [...selectRepositorySyncActions(accepted).entries()],
      [['idA', { action: 'sync', ahead: 1, behind: 0 }]],
    )
    assert.equal(accepted.repositorySync.requestId, 2)
    assert.equal(accepted.repositorySync.loading, false)

    // A late answer for an already settled request is ignored too.
    const duplicate = transitionPanel(accepted, {
      type: 'repository-sync/loaded',
      requestId: 2,
      actions: [{ repoId: 'idB', action: 'publish', ahead: 0, behind: 0 }],
    })
    assert.equal(duplicate.state, accepted)
  })

  it('replaces stored rows on success, preserves requested rows on failure and remembers the selected override', () => {
    let state = stateWithHostActions([
      { repoId: 'idA', action: 'sync', ahead: 9, behind: 9 },
      { repoId: 'idB', action: 'publish', ahead: 0, behind: 0 },
    ])
    assert.equal(actionOf(state, 'idB')?.action, 'publish')

    // Selected live status overrides the Host answer immediately.
    state = loadStatus(state, statusOf('/work/a', { upstream: 'origin/main', ahead: 5, behind: 2 }))
    assert.deepEqual(actionOf(state, 'idA'), {
      action: 'sync',
      ahead: 5,
      behind: 2,
    })
    assert.deepEqual(actionOf(state, 'idB'), publish)

    // A fresh Host answer cannot replace the selected row's live state.
    const reread = loadRepositories(state, [entryA, entryB])
    state = transition(reread.state, {
      type: 'repository-sync/loaded',
      requestId: reread.state.repositorySync.requestId,
      actions: [
        { repoId: 'idA', action: 'sync', ahead: 9, behind: 9 },
        { repoId: 'idB', action: 'publish', ahead: 0, behind: 0 },
      ],
    })
    assert.deepEqual(actionOf(state, 'idA'), {
      action: 'sync',
      ahead: 5,
      behind: 2,
    })

    // Switching away keeps the remembered live state until the new row's
    // status loads.
    const switched = selectRepo(state, 'idB')
    assert.equal(switched.repository.repoId, 'idB')
    assert.deepEqual(actionOf(switched, 'idA'), {
      action: 'sync',
      ahead: 5,
      behind: 2,
    })
    assert.deepEqual(actionOf(switched, 'idB'), publish)

    const withB = loadStatus(
      switched,
      statusOf('/work/b', { upstream: 'origin/main', ahead: 3, behind: 1 }),
    )
    assert.deepEqual(actionOf(withB, 'idB'), {
      action: 'sync',
      ahead: 3,
      behind: 1,
    })
    assert.deepEqual(actionOf(withB, 'idA'), {
      action: 'sync',
      ahead: 5,
      behind: 2,
    })

    const backToA = selectRepo(withB, 'idA')
    assert.deepEqual(actionOf(backToA, 'idA'), {
      action: 'sync',
      ahead: 5,
      behind: 2,
    })
    assert.deepEqual(actionOf(backToA, 'idB'), {
      action: 'sync',
      ahead: 3,
      behind: 1,
    })

    // A failed reread keeps only the requested identities' previous states.
    const failedRead = loadRepositories(backToA, [entryA])
    const failed = transition(failedRead.state, {
      type: 'repository-sync/load-failed',
      requestId: failedRead.state.repositorySync.requestId,
    })
    assert.equal(failed.repositorySync.loading, false)
    assert.deepEqual([...selectRepositorySyncActions(failed).keys()], ['idA'])
    assert.deepEqual(actionOf(failed, 'idA'), {
      action: 'sync',
      ahead: 5,
      behind: 2,
    })
  })

  it('remembers a same-key identity refresh under the new identity', () => {
    let state = stateWithHostActions([{ repoId: 'idA', action: 'sync', ahead: 9, behind: 9 }])
    state = loadStatus(state, statusOf('/work/a', { upstream: 'origin/main', ahead: 5, behind: 2 }))
    const refreshed = transition(state, {
      type: 'repository/changed',
      key: '/work/a',
      repoId: 'idA2',
    })
    assert.deepEqual(actionOf(refreshed, 'idA2'), {
      action: 'sync',
      ahead: 5,
      behind: 2,
    })
    assert.deepEqual(actionOf(refreshed, 'idA'), {
      action: 'sync',
      ahead: 5,
      behind: 2,
    })
  })

  it('removes the selected row for detached, unborn and remote-less live facts', () => {
    const detached = loadStatus(
      stateWithHostActions([{ repoId: 'idA', action: 'publish', ahead: 0, behind: 0 }]),
      statusOf('/work/a', { detached: true }),
    )
    assert.equal(actionOf(detached, 'idA'), undefined)
    assert.equal(detached.repositorySync.actions.size, 0)

    const unborn = loadStatus(
      stateWithHostActions([{ repoId: 'idA', action: 'publish', ahead: 0, behind: 0 }]),
      statusOf('/work/a', { unborn: true }),
    )
    assert.equal(actionOf(unborn, 'idA'), undefined)

    let noRemote = loadStatus(
      stateWithHostActions([{ repoId: 'idA', action: 'publish', ahead: 0, behind: 0 }]),
      statusOf('/work/a', { upstream: null }),
    )
    // While the remote list is unknown the previous Host answer keeps the
    // publish action alive.
    assert.deepEqual(actionOf(noRemote, 'idA'), publish)
    noRemote = loadRemotes(noRemote, [])
    assert.equal(actionOf(noRemote, 'idA'), undefined)

    const upstreamWithoutRemotes = loadRemotes(
      loadStatus(
        stateWithHostActions([{ repoId: 'idA', action: 'sync', ahead: 9, behind: 9 }]),
        statusOf('/work/a', { upstream: 'origin/main', ahead: 4, behind: 2 }),
      ),
      [],
    )
    assert.deepEqual(actionOf(upstreamWithoutRemotes, 'idA'), {
      action: 'sync',
      ahead: 4,
      behind: 2,
    })

    const publishWithRemote = loadRemotes(
      loadStatus(
        stateWithHostActions([{ repoId: 'idA', action: 'sync', ahead: 9, behind: 9 }]),
        statusOf('/work/a', { upstream: null }),
      ),
      [origin],
    )
    assert.deepEqual(actionOf(publishWithRemote, 'idA'), publish)

    const noFallback = loadStatus(
      visibleWithRepositories([entryA]),
      statusOf('/work/a', { upstream: null }),
    )
    assert.equal(actionOf(noFallback, 'idA'), undefined)

    const publishFallback = loadStatus(
      stateWithHostActions([{ repoId: 'idA', action: 'sync', ahead: 1, behind: 1 }]),
      statusOf('/work/a', { upstream: null }),
    )
    assert.deepEqual(actionOf(publishFallback, 'idA'), publish)
  })

  it('keeps the slice identity for unrelated transitions and selectors return its map', () => {
    const state = visibleWithRepositories()
    const slice: RepositorySyncSlice = selectRepositorySync(state)
    assert.equal(slice, state.repositorySync)
    assert.equal(selectRepositorySyncActions(state), slice.actions)
    const next = transition(state, { type: 'changes/message-set', text: 'draft' })
    assert.equal(next.repositorySync, slice)
  })
})

function selectRepo(state: PanelState, repoId: string): PanelState {
  assert.notEqual(state.repository.repoId, repoId)
  return transition(state, { type: 'discovery/select-requested', repoId })
}

describe('repository sync-state read runtime', () => {
  it('reads one batch for the shown identities with the runtime session caller', async () => {
    const reply = deferred<unknown>()
    const fixture = createFixture(() => reply.promise)
    fixture.runtime.store.dispatch({ type: 'repository-sync/visibility-set', visible: true })
    triggerDiscovery(fixture, [entryA, entryB])

    const call = syncCallOf(fixture, 0)
    assert.equal(call.op, 'repository-sync-states')
    assert.deepEqual(call.payload, { repoIds: ['idA', 'idB'] })
    assert.equal(call.signal?.aborted, false)
    let state = fixture.runtime.store.getState()
    assert.equal(state.repositorySync.loading, true)
    assert.deepEqual(state.repositorySync.requestedIds, ['idA', 'idB'])

    reply.resolve({
      actions: [
        { repoId: 'idA', action: 'sync', ahead: 2.9, behind: -1 },
        { repoId: 'idB', action: 'publish', ahead: 0, behind: 0 },
        { repoId: 'idC', action: 'sync', ahead: 7, behind: 7 },
      ],
    })
    await flush()
    state = fixture.runtime.store.getState()
    assert.equal(state.repositorySync.loading, false)
    assert.deepEqual(state.repositorySync.requestedIds, [])
    assert.deepEqual(
      [...selectRepositorySyncActions(state).entries()],
      [
        ['idA', { action: 'sync', ahead: 2, behind: 0 }],
        ['idB', publish],
      ],
    )

    // A later successful read replaces the whole map.
    const second = deferred<unknown>()
    let reads = 0
    const replaceFixture = createFixture(() => {
      reads += 1
      return reads === 1
        ? Promise.resolve({
            actions: [
              { repoId: 'idA', action: 'sync', ahead: 1, behind: 1 },
              { repoId: 'idB', action: 'publish', ahead: 0, behind: 0 },
            ],
          })
        : second.promise
    })
    replaceFixture.runtime.store.dispatch({
      type: 'repository-sync/visibility-set',
      visible: true,
    })
    triggerDiscovery(replaceFixture, [entryA, entryB])
    await flush()
    assert.equal(actionOf(replaceFixture.runtime.store.getState(), 'idB')?.action, 'publish')
    triggerDiscovery(replaceFixture, [entryA, entryB])
    assert.deepEqual(syncRequestIds(replaceFixture), [
      ['idA', 'idB'],
      ['idA', 'idB'],
    ])
    second.resolve({
      actions: [{ repoId: 'idA', action: 'sync', ahead: 4, behind: 1 }],
    })
    await flush()
    assert.deepEqual(
      [...selectRepositorySyncActions(replaceFixture.runtime.store.getState()).entries()],
      [['idA', { action: 'sync', ahead: 4, behind: 1 }]],
    )
  })

  it('keeps requested rows on failure and ignores a cancelled failure', async () => {
    let rejectNext: (reason: unknown) => void = () => {}
    let calls = 0
    const fixture = createFixture(() => {
      calls += 1
      if (calls === 1) {
        return Promise.resolve({
          actions: [
            { repoId: 'idA', action: 'sync', ahead: 1, behind: 2 },
            { repoId: 'idB', action: 'publish', ahead: 0, behind: 0 },
          ],
        })
      }
      return new Promise((_resolve, reject) => {
        rejectNext = reject
      })
    })
    fixture.runtime.store.dispatch({ type: 'repository-sync/visibility-set', visible: true })
    triggerDiscovery(fixture, [entryA, entryB])
    await flush()
    assert.equal(actionOf(fixture.runtime.store.getState(), 'idB')?.action, 'publish')

    // The new list keeps only idA; its failure keeps idA's previous state and
    // drops the identity the list no longer shows.
    triggerDiscovery(fixture, [entryA])
    assert.deepEqual(syncRequestIds(fixture), [['idA', 'idB'], ['idA']])
    rejectNext(makeFailure('git-command-failed', 'sync failed'))
    await flush()
    let state = fixture.runtime.store.getState()
    assert.equal(state.repositorySync.loading, false)
    assert.deepEqual([...selectRepositorySyncActions(state).keys()], ['idA'])
    assert.deepEqual(actionOf(state, 'idA'), { action: 'sync', ahead: 1, behind: 2 })

    // A cancelled failure settles the request without filtering the rows.
    const beforeCancel = selectRepositorySyncActions(state)
    triggerDiscovery(fixture, [entryA])
    rejectNext(makeFailure('cancelled', 'cancelled'))
    await flush()
    state = fixture.runtime.store.getState()
    assert.equal(state.repositorySync.loading, false)
    assert.equal(selectRepositorySyncActions(state), beforeCancel)
  })

  it('aborts and drops old answers when the list changes, visibility hides or the runtime disposes', async () => {
    const first = deferred<unknown>()
    const second = deferred<unknown>()
    const third = deferred<unknown>()
    let calls = 0
    const fixture = createFixture(() => {
      calls += 1
      if (calls === 1) return first.promise
      if (calls === 2) return second.promise
      return third.promise
    })
    fixture.runtime.store.dispatch({ type: 'repository-sync/visibility-set', visible: true })
    triggerDiscovery(fixture, [entryA, entryB])
    const firstCall = syncCallOf(fixture, 0)

    triggerDiscovery(fixture, [entryB])
    assert.equal(firstCall.signal?.aborted, true)
    const secondCall = syncCallOf(fixture, 1)
    assert.equal(secondCall.signal?.aborted, false)
    assert.deepEqual(secondCall.payload, { repoIds: ['idB'] })

    first.resolve({ actions: [{ repoId: 'idA', action: 'sync', ahead: 9, behind: 9 }] })
    await flush()
    assert.equal(selectRepositorySyncActions(fixture.runtime.store.getState()).size, 0)

    second.resolve({ actions: [{ repoId: 'idB', action: 'publish', ahead: 0, behind: 0 }] })
    await flush()
    assert.deepEqual(
      [...selectRepositorySyncActions(fixture.runtime.store.getState()).entries()],
      [['idB', publish]],
    )

    // Hiding cancels the active read and keeps the answered rows.
    triggerDiscovery(fixture, [entryA, entryB])
    const thirdCall = syncCallOf(fixture, 2)
    fixture.runtime.store.dispatch({
      type: 'repository-sync/visibility-set',
      visible: false,
    })
    assert.equal(thirdCall.signal?.aborted, true)
    third.resolve({
      actions: [{ repoId: 'idA', action: 'sync', ahead: 1, behind: 1 }],
    })
    await flush()
    let state = fixture.runtime.store.getState()
    assert.equal(state.repositorySync.loading, false)
    assert.deepEqual([...selectRepositorySyncActions(state).entries()], [['idB', publish]])

    // Disposing aborts the in-flight request and drops its late answer.
    const fourth = deferred<unknown>()
    const disposed = createFixture(() => fourth.promise)
    disposed.runtime.store.dispatch({ type: 'repository-sync/visibility-set', visible: true })
    triggerDiscovery(disposed, [entryA])
    const inFlight = syncCallOf(disposed, 0)
    disposed.runtime.dispose()
    assert.equal(inFlight.signal?.aborted, true)
    fourth.resolve({
      actions: [{ repoId: 'idA', action: 'sync', ahead: 2, behind: 2 }],
    })
    await flush()
    state = disposed.runtime.store.getState()
    assert.equal(selectRepositorySyncActions(state).size, 0)
  })

  it('ignores hidden reads, stale read effects and a missing Session caller', async () => {
    const fixture = createFixture(() => Promise.resolve({ actions: [] }))
    fixture.runtime.reads.handleEffect({
      type: 'read-repository-sync-states',
      requestId: 0,
      repoIds: ['idA'],
    })
    fixture.runtime.store.dispatch({ type: 'repository-sync/visibility-set', visible: true })
    triggerDiscovery(fixture, [entryA])
    // The fixture has a caller; the effect with request id 0 stays stale.
    assert.equal(syncRequestIds(fixture).length, 1)

    const hidden = createFixture(() => Promise.resolve({ actions: [] }))
    triggerDiscovery(hidden, [entryA])
    await flush()
    assert.equal(syncRequestIds(hidden).length, 0)

    const noCaller = createPanelRuntime()
    noCaller.store.dispatch({ type: 'discovery/load-started' })
    noCaller.store.dispatch({ type: 'repository-sync/visibility-set', visible: true })
    const state = noCaller.store.getState()
    noCaller.store.dispatch({
      type: 'discovery/load-succeeded',
      requestId: state.discovery.requestId,
      value: { sessionDirectory: '/work', repositories: [entryA], truncated: false },
    })
    await flush()
    assert.equal(noCaller.store.getState().repositorySync.loading, false)
  })
})

describe('repository sync-state hook boundary', () => {
  it('keeps state, guards and RPC out of the feature hook', async () => {
    const source = await readFile(
      new URL('../src/client/panel/hooks/useRepositorySyncStates.ts', import.meta.url),
      'utf8',
    )
    for (const forbidden of ['useState', 'useRequestGuard', 'sessionCall', 'new Map']) {
      assert.equal(source.includes(forbidden), false, `hook must not contain ${forbidden}`)
    }
    const rows = await readFile(
      new URL('../src/client/panel/hooks/useRepositoryRows.ts', import.meta.url),
      'utf8',
    )
    for (const forbidden of ['sessionCall', 'useRequestGuard', 'new Map']) {
      assert.equal(rows.includes(forbidden), false, `rows hook must not contain ${forbidden}`)
    }
  })
})
