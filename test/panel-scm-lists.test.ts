import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { makeFailure } from '../src/client/data/caller.ts'
import type {
  PanelEvent,
  PanelState,
  ReadScmListsEffect,
  ScmListsBranchesFailedEvent,
  ScmListsBranchesLoadedEvent,
  ScmListsFailedEvent,
  ScmListsLoadedEvent,
} from '../src/client/panel/panel-model.ts'
import {
  INITIAL_PANEL_STATE,
  selectScmLists,
  transitionPanel,
} from '../src/client/panel/panel-model.ts'
import { createPanelRuntime } from '../src/client/panel/panel-runtime.ts'
import type {
  BranchInfo,
  CallOptions,
  RemoteBranchInfo,
  RemoteInfo,
  SessionCall,
  StashEntry,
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

const key = '/work/a'
const keyB = '/work/b'
const branchMain: BranchInfo = { name: 'main', current: true }
const branchFeature: BranchInfo = { name: 'feature', current: false }
const remoteTopic: RemoteBranchInfo = {
  name: 'origin/topic',
  remote: 'origin',
  branch: 'topic',
}
const origin: RemoteInfo = {
  name: 'origin',
  fetchUrl: 'https://host/repo.git',
  pushUrl: 'https://host/repo.git',
}
const stash: StashEntry = {
  ref: 'stash@{0}',
  oid: 'abc123',
  author: 'A',
  authoredAt: 1,
  message: 'WIP',
}

function stateAfterRepository(repoKey: string, repoId: string): PanelState {
  return transitionPanel(INITIAL_PANEL_STATE, {
    type: 'repository/changed',
    key: repoKey,
    repoId,
  }).state
}

function transition(state: PanelState, event: PanelEvent): PanelState {
  return transitionPanel(state, event).state
}

function openMenu(state: PanelState, menu: 'workspace' | 'repository' = 'workspace') {
  return transitionPanel(state, {
    type: 'surfaces/event',
    event: { type: 'toggle-menu', menu },
  })
}

function loadStarted(state: PanelState): PanelState {
  return transition(state, {
    type: 'scmLists/load-started',
    repoKey: state.repository.key,
    repoId: state.repository.repoId,
    epoch: state.repository.epoch,
  })
}

function roundScope(state: PanelState) {
  return {
    repoKey: state.repository.key,
    repoId: state.repository.repoId,
    epoch: state.repository.epoch,
    requestId: state.scmLists.requestId,
  }
}

function readEffect(state: PanelState, mode: 'load' | 'reload' = 'load'): ReadScmListsEffect {
  return {
    type: 'read-scm-lists',
    scope: {
      repoKey: state.repository.key,
      repoId: state.repository.repoId,
      epoch: state.repository.epoch,
      operationId: null,
    },
    mode,
  }
}

function branchesLoaded(
  state: PanelState,
  branches: readonly BranchInfo[] = [branchMain],
  remoteBranches: readonly RemoteBranchInfo[] = [remoteTopic],
): ScmListsBranchesLoadedEvent {
  return {
    type: 'scmLists/branches-loaded',
    ...roundScope(state),
    branches: [...branches],
    remoteBranches: [...remoteBranches],
  }
}

function branchesFailed(
  state: PanelState,
  failure = { code: 'git-command-failed', message: 'no branches' },
): ScmListsBranchesFailedEvent {
  return {
    type: 'scmLists/branches-failed',
    ...roundScope(state),
    failure,
  }
}

function tagsLoaded(state: PanelState, items: readonly string[] = ['v1']): ScmListsLoadedEvent {
  return { type: 'scmLists/loaded', key: 'tags', ...roundScope(state), items: [...items] }
}

function stashesLoaded(
  state: PanelState,
  items: readonly StashEntry[] = [stash],
): ScmListsLoadedEvent {
  return { type: 'scmLists/loaded', key: 'stashes', ...roundScope(state), items: [...items] }
}

function remotesLoaded(
  state: PanelState,
  items: readonly RemoteInfo[] = [origin],
): ScmListsLoadedEvent {
  return { type: 'scmLists/loaded', key: 'remotes', ...roundScope(state), items: [...items] }
}

function tagsFailed(
  state: PanelState,
  failure = { code: 'git-command-failed', message: 'no tags' },
): ScmListsFailedEvent {
  return { type: 'scmLists/failed', key: 'tags', ...roundScope(state), failure }
}

function listsValue(op: string): unknown {
  if (op === 'branches') return { branches: [branchMain], remoteBranches: [remoteTopic] }
  if (op === 'tags') return { tags: ['v1'] }
  if (op === 'stashes') return { stashes: [stash] }
  if (op === 'remotes') return { remotes: [origin] }
  return { ok: true }
}

interface Fixture {
  readonly runtime: ReturnType<typeof createPanelRuntime>
  readonly calls: Array<{
    readonly op: string
    readonly payload: Record<string, unknown> | undefined
    readonly signal: AbortSignal | undefined
  }>
}

function createFixture(handler: FakeHandler): Fixture {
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

function readyFixture(handler: FakeHandler): Fixture {
  const fixture = createFixture(handler)
  fixture.runtime.store.dispatch({ type: 'repository/changed', key, repoId: 'idA' })
  return fixture
}

describe('SCM lazy list model', () => {
  it('starts one round on the menu open edge and keeps the cache across close and reopen', () => {
    const repo = stateAfterRepository(key, 'idA')
    assert.equal(repo.scmLists.requestId, 0)
    const opened = openMenu(repo, 'workspace')
    assert.deepEqual(opened.effects, [readEffect(repo)])
    assert.equal(opened.state.scmLists, repo.scmLists)

    const started = loadStarted(opened.state)
    assert.equal(started.scmLists.requestId, 1)
    for (const list of Object.values(started.scmLists.lists)) {
      assert.equal(list.loading, true)
      assert.equal(list.failure, null)
      assert.equal(list.loaded, false)
    }

    // Moving directly between the two Source Control menus keeps the menu
    // open and starts no additional round.
    const switched = transitionPanel(started, {
      type: 'surfaces/event',
      event: { type: 'toggle-menu', menu: 'repository' },
    })
    assert.equal(switched.state.surfaces.menu, 'repository')
    assert.equal(switched.state.scmLists, started.scmLists)
    assert.deepEqual(switched.effects, [])

    const withBranches = transition(switched.state, branchesLoaded(started))
    const withTags = transition(withBranches, tagsLoaded(withBranches))
    assert.deepEqual(withTags.scmLists.lists.branches.items, [branchMain])
    assert.deepEqual(withTags.scmLists.lists.remoteBranches.items, [remoteTopic])
    assert.deepEqual(withTags.scmLists.lists.tags.items, ['v1'])

    // Closing while some lists still load cancels the round, clears loading
    // and keeps the rows already read.
    const closed = transitionPanel(withTags, {
      type: 'surfaces/event',
      event: { type: 'close-menu', menu: 'repository' },
    })
    assert.equal(closed.state.surfaces.menu, null)
    assert.equal(closed.state.scmLists.requestId, 2)
    assert.deepEqual(closed.effects, [{ type: 'cancel-scm-lists', requestId: 1 }])
    for (const list of Object.values(closed.state.scmLists.lists)) {
      assert.equal(list.loading, false)
    }
    assert.deepEqual(closed.state.scmLists.lists.branches.items, [branchMain])
    assert.deepEqual(closed.state.scmLists.lists.tags.items, ['v1'])

    // A closed menu never reads on its own; reopening keeps the cached rows
    // while a fresh round starts.
    const reopened = openMenu(closed.state, 'workspace')
    assert.deepEqual(reopened.effects, [readEffect(closed.state)])
    assert.equal(reopened.state.scmLists.requestId, 2)
    assert.deepEqual(reopened.state.scmLists.lists.branches.items, [branchMain])
    const restarted = loadStarted(reopened.state)
    assert.equal(restarted.scmLists.requestId, 3)
    assert.equal(restarted.scmLists.lists.branches.loading, true)
    assert.deepEqual(restarted.scmLists.lists.branches.items, [branchMain])
  })

  it('updates one RPC per group, keeps other lists independent and keeps stale rows on failure', () => {
    const started = loadStarted(openMenu(stateAfterRepository(key, 'idA')).state)
    const loaded = transition(started, branchesLoaded(started))
    assert.equal(loaded.scmLists.lists.branches.loading, false)
    assert.equal(loaded.scmLists.lists.remoteBranches.loading, false)
    assert.deepEqual(loaded.scmLists.lists.branches.items, [branchMain])
    assert.deepEqual(loaded.scmLists.lists.remoteBranches.items, [remoteTopic])

    const failedTags = transition(loaded, tagsFailed(loaded))
    assert.equal(failedTags.scmLists.lists.tags.failure?.code, 'git-command-failed')
    assert.equal(failedTags.scmLists.lists.tags.loaded, true)
    assert.equal(failedTags.scmLists.lists.tags.loading, false)
    assert.equal(failedTags.scmLists.lists.stashes.loading, true)
    assert.deepEqual(failedTags.scmLists.lists.branches.items, [branchMain])

    const loadedRest = transition(
      transition(failedTags, stashesLoaded(failedTags)),
      remotesLoaded(loaded),
    )
    assert.deepEqual(loadedRest.scmLists.lists.stashes.items, [stash])
    assert.deepEqual(loadedRest.scmLists.lists.remotes.items, [origin])
    assert.equal(loadedRest.scmLists.lists.tags.failure?.code, 'git-command-failed')

    const branchFailure = branchesFailed(loadedRest)
    const failedBranches = transition(loadedRest, branchFailure)
    assert.equal(
      failedBranches.scmLists.lists.branches.failure,
      failedBranches.scmLists.lists.remoteBranches.failure,
    )
    assert.equal(failedBranches.scmLists.lists.branches.failure?.code, 'git-command-failed')
    assert.equal(failedBranches.scmLists.lists.branches.loading, false)
    assert.equal(failedBranches.scmLists.lists.remoteBranches.loading, false)
    assert.deepEqual(failedBranches.scmLists.lists.branches.items, [branchMain])
    assert.equal(failedBranches.scmLists.lists.tags.failure?.code, 'git-command-failed')
    assert.deepEqual(failedBranches.scmLists.lists.stashes.items, [stash])
    assert.deepEqual(failedBranches.scmLists.lists.remotes.items, [origin])
  })

  it('drops answers whose scope, repoId, epoch or request id is stale', () => {
    const started = loadStarted(openMenu(stateAfterRepository(key, 'idA')).state)
    const current = transition(started, branchesLoaded(started))
    const base = roundScope(current)
    const staleEvents: PanelEvent[] = [
      { ...branchesLoaded(current), repoKey: keyB },
      { ...branchesLoaded(current), repoId: 'idOld' },
      { ...branchesLoaded(current), epoch: base.epoch + 1 },
      { ...branchesLoaded(current), requestId: base.requestId + 1 },
      { ...tagsLoaded(current), repoKey: keyB },
      { ...tagsLoaded(current), repoId: 'idOld' },
      { ...tagsLoaded(current), epoch: base.epoch + 1 },
      { ...tagsLoaded(current), requestId: base.requestId + 1 },
      { ...tagsFailed(current), requestId: base.requestId + 1 },
      { ...branchesFailed(current), repoId: 'idOld' },
    ]
    for (const event of staleEvents) {
      assert.equal(transitionPanel(current, event).state, current)
    }
    // No round started yet means request id zero carries no valid answer.
    const initial = stateAfterRepository(key, 'idA')
    const zero: BranchesLoadedEvent = {
      type: 'scmLists/branches-loaded',
      repoKey: key,
      repoId: 'idA',
      epoch: initial.repository.epoch,
      requestId: 0,
      branches: [branchFeature],
      remoteBranches: [],
    }
    assert.equal(transition(initial, zero), initial)
  })

  it('reloads every list into a fresh round while keeping rows until answers land', () => {
    const started = loadStarted(openMenu(stateAfterRepository(key, 'idA')).state)
    const loaded = transition(started, branchesLoaded(started))
    const failed = transition(loaded, tagsFailed(loaded))
    const reloaded = transitionPanel(failed, { type: 'scmLists/reload-requested' })
    assert.deepEqual(reloaded.effects, [readEffect(failed, 'reload')])
    assert.equal(reloaded.state.scmLists, failed.scmLists)

    const restarted = loadStarted(reloaded.state)
    assert.equal(restarted.scmLists.requestId, 2)
    assert.equal(restarted.scmLists.lists.tags.failure, null)
    assert.equal(restarted.scmLists.lists.tags.loading, true)
    assert.deepEqual(restarted.scmLists.lists.branches.items, [branchMain])
    const oldAnswer = transitionPanel(restarted, branchesLoaded(failed))
    assert.equal(oldAnswer.state, restarted)
  })

  it('starts a fresh round when the same-key identity refreshes while the menu stays open', () => {
    const started = loadStarted(openMenu(stateAfterRepository(key, 'idA')).state)
    const loaded = transition(started, branchesLoaded(started))
    const refreshed = transitionPanel(loaded, {
      type: 'repository/changed',
      key,
      repoId: 'idA2',
    })
    assert.equal(refreshed.state.repository.repoId, 'idA2')
    assert.equal(refreshed.state.repository.epoch, loaded.repository.epoch)
    assert.equal(refreshed.state.surfaces.menu, 'workspace')
    assert.deepEqual(refreshed.effects, [readEffect(refreshed.state, 'reload')])
    assert.equal(refreshed.state.scmLists, loaded.scmLists)

    const restarted = loadStarted(refreshed.state)
    assert.equal(restarted.scmLists.requestId, loaded.scmLists.requestId + 1)
    assert.equal(restarted.scmLists.lists.branches.loading, true)
    assert.deepEqual(restarted.scmLists.lists.branches.items, [branchMain])
    assert.equal(transitionPanel(restarted, branchesLoaded(loaded)).state, restarted)
    const accepted = transition(restarted, branchesLoaded(restarted, [branchFeature], []))
    assert.deepEqual(accepted.scmLists.lists.branches.items, [branchFeature])

    // While the menu is closed the same-key identity refresh stays cached.
    const closed = transition(loaded, {
      type: 'surfaces/event',
      event: { type: 'close-menu', menu: 'workspace' },
    })
    const refreshedClosed = transitionPanel(closed, {
      type: 'repository/changed',
      key,
      repoId: 'idA3',
    })
    assert.equal(refreshedClosed.state.scmLists, closed.scmLists)
    assert.deepEqual(refreshedClosed.effects, [])
  })

  it('treats the first repository summary root as an identity change while open', () => {
    const started = loadStarted(openMenu(stateAfterRepository(key, 'idA')).state)
    const statusStarted = transition(started, {
      type: 'status/load-started',
      repoKey: key,
      epoch: started.repository.epoch,
      silent: false,
    })
    const loaded = transitionPanel(statusStarted, {
      type: 'status/loaded',
      repoKey: key,
      epoch: started.repository.epoch,
      requestId: statusStarted.status.requestId,
      status: {
        repo: {
          root: key,
          cwd: '/work',
          branch: 'main',
          detached: false,
          unborn: false,
          upstream: null,
          ahead: 0,
          behind: 0,
          headOid: 'abc123',
        },
        files: [],
      },
      done: true,
    })
    assert.deepEqual(loaded.effects, [readEffect(loaded.state, 'reload')])
  })

  it('drops old A answers after A to B to A and closes and cancels on a key switch', () => {
    const aStarted = loadStarted(openMenu(stateAfterRepository(key, 'idA')).state)
    const aAnswer = branchesLoaded(aStarted, [branchMain], [])
    const toB = transitionPanel(aStarted, {
      type: 'repository/changed',
      key: keyB,
      repoId: 'idB',
    })
    assert.equal(toB.state.surfaces.menu, null)
    assert.equal(toB.state.repository.epoch, 2)
    assert.deepEqual(toB.effects, [
      {
        type: 'invalidate-stale',
        scope: { repoKey: keyB, repoId: 'idB', epoch: 2, operationId: null },
        previousEpoch: 1,
      },
      { type: 'cancel-scm-lists', requestId: 1 },
    ])
    assert.equal(toB.state.scmLists.requestId, 2)
    const bStarted = loadStarted(openMenu(toB.state).state)
    assert.equal(bStarted.repository.epoch, 2)
    assert.equal(bStarted.scmLists.requestId, 3)
    const toA = transitionPanel(bStarted, {
      type: 'repository/changed',
      key,
      repoId: 'idA',
    })
    assert.equal(toA.state.repository.epoch, 3)
    const aAgain = loadStarted(openMenu(toA.state).state)
    assert.equal(aAgain.scmLists.requestId, 5)
    assert.equal(transition(aAgain, aAnswer), aAgain)
    const staleB: BranchesLoadedEvent = {
      ...branchesLoaded(bStarted, [branchFeature], []),
    }
    assert.equal(transition(aAgain, staleB), aAgain)
    const fresh = transition(aAgain, branchesLoaded(aAgain, [branchFeature], []))
    assert.deepEqual(fresh.scmLists.lists.branches.items, [branchFeature])
  })

  it('keeps the SCM list slice identity for unrelated transitions', () => {
    const state = stateAfterRepository(key, 'idA')
    assert.equal(selectScmLists(state), state.scmLists)
    const next = transition(state, { type: 'changes/message-set', text: 'draft' })
    assert.equal(next.scmLists, state.scmLists)
  })
})

type BranchesLoadedEvent = ScmListsBranchesLoadedEvent

describe('SCM lazy list read runtime', () => {
  it('opens one round with one branches RPC filling both branch lists plus independent lists', async () => {
    const fixture = readyFixture((op) => Promise.resolve(listsValue(op)))
    fixture.runtime.store.dispatch({
      type: 'surfaces/event',
      event: { type: 'toggle-menu', menu: 'workspace' },
    })
    assert.deepEqual(
      fixture.calls.map((call) => call.op),
      ['branches', 'tags', 'stashes', 'remotes'],
    )
    for (const call of fixture.calls) {
      assert.deepEqual(call.payload, { repoId: 'idA' })
      assert.equal(call.signal?.aborted, false)
    }
    await flush()
    const state = fixture.runtime.store.getState()
    assert.equal(state.scmLists.requestId, 1)
    assert.deepEqual(state.scmLists.lists.branches.items, [branchMain])
    assert.deepEqual(state.scmLists.lists.remoteBranches.items, [remoteTopic])
    assert.deepEqual(state.scmLists.lists.tags.items, ['v1'])
    assert.deepEqual(state.scmLists.lists.stashes.items, [stash])
    assert.deepEqual(state.scmLists.lists.remotes.items, [origin])
    for (const list of Object.values(state.scmLists.lists)) {
      assert.equal(list.loading, false)
      assert.equal(list.loaded, true)
      assert.equal(list.failure, null)
    }
  })

  it('coalesces duplicate loads, aborts superseded rounds and drops late answers on reload', async () => {
    const firstBranches = deferred<unknown>()
    const secondBranches = deferred<unknown>()
    let branchReads = 0
    const fixture = readyFixture((op) => {
      if (op !== 'branches') return Promise.resolve(listsValue(op))
      branchReads += 1
      return branchReads === 1 ? firstBranches.promise : secondBranches.promise
    })
    fixture.runtime.store.dispatch({
      type: 'surfaces/event',
      event: { type: 'toggle-menu', menu: 'workspace' },
    })
    assert.equal(branchReads, 1)
    const openEffect = readEffect(fixture.runtime.store.getState(), 'load')
    const joinedFirst = fixture.runtime.reads.scmLists.load(openEffect)
    const joinedSecond = fixture.runtime.reads.scmLists.load(openEffect)
    assert.equal(joinedFirst, joinedSecond)
    assert.equal(branchReads, 1)

    const reload = fixture.runtime.reads.scmLists.reload()
    assert.equal(branchReads, 2)
    assert.equal(fixture.calls[0]?.signal?.aborted, true)
    assert.equal(fixture.calls[4]?.signal?.aborted, false)
    secondBranches.resolve({ branches: [branchFeature], remoteBranches: [] })
    await reload
    let state = fixture.runtime.store.getState()
    assert.equal(state.scmLists.requestId, 2)
    assert.deepEqual(state.scmLists.lists.branches.items, [branchFeature])
    assert.deepEqual(state.scmLists.lists.remoteBranches.items, [])

    firstBranches.resolve({ branches: [branchMain], remoteBranches: [remoteTopic] })
    await joinedFirst
    await flush()
    state = fixture.runtime.store.getState()
    assert.deepEqual(state.scmLists.lists.branches.items, [branchFeature])
    assert.deepEqual(state.scmLists.lists.remoteBranches.items, [])
  })

  it('fails branches and remote branches together while other lists stay independent', async () => {
    const branchFixture = readyFixture((op) => {
      if (op === 'branches') return Promise.reject(makeFailure('git-command-failed', 'no branches'))
      return Promise.resolve(listsValue(op))
    })
    branchFixture.runtime.store.dispatch({
      type: 'surfaces/event',
      event: { type: 'toggle-menu', menu: 'workspace' },
    })
    await flush()
    let state = branchFixture.runtime.store.getState()
    assert.equal(state.scmLists.lists.branches.failure?.code, 'git-command-failed')
    assert.equal(state.scmLists.lists.remoteBranches.failure, state.scmLists.lists.branches.failure)
    assert.equal(state.scmLists.lists.branches.loading, false)
    assert.equal(state.scmLists.lists.remoteBranches.loading, false)
    assert.deepEqual(state.scmLists.lists.tags.items, ['v1'])
    assert.deepEqual(state.scmLists.lists.remotes.items, [origin])
    assert.equal(branchFixture.calls.length, 4)

    const tagsFixture = readyFixture((op) => {
      if (op === 'tags') return Promise.reject(makeFailure('git-command-failed', 'no tags'))
      if (op === 'stashes') return Promise.reject(makeFailure('cancelled', 'cancelled'))
      return Promise.resolve(listsValue(op))
    })
    tagsFixture.runtime.store.dispatch({
      type: 'surfaces/event',
      event: { type: 'toggle-menu', menu: 'workspace' },
    })
    await flush()
    state = tagsFixture.runtime.store.getState()
    assert.equal(state.scmLists.lists.tags.failure?.code, 'git-command-failed')
    assert.deepEqual(state.scmLists.lists.branches.items, [branchMain])
    assert.deepEqual(state.scmLists.lists.remoteBranches.items, [remoteTopic])
    assert.equal(state.scmLists.lists.stashes.failure, null)
    assert.equal(state.scmLists.lists.stashes.loading, false)
    assert.deepEqual(state.scmLists.lists.remotes.items, [origin])
    assert.equal(tagsFixture.calls.length, 4)
  })

  it('falls back to empty arrays when a list answer omits its array', async () => {
    const fixture = readyFixture(() => Promise.resolve({ ok: true }))
    fixture.runtime.store.dispatch({
      type: 'surfaces/event',
      event: { type: 'toggle-menu', menu: 'workspace' },
    })
    await flush()
    const state = fixture.runtime.store.getState()
    assert.deepEqual(state.scmLists.lists.branches.items, [])
    assert.deepEqual(state.scmLists.lists.remoteBranches.items, [])
    assert.deepEqual(state.scmLists.lists.tags.items, [])
    assert.deepEqual(state.scmLists.lists.stashes.items, [])
    assert.deepEqual(state.scmLists.lists.remotes.items, [])
    assert.equal(state.scmLists.lists.branches.loaded, true)
  })

  it('cancels the active round when the menu closes and reads nothing extra', async () => {
    const branches = deferred<unknown>()
    const fixture = readyFixture((op) => {
      if (op === 'branches') return branches.promise
      return Promise.resolve(listsValue(op))
    })
    fixture.runtime.store.dispatch({
      type: 'surfaces/event',
      event: { type: 'toggle-menu', menu: 'workspace' },
    })
    await flush()
    let state = fixture.runtime.store.getState()
    assert.equal(state.scmLists.lists.branches.loading, true)
    assert.deepEqual(state.scmLists.lists.tags.items, ['v1'])
    assert.equal(fixture.calls.length, 4)

    fixture.runtime.store.dispatch({
      type: 'surfaces/event',
      event: { type: 'close-menu', menu: 'workspace' },
    })
    for (const call of fixture.calls) assert.equal(call.signal?.aborted, true)
    assert.equal(fixture.calls.length, 4)
    state = fixture.runtime.store.getState()
    assert.equal(state.scmLists.requestId, 2)
    assert.equal(state.scmLists.lists.branches.loading, false)
    assert.equal(state.scmLists.lists.remoteBranches.loading, false)
    assert.deepEqual(state.scmLists.lists.tags.items, ['v1'])

    branches.resolve({ branches: [branchMain], remoteBranches: [remoteTopic] })
    await flush()
    state = fixture.runtime.store.getState()
    assert.deepEqual(state.scmLists.lists.branches.items, [])
    assert.equal(fixture.calls.length, 4)
  })

  it('retries failed lists after reload and clears their failures on success', async () => {
    let fail = true
    const fixture = readyFixture((op) => {
      if (op === 'branches' && fail) {
        return Promise.reject(makeFailure('git-command-failed', 'no branches'))
      }
      return Promise.resolve(listsValue(op))
    })
    fixture.runtime.store.dispatch({
      type: 'surfaces/event',
      event: { type: 'toggle-menu', menu: 'workspace' },
    })
    await flush()
    let state = fixture.runtime.store.getState()
    assert.equal(state.scmLists.lists.branches.failure?.code, 'git-command-failed')
    assert.equal(fixture.calls.length, 4)

    fail = false
    await fixture.runtime.reads.scmLists.reload()
    state = fixture.runtime.store.getState()
    assert.equal(state.scmLists.requestId, 2)
    assert.equal(state.scmLists.lists.branches.failure, null)
    assert.equal(state.scmLists.lists.remoteBranches.failure, null)
    assert.deepEqual(state.scmLists.lists.branches.items, [branchMain])
    assert.deepEqual(state.scmLists.lists.remoteBranches.items, [remoteTopic])
    assert.equal(fixture.calls.length, 8)
  })

  it('aborts the active round and drops its answers on dispose', async () => {
    const branches = deferred<unknown>()
    const tags = deferred<unknown>()
    const stashes = deferred<unknown>()
    const remotes = deferred<unknown>()
    const fixture = readyFixture((op) => {
      if (op === 'branches') return branches.promise
      if (op === 'tags') return tags.promise
      if (op === 'stashes') return stashes.promise
      return remotes.promise
    })
    fixture.runtime.store.dispatch({
      type: 'surfaces/event',
      event: { type: 'toggle-menu', menu: 'workspace' },
    })
    assert.equal(fixture.calls.length, 4)
    fixture.runtime.dispose()
    for (const call of fixture.calls) assert.equal(call.signal?.aborted, true)
    branches.resolve({ branches: [branchMain], remoteBranches: [remoteTopic] })
    tags.resolve({ tags: ['v1'] })
    stashes.resolve({ stashes: [stash] })
    remotes.resolve({ remotes: [origin] })
    await flush()
    const state = fixture.runtime.store.getState()
    assert.equal(state.scmLists.requestId, 1)
    assert.equal(state.scmLists.lists.branches.loaded, false)
    assert.deepEqual(state.scmLists.lists.branches.items, [])
    await fixture.runtime.reads.scmLists.reload()
    assert.equal(fixture.calls.length, 4)
  })

  it('ignores stale read effects that do not match the current scope', async () => {
    const fixture = readyFixture((op) => Promise.resolve(listsValue(op)))
    fixture.runtime.reads.handleEffect({
      type: 'read-scm-lists',
      scope: { repoKey: keyB, repoId: 'idB', epoch: 1, operationId: null },
      mode: 'load',
    })
    fixture.runtime.reads.handleEffect({
      type: 'read-scm-lists',
      scope: { repoKey: key, repoId: 'idOld', epoch: 1, operationId: null },
      mode: 'load',
    })
    fixture.runtime.reads.handleEffect({
      type: 'read-scm-lists',
      scope: { repoKey: key, repoId: 'idA', epoch: 0, operationId: null },
      mode: 'load',
    })
    await flush()
    assert.equal(fixture.calls.length, 0)
    assert.equal(fixture.runtime.store.getState().scmLists.requestId, 0)
  })

  it('reloads on a same-key identity refresh and drops old answers after a switch', async () => {
    const oldBranches = deferred<unknown>()
    const switchedBranches = deferred<unknown>()
    const fixture = readyFixture((op, payload) => {
      if (op !== 'branches') return Promise.resolve(listsValue(op))
      if (payload?.repoId === 'idA') return oldBranches.promise
      if (payload?.repoId === 'idA2') {
        return Promise.resolve({ branches: [branchFeature], remoteBranches: [] })
      }
      return switchedBranches.promise
    })
    fixture.runtime.store.dispatch({
      type: 'surfaces/event',
      event: { type: 'toggle-menu', menu: 'workspace' },
    })
    await flush()
    assert.equal(fixture.runtime.store.getState().scmLists.lists.branches.loading, true)

    fixture.runtime.store.dispatch({
      type: 'repository/changed',
      key,
      repoId: 'idA2',
    })
    assert.equal(fixture.calls[0]?.signal?.aborted, true)
    assert.equal(fixture.calls[4]?.payload?.repoId, 'idA2')
    await flush()
    let state = fixture.runtime.store.getState()
    assert.equal(state.repository.repoId, 'idA2')
    assert.equal(state.scmLists.requestId, 2)
    assert.deepEqual(state.scmLists.lists.branches.items, [branchFeature])
    assert.equal(fixture.calls.length, 8)

    oldBranches.resolve({ branches: [branchMain], remoteBranches: [remoteTopic] })
    await flush()
    state = fixture.runtime.store.getState()
    assert.deepEqual(state.scmLists.lists.branches.items, [branchFeature])
    assert.deepEqual(state.scmLists.lists.remoteBranches.items, [])

    fixture.runtime.store.dispatch({
      type: 'repository/changed',
      key: keyB,
      repoId: 'idB',
    })
    fixture.runtime.store.dispatch({
      type: 'surfaces/event',
      event: { type: 'toggle-menu', menu: 'workspace' },
    })
    assert.equal(fixture.calls[8]?.payload?.repoId, 'idB')
    const switchedSignal = fixture.calls[8]?.signal
    fixture.runtime.store.dispatch({
      type: 'repository/changed',
      key,
      repoId: 'idA3',
    })
    assert.equal(switchedSignal?.aborted, true)
    switchedBranches.resolve({ branches: [branchMain], remoteBranches: [] })
    await flush()
    state = fixture.runtime.store.getState()
    assert.equal(state.repository.key, key)
    assert.equal(state.repository.repoId, 'idA3')
    assert.equal(state.surfaces.menu, null)
    assert.deepEqual(state.scmLists.lists.branches.items, [branchFeature])
  })
})
