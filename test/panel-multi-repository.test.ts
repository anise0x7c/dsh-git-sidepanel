import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { PanelState } from '../src/client/panel/panel-model.ts'
import {
  INITIAL_PANEL_STATE,
  selectMessageFor,
  selectSelectedRepositoryKeys,
  transitionPanel,
} from '../src/client/panel/panel-model.ts'
import { createPanelRuntime } from '../src/client/panel/panel-runtime.ts'
import {
  normalizeSelection,
  rangeSelection,
  replaceSelection,
  toggleSelection,
} from '../src/client/panel/repository-selection.ts'
import type {
  BranchesResult,
  CallOptions,
  ChangeEntry,
  Failure,
  GraphReferences,
  HistoryResult,
  RepositoriesResult,
  RepositoryEntry,
  RepositoryStatus,
  SessionCall,
  StatusResult,
} from '../src/client/types/domain.ts'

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

const repoC: RepositoryEntry = {
  repoId: 'idC',
  name: 'c',
  root: '/work/c',
  relativePath: 'c',
  containsSession: false,
  kind: 'repository',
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

const refs: GraphReferences = {
  current: { id: 'refs/heads/main', name: 'main', revision: 'abc123' },
  remote: null,
  base: null,
}

function statusOf(root: string, files: readonly ChangeEntry[] = []): StatusResult {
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
  return { repo, files: [...files] }
}

function repositoriesResult(
  repositories: readonly RepositoryEntry[] = [repoA, repoB, repoC],
): RepositoriesResult {
  return { sessionDirectory: '/work', repositories: [...repositories], truncated: false }
}

function historyResult(): HistoryResult {
  return { commits: [], hasMore: false, references: refs }
}

function branchesResult(): BranchesResult {
  return { branches: [], remoteBranches: [] }
}

function discoveryState(): PanelState {
  const started = transitionPanel(INITIAL_PANEL_STATE, { type: 'discovery/load-started' })
  return transitionPanel(started.state, {
    type: 'discovery/load-succeeded',
    requestId: started.state.discovery.requestId,
    value: repositoriesResult(),
  }).state
}

function loadActiveStatus(state: PanelState, status: StatusResult): PanelState {
  const key = state.repository.key
  if (key === null) return state
  const started = transitionPanel(state, {
    type: 'status/load-started',
    repoKey: key,
    epoch: state.repository.epoch,
    silent: false,
  })
  return transitionPanel(started.state, {
    type: 'status/loaded',
    repoKey: key,
    epoch: started.state.repository.epoch,
    requestId: started.state.status.requestId,
    status,
    done: true,
  }).state
}

function selectedState(filesB: readonly ChangeEntry[] = [stagedEntry]): PanelState {
  let state = loadActiveStatus(discoveryState(), statusOf('/work/a', [changedEntry]))
  const selected = transitionPanel(state, {
    type: 'discovery/selection-requested',
    repoKeys: ['/work/a', '/work/b'],
    activeKey: '/work/a',
  })
  state = selected.state
  const started = transitionPanel(state, {
    type: 'workspace/status-load-started',
    repoKey: '/work/b',
    silent: true,
  })
  state = started.state
  return transitionPanel(state, {
    type: 'workspace/status-loaded',
    repoKey: '/work/b',
    requestId: state.workspace.entries['/work/b']?.requestId ?? 0,
    status: statusOf('/work/b', filesB),
    done: true,
  }).state
}

function deferred<T>(): {
  readonly promise: Promise<T>
  readonly resolve: (value: T) => void
  readonly reject: (error: unknown) => void
} {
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

function makeFailure(code: string, message: string): Failure {
  return { code, message }
}

describe('repository selection rules', () => {
  const order = ['/a', '/b', '/c', '/d']

  it('replaces, toggles at least one repository and keeps the active target', () => {
    assert.deepEqual(replaceSelection('/b'), { repoKeys: ['/b'], activeKey: '/b' })
    assert.deepEqual(toggleSelection(order, ['/a'], '/a', '/c'), {
      repoKeys: ['/a', '/c'],
      activeKey: '/c',
    })
    assert.deepEqual(toggleSelection(order, ['/a', '/b', '/c'], '/a', '/c'), {
      repoKeys: ['/a', '/b'],
      activeKey: '/a',
    })
    assert.deepEqual(toggleSelection(order, ['/a', '/b', '/c'], '/b', '/b'), {
      repoKeys: ['/a', '/c'],
      activeKey: '/c',
    })
    assert.deepEqual(toggleSelection(order, ['/a'], '/a', '/a'), {
      repoKeys: ['/a'],
      activeKey: '/a',
    })
  })

  it('selects an inclusive range in display order and normalizes stored selections', () => {
    assert.deepEqual(rangeSelection(order, '/a', '/c'), {
      repoKeys: ['/a', '/b', '/c'],
      activeKey: '/c',
    })
    assert.deepEqual(rangeSelection(order, '/c', '/b'), {
      repoKeys: ['/b', '/c'],
      activeKey: '/b',
    })
    assert.deepEqual(rangeSelection(order, null, '/d'), {
      repoKeys: ['/d'],
      activeKey: '/d',
    })
    assert.deepEqual(normalizeSelection(order, ['/c', '/a'], '/b'), {
      repoKeys: ['/a', '/b', '/c'],
      activeKey: '/b',
    })
    assert.deepEqual(normalizeSelection(order, ['/c'], '/b'), {
      repoKeys: ['/b', '/c'],
      activeKey: '/b',
    })
    assert.deepEqual(normalizeSelection(order, [], null, '/d'), {
      repoKeys: ['/d'],
      activeKey: '/d',
    })
    assert.equal(normalizeSelection([], [], null, null), null)
  })
})

describe('multi-repository model', () => {
  it('selects several repositories and reads only the non-active selected one', () => {
    const state = loadActiveStatus(discoveryState(), statusOf('/work/a'))
    const result = transitionPanel(state, {
      type: 'discovery/selection-requested',
      repoKeys: ['/work/b', '/work/a', '/work/b'],
      activeKey: '/work/a',
    })
    assert.deepEqual(selectSelectedRepositoryKeys(result.state), ['/work/a', '/work/b'])
    assert.deepEqual(result.effects, [{ type: 'read-workspace-status', repoKey: '/work/b' }])
    assert.equal(result.state.workspace.entries['/work/b']?.loading, true)
    assert.equal(result.state.workspace.entries['/work/b']?.repoId, 'idB')
    assert.equal(result.state.workspace.entries['/work/a'], undefined)
  })

  it('switches the active repository inside the selection and seeds the leaving target', () => {
    const state = selectedState([stagedEntry])
    const result = transitionPanel(state, {
      type: 'discovery/selection-requested',
      repoKeys: ['/work/a', '/work/b'],
      activeKey: '/work/b',
    })
    assert.equal(result.state.repository.key, '/work/b')
    assert.equal(result.state.repository.repoId, 'idB')
    assert.deepEqual(selectSelectedRepositoryKeys(result.state), ['/work/a', '/work/b'])
    assert.equal(result.state.status.status, null)
    assert.equal(result.state.workspace.entries['/work/b'], undefined)
    assert.equal(result.state.workspace.entries['/work/a']?.status?.repo.root, '/work/a')
    assert.deepEqual(
      result.effects.filter((effect) => effect.type === 'cancel-workspace-status'),
      [{ type: 'cancel-workspace-status', repoKeys: ['/work/b'] }],
    )
  })

  it('keeps selected repositories when activating one of them and rejects updates while busy', () => {
    const state = selectedState()
    const activated = transitionPanel(state, {
      type: 'discovery/selection-requested',
      repoKeys: ['/work/a', '/work/b'],
      activeKey: '/work/b',
    }).state
    const kept = transitionPanel(activated, {
      type: 'discovery/selection-requested',
      repoKeys: ['/work/a', '/work/b'],
      activeKey: '/work/b',
    })
    assert.equal(kept.state, activated)
    const staged = transitionPanel(activated, {
      type: 'changes/stage-requested',
      entries: [changedEntry],
    }).state
    const blocked = transitionPanel(staged, {
      type: 'discovery/selection-requested',
      repoKeys: ['/work/b'],
      activeKey: '/work/b',
    })
    assert.equal(blocked.state, staged)
    assert.deepEqual(blocked.effects, [])
  })

  it('prunes deselected entries with a cancel effect and aborts their suggestion', () => {
    let state = selectedState([stagedEntry])
    const suggesting = transitionPanel(state, {
      type: 'changes/suggestion-requested',
      repoKey: '/work/b',
    })
    assert.equal(suggesting.state.suggestion.active?.repoKey, '/work/b')
    state = suggesting.state
    const removed = transitionPanel(state, {
      type: 'discovery/selection-requested',
      repoKeys: ['/work/a'],
      activeKey: '/work/a',
    })
    assert.deepEqual(selectSelectedRepositoryKeys(removed.state), ['/work/a'])
    assert.equal(removed.state.workspace.entries['/work/b'], undefined)
    assert.equal(removed.state.suggestion.active, null)
    assert.equal(
      removed.effects.some((effect) => effect.type === 'cancel-workspace-status'),
      true,
    )
    assert.equal(
      removed.effects.some(
        (effect) =>
          effect.type === 'abort-suggestion' &&
          effect.requestId === suggesting.state.suggestion.lastRequestId,
      ),
      true,
    )
  })

  it('keeps other selected repositories when the active repository disappears', () => {
    const selected = transitionPanel(loadActiveStatus(discoveryState(), statusOf('/work/a')), {
      type: 'discovery/selection-requested',
      repoKeys: ['/work/a', '/work/b', '/work/c'],
      activeKey: '/work/a',
    }).state
    const started = transitionPanel(selected, { type: 'discovery/load-started' })
    const reloaded = transitionPanel(started.state, {
      type: 'discovery/load-succeeded',
      requestId: started.state.discovery.requestId,
      value: repositoriesResult([repoB, repoC]),
    })
    assert.equal(reloaded.state.repository.key, '/work/b')
    assert.deepEqual(selectSelectedRepositoryKeys(reloaded.state), ['/work/b', '/work/c'])
    assert.equal(reloaded.state.workspace.entries['/work/c']?.loading, true)
    assert.equal(reloaded.state.workspace.entries['/work/b'], undefined)
    assert.equal(reloaded.state.workspace.entries['/work/a'], undefined)
  })

  it('keeps independent drafts and targets the chosen repository for writes', () => {
    let state = selectedState()
    const draftA = transitionPanel(state, {
      type: 'changes/message-set',
      text: 'draft A',
    }).state
    const draftB = transitionPanel(draftA, {
      type: 'changes/message-set',
      text: 'draft B',
      repoKey: '/work/b',
    }).state
    assert.equal(selectMessageFor(draftB, '/work/a'), 'draft A')
    assert.equal(selectMessageFor(draftB, '/work/b'), 'draft B')
    state = transitionPanel(draftB, {
      type: 'changes/stage-requested',
      entries: [changedEntry],
      repoKey: '/work/b',
    }).state
    assert.equal(state.changes.busy?.name, 'stage')
    const plan = state.write.active
    assert.equal(plan?.repoKey, '/work/b')
    assert.equal(plan?.repoId, 'idB')
    assert.equal(plan?.epoch, state.repository.epoch)
    assert.equal(state.repository.key, '/work/a')
  })

  it('clears only the committed repository draft and skips history for a non-active target', () => {
    let state = transitionPanel(selectedState([stagedEntry]), {
      type: 'changes/message-set',
      text: 'draft A',
    }).state
    state = transitionPanel(state, {
      type: 'changes/message-set',
      text: 'draft B',
      repoKey: '/work/b',
    }).state
    const requested = transitionPanel(state, {
      type: 'changes/commit-requested',
      mode: 'commit',
      repoKey: '/work/b',
    })
    state = requested.state
    const operationId = state.changes.busy?.id ?? 0
    const succeeded = transitionPanel(state, {
      type: 'changes/write-succeeded',
      operationId,
      epoch: state.repository.epoch,
      result: { commit: 'abc123' },
    })
    assert.equal(selectMessageFor(succeeded.state, '/work/b'), '')
    assert.equal(selectMessageFor(succeeded.state, '/work/a'), 'draft A')
    assert.equal(
      succeeded.effects.some((effect) => effect.type === 'refresh-history-after-write'),
      false,
    )
    assert.deepEqual(
      succeeded.effects.find((effect) => effect.type === 'refresh-status-after-write'),
      {
        type: 'refresh-status-after-write',
        scope: {
          repoKey: '/work/b',
          repoId: 'idB',
          epoch: state.repository.epoch,
          operationId,
        },
      },
    )
  })

  it('opens commitAll confirmation for a non-active repository and routes acceptance', () => {
    const state = loadActiveStatus(
      transitionPanel(selectedState([changedEntry]), {
        type: 'changes/message-set',
        text: 'commit B all',
        repoKey: '/work/b',
      }).state,
      statusOf('/work/a'),
    )
    const requested = transitionPanel(state, {
      type: 'changes/commit-requested',
      mode: 'commit',
      repoKey: '/work/b',
    })
    assert.equal(requested.state.changes.busy, null)
    const prompt = requested.state.surfaces.prompt
    assert.equal(prompt?.kind, 'confirm')
    if (prompt?.kind === 'confirm') {
      assert.equal(prompt.value.kind, 'commitAll')
      assert.equal(prompt.value.repoKey, '/work/b')
    }
    const accepted = transitionPanel(requested.state, { type: 'changes/confirm-accepted' })
    assert.equal(accepted.state.write.active?.repoKey, '/work/b')
    assert.equal(accepted.state.write.active?.repoId, 'idB')
    assert.equal(
      accepted.state.write.active?.command.kind === 'commit' &&
        accepted.state.write.active.command.stageAll,
      true,
    )
  })

  it('routes workspace status lifecycle events by repository and request id', () => {
    const state = selectedState()
    const entry = state.workspace.entries['/work/b']
    assert.equal(entry?.status?.repo.root, '/work/b')
    const stale = transitionPanel(state, {
      type: 'workspace/status-loaded',
      repoKey: '/work/b',
      requestId: (entry?.requestId ?? 0) + 1,
      status: statusOf('/work/c'),
      done: true,
    })
    assert.equal(stale.state, state)
    const started = transitionPanel(state, {
      type: 'workspace/status-load-started',
      repoKey: '/work/b',
      silent: true,
    })
    const requestId = started.state.workspace.entries['/work/b']?.requestId ?? 0
    assert.equal(requestId, (entry?.requestId ?? 0) + 1)
    const queued = transitionPanel(started.state, {
      type: 'workspace/status-queued',
      repoKey: '/work/b',
      requestId,
    })
    assert.equal(queued.state.workspace.entries['/work/b']?.queued, true)
    const failed = transitionPanel(queued.state, {
      type: 'workspace/status-load-failed',
      repoKey: '/work/b',
      requestId,
      failure: makeFailure('failed', 'boom'),
      done: false,
    })
    assert.equal(failed.state.workspace.entries['/work/b']?.failure?.code, 'failed')
    assert.equal(failed.state.workspace.entries['/work/b']?.inFlight, true)
    const done = transitionPanel(failed.state, {
      type: 'workspace/status-finished',
      repoKey: '/work/b',
      requestId,
    })
    assert.equal(done.state.workspace.entries['/work/b']?.loading, false)
    assert.equal(done.state.workspace.entries['/work/b']?.inFlight, false)
    assert.equal(done.state.workspace.entries['/work/b']?.queued, false)
  })

  it('tracks which selected repository owns the commit menu', () => {
    let state = transitionPanel(selectedState(), {
      type: 'changes/message-set',
      text: 'draft A',
    }).state
    state = transitionPanel(state, {
      type: 'changes/message-set',
      text: 'draft B',
      repoKey: '/work/b',
    }).state
    state = transitionPanel(state, {
      type: 'changes/message-set',
      text: '   ',
      repoKey: '/work/c',
    }).state
    const openA = transitionPanel(state, {
      type: 'workspace/commit-menu-toggled',
      repoKey: '/work/a',
    })
    assert.equal(openA.state.surfaces.menu, 'commit')
    assert.equal(openA.state.workspace.commitMenuKey, '/work/a')
    const openB = transitionPanel(openA.state, {
      type: 'workspace/commit-menu-toggled',
      repoKey: '/work/b',
    })
    assert.equal(openB.state.surfaces.menu, 'commit')
    assert.equal(openB.state.workspace.commitMenuKey, '/work/b')
    const closed = transitionPanel(openB.state, {
      type: 'workspace/commit-menu-toggled',
      repoKey: '/work/b',
    })
    assert.equal(closed.state.surfaces.menu, null)
    assert.equal(closed.state.workspace.commitMenuKey, null)
  })
})

describe('multi-repository runtime', () => {
  interface RuntimeFixture {
    readonly runtime: ReturnType<typeof createPanelRuntime>
    readonly calls: Array<{
      readonly op: string
      readonly payload: Record<string, unknown> | undefined
      readonly options: CallOptions | undefined
    }>
    setHandler(
      handler: (
        op: string,
        payload: Record<string, unknown> | undefined,
        options: CallOptions | undefined,
      ) => Promise<unknown>,
    ): void
  }

  function createFixture(initialState: PanelState): RuntimeFixture {
    const calls: RuntimeFixture['calls'] = []
    let handler = (
      op: string,
      payload: Record<string, unknown> | undefined,
      _options: CallOptions | undefined,
    ): Promise<unknown> => {
      if (op === 'branches') return Promise.resolve(branchesResult())
      if (op === 'history') return Promise.resolve(historyResult())
      if (op === 'status') {
        return Promise.resolve(statusOf(String(payload?.repoId) === 'idB' ? '/work/b' : '/work/a'))
      }
      return Promise.resolve({ ok: true })
    }
    const sessionCall = (async (
      op: Parameters<SessionCall>[0],
      payload?: Record<string, unknown>,
      options?: CallOptions,
    ): Promise<unknown> => {
      calls.push({ op, payload, options })
      return handler(op, payload, options)
    }) as SessionCall
    const runtime = createPanelRuntime({ initialState })
    runtime.reads.configure({
      sessionCall,
      notify: () => {},
      translate: (key) => key,
    })
    return {
      runtime,
      calls,
      setHandler(next) {
        handler = next
      },
    }
  }

  it('reads non-active workspace status and stages through the target repository', async () => {
    const fixture = createFixture(loadActiveStatus(discoveryState(), statusOf('/work/a')))
    fixture.setHandler((op, payload) => {
      if (op === 'status') {
        return Promise.resolve(
          String(payload?.repoId) === 'idB'
            ? statusOf('/work/b', [changedEntry])
            : statusOf('/work/a', [changedEntry]),
        )
      }
      if (op === 'stage') return Promise.resolve({ ok: true })
      if (op === 'branches') return Promise.resolve(branchesResult())
      if (op === 'history') return Promise.resolve(historyResult())
      return Promise.resolve({ ok: true })
    })
    fixture.runtime.store.dispatch({
      type: 'discovery/selection-requested',
      repoKeys: ['/work/a', '/work/b'],
      activeKey: '/work/a',
    })
    await flush()
    await flush()
    const statusCall = fixture.calls.find((call) => call.op === 'status')
    assert.equal(statusCall?.payload?.repoId, 'idB')
    assert.equal(
      fixture.runtime.store.getState().workspace.entries['/work/b']?.status?.repo.root,
      '/work/b',
    )
    const staged = await fixture.runtime.writes.request({
      type: 'changes/stage-requested',
      entries: [changedEntry],
      repoKey: '/work/b',
    })
    assert.deepEqual(staged, { ok: true })
    const stageCall = fixture.calls.find((call) => call.op === 'stage')
    assert.equal(stageCall?.payload?.repoId, 'idB')
    assert.deepEqual(stageCall?.payload?.entries, [{ path: 'src/changed.ts' }])
    assert.equal(
      fixture.calls.some((call) => call.op === 'history'),
      false,
    )
    const statusCalls = fixture.calls.filter((call) => call.op === 'status')
    assert.equal(statusCalls.length, 2)
    assert.equal(statusCalls[1]?.payload?.repoId, 'idB')
    assert.equal(fixture.runtime.store.getState().repository.key, '/work/a')
    assert.equal(fixture.runtime.store.getState().changes.busy, null)
    fixture.runtime.dispose()
  })

  it('commits a non-active repository, clears its draft and aborts its suggestion', async () => {
    let state = transitionPanel(selectedState([stagedEntry]), {
      type: 'changes/message-set',
      text: 'draft A',
    }).state
    state = transitionPanel(state, {
      type: 'changes/message-set',
      text: 'draft B',
      repoKey: '/work/b',
    }).state
    const fixture = createFixture(state)
    const generated = deferred<{ readonly message: string }>()
    let generateSignal: AbortSignal | undefined
    fixture.setHandler((op, payload, options) => {
      if (op === 'generate-commit-message') {
        generateSignal = options?.signal
        return generated.promise
      }
      if (op === 'commit') return Promise.resolve({ commit: 'abc123' })
      if (op === 'status') {
        return Promise.resolve(
          String(payload?.repoId) === 'idB' ? statusOf('/work/b', []) : statusOf('/work/a'),
        )
      }
      if (op === 'branches') return Promise.resolve(branchesResult())
      if (op === 'history') return Promise.resolve(historyResult())
      return Promise.resolve({ ok: true })
    })
    const suggestion = await fixture.runtime.writes.request({
      type: 'changes/suggestion-requested',
      repoKey: '/work/b',
    })
    assert.equal(suggestion, undefined)
    await flush()
    assert.equal(fixture.runtime.store.getState().suggestion.active?.repoKey, '/work/b')
    const committed = await fixture.runtime.writes.request({
      type: 'changes/commit-requested',
      mode: 'commit',
      repoKey: '/work/b',
    })
    assert.deepEqual(committed, { commit: 'abc123' })
    const commitCall = fixture.calls.find((call) => call.op === 'commit')
    assert.equal(commitCall?.payload?.repoId, 'idB')
    assert.equal(commitCall?.payload?.message, 'draft B')
    assert.equal(selectMessageFor(fixture.runtime.store.getState(), '/work/b'), '')
    assert.equal(selectMessageFor(fixture.runtime.store.getState(), '/work/a'), 'draft A')
    assert.equal(fixture.runtime.store.getState().suggestion.active, null)
    assert.equal(generateSignal?.aborted, true)
    assert.equal(
      fixture.calls.some((call) => call.op === 'history'),
      false,
    )
    assert.equal(fixture.runtime.store.getState().changes.busy, null)
    generated.resolve({ message: 'late' })
    await flush()
    fixture.runtime.dispose()
  })

  it('rediscovers a renewed non-active repository identity and retries it once', async () => {
    const fixture = createFixture(selectedState([stagedEntry]))
    const renewed: RepositoryEntry = { ...repoB, repoId: 'idB2' }
    let statusBCalls = 0
    fixture.setHandler((op, payload) => {
      if (op === 'status') {
        if (payload?.repoId === 'idB') {
          statusBCalls += 1
          if (statusBCalls === 1) {
            return Promise.reject(makeFailure('repository-not-found', 'old identity'))
          }
        }
        return Promise.resolve(
          payload?.repoId === 'idB2' ? statusOf('/work/b', [stagedEntry]) : statusOf('/work/a'),
        )
      }
      if (op === 'repositories') {
        return Promise.resolve(repositoriesResult([repoA, renewed, repoC]))
      }
      if (op === 'branches') return Promise.resolve(branchesResult())
      if (op === 'history') return Promise.resolve(historyResult())
      return Promise.resolve({ ok: true })
    })
    await fixture.runtime.reads.workspace.load('/work/b', { silent: true })
    const state = fixture.runtime.store.getState()
    assert.equal(state.repository.key, '/work/a')
    assert.equal(state.repository.repoId, 'idA')
    assert.deepEqual(selectSelectedRepositoryKeys(state), ['/work/a', '/work/b'])
    assert.equal(state.workspace.entries['/work/b']?.repoId, 'idB2')
    assert.equal(state.workspace.entries['/work/b']?.status?.repo.root, '/work/b')
    assert.equal(state.workspace.entries['/work/b']?.failure, null)
    assert.deepEqual(
      fixture.calls
        .filter((call) => call.op === 'status' || call.op === 'repositories')
        .map((call) => `${call.op}:${String(call.payload?.repoId ?? '')}`),
      ['status:idB', 'repositories:', 'status:idB2'],
    )
    fixture.runtime.dispose()
  })

  it('aborts a workspace status read when that repository becomes active', async () => {
    const selected = transitionPanel(loadActiveStatus(discoveryState(), statusOf('/work/a')), {
      type: 'discovery/selection-requested',
      repoKeys: ['/work/a', '/work/b'],
      activeKey: '/work/a',
    }).state
    const fixture = createFixture(selected)
    const pendingB = deferred<StatusResult>()
    let signalB: AbortSignal | undefined
    fixture.setHandler((op, payload, options) => {
      if (op === 'status') {
        if (payload?.repoId === 'idB') {
          signalB = options?.signal
          return pendingB.promise
        }
        return Promise.resolve(statusOf('/work/a'))
      }
      if (op === 'branches') return Promise.resolve(branchesResult())
      if (op === 'history') return Promise.resolve(historyResult())
      return Promise.resolve({ ok: true })
    })
    const loading = fixture.runtime.reads.workspace.load('/work/b')
    await flush()
    assert.equal(signalB?.aborted, false)
    fixture.runtime.store.dispatch({
      type: 'discovery/selection-requested',
      repoKeys: ['/work/a', '/work/b'],
      activeKey: '/work/b',
    })
    assert.equal(signalB?.aborted, true)
    pendingB.resolve(statusOf('/work/b', [stagedEntry]))
    await loading
    await flush()
    const state = fixture.runtime.store.getState()
    assert.equal(state.repository.key, '/work/b')
    assert.equal(state.workspace.entries['/work/b'], undefined)
    assert.equal(state.status.status, null)
    fixture.runtime.dispose()
  })

  it('releases the busy lock if a discovery refresh prunes the target mid-write', async () => {
    const fixture = createFixture(selectedState([stagedEntry]))
    const staged = deferred<{ readonly ok: boolean }>()
    fixture.setHandler((op) => {
      if (op === 'stage') return staged.promise
      if (op === 'repositories') {
        return Promise.resolve(repositoriesResult([repoA, repoC]))
      }
      if (op === 'branches') return Promise.resolve(branchesResult())
      if (op === 'history') return Promise.resolve(historyResult())
      return Promise.resolve({ ok: true })
    })
    const writing = fixture.runtime.writes.request({
      type: 'changes/stage-requested',
      entries: [changedEntry],
      repoKey: '/work/b',
    })
    await flush()
    assert.equal(fixture.runtime.store.getState().changes.busy?.name, 'stage')
    await fixture.runtime.reads.discovery.reload()
    assert.equal(fixture.runtime.store.getState().workspace.entries['/work/b'], undefined)
    assert.deepEqual(selectSelectedRepositoryKeys(fixture.runtime.store.getState()), ['/work/a'])
    staged.resolve({ ok: true })
    const result = await writing
    assert.deepEqual(result, { ok: true })
    const state = fixture.runtime.store.getState()
    assert.equal(state.changes.busy, null)
    assert.equal(state.write.active, null)
    fixture.runtime.dispose()
  })

  it('aborts the running suggestion when its repository leaves the selection', async () => {
    const fixture = createFixture(selectedState([stagedEntry]))
    const generated = deferred<{ readonly message: string }>()
    let signal: AbortSignal | undefined
    fixture.setHandler((op, _payload, options) => {
      if (op === 'generate-commit-message') {
        signal = options?.signal
        return generated.promise
      }
      if (op === 'branches') return Promise.resolve(branchesResult())
      if (op === 'history') return Promise.resolve(historyResult())
      return Promise.resolve({ ok: true })
    })
    await fixture.runtime.writes.request({
      type: 'changes/suggestion-requested',
      repoKey: '/work/b',
    })
    await flush()
    assert.equal(signal?.aborted, false)
    fixture.runtime.store.dispatch({
      type: 'discovery/selection-requested',
      repoKeys: ['/work/a'],
      activeKey: '/work/a',
    })
    assert.equal(signal?.aborted, true)
    assert.equal(fixture.runtime.store.getState().suggestion.active, null)
    generated.resolve({ message: 'late' })
    await flush()
    fixture.runtime.dispose()
  })
})
