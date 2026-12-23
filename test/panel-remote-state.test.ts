import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { makeFailure } from '../src/client/data/caller.ts'
import type { PanelEvent, PanelState } from '../src/client/panel/panel-model.ts'
import {
  INITIAL_PANEL_STATE,
  selectRemote,
  transitionPanel,
} from '../src/client/panel/panel-model.ts'
import { createPanelRuntime } from '../src/client/panel/panel-runtime.ts'
import type { ToastAction } from '../src/client/toast/notify.ts'
import type {
  CallOptions,
  HistoryResult,
  RemoteInfo,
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

const remoteOrigin: RemoteInfo = {
  name: 'origin',
  fetchUrl: 'https://example.com/repo.git',
  pushUrl: 'https://example.com/repo.git',
}
const remoteUpstream: RemoteInfo = {
  name: 'upstream',
  fetchUrl: 'https://example.com/upstream.git',
  pushUrl: 'https://example.com/upstream.git',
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
    ...overrides,
  }
}

function statusOf(overrides: Partial<RepositoryStatus> = {}): StatusResult {
  return { repo: repoStatus(overrides), files: [] }
}

function stateWithStatus(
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
    status: statusOf(overrides),
    done: true,
  }).state
  return state
}

function transition(state: PanelState, event: PanelEvent) {
  return transitionPanel(state, event)
}

function readStarted(state: PanelState) {
  const result = transition(state, {
    type: 'remote/load-started',
    repoKey: state.repository.key ?? '/work/a',
    epoch: state.repository.epoch,
  })
  return { state: result.state, requestId: result.state.remote.requestId }
}

function withRemotes(state: PanelState, remotes: readonly RemoteInfo[]): PanelState {
  const started = readStarted(state)
  return transition(started.state, {
    type: 'remote/loaded',
    repoKey: state.repository.key ?? '/work/a',
    epoch: state.repository.epoch,
    requestId: started.requestId,
    remotes,
  }).state
}

function openAddPrompt(state: PanelState): PanelState {
  return transition(state, { type: 'remote/add-requested' }).state
}

function submitAdd(state: PanelState, name: string, url: string): PanelState {
  let next = openAddPrompt(state)
  next = transition(next, { type: 'remote/field-set', field: 'name', value: name }).state
  next = transition(next, { type: 'remote/field-set', field: 'url', value: url }).state
  return transition(next, { type: 'remote/submit-requested' }).state
}

describe('remote read state model', () => {
  it('caches the list per repository generation and discards stale answers', () => {
    const base = stateWithStatus()
    assert.deepEqual(selectRemote(base).remotes, null)
    assert.equal(selectRemote(base).loading, false)

    const requested = transition(base, { type: 'remote/read-requested' })
    assert.deepEqual(requested.effects, [
      {
        type: 'read-remotes',
        scope: {
          repoKey: '/work/a',
          repoId: 'idA',
          epoch: base.repository.epoch,
          operationId: null,
        },
        mode: 'fresh',
      },
    ])

    const started = readStarted(base)
    assert.equal(started.state.remote.loading, true)
    assert.equal(started.state.remote.generation, base.repository.epoch)
    const requestId = started.requestId

    const wrongRequest = transition(started.state, {
      type: 'remote/loaded',
      repoKey: '/work/a',
      epoch: base.repository.epoch,
      requestId: requestId - 1,
      remotes: [remoteOrigin],
    })
    assert.equal(wrongRequest.state, started.state)
    const wrongEpoch = transition(started.state, {
      type: 'remote/loaded',
      repoKey: '/work/a',
      epoch: base.repository.epoch + 1,
      requestId,
      remotes: [remoteOrigin],
    })
    assert.equal(wrongEpoch.state, started.state)
    const wrongKey = transition(started.state, {
      type: 'remote/loaded',
      repoKey: '/work/b',
      epoch: base.repository.epoch,
      requestId,
      remotes: [remoteOrigin],
    })
    assert.equal(wrongKey.state, started.state)

    const loaded = transition(started.state, {
      type: 'remote/loaded',
      repoKey: '/work/a',
      epoch: base.repository.epoch,
      requestId,
      remotes: [remoteOrigin, remoteUpstream],
    }).state
    assert.equal(loaded.remote.loading, false)
    assert.equal(loaded.remote.failure, null)
    assert.equal(loaded.remote.generation, base.repository.epoch)
    assert.deepEqual(loaded.remote.remotes, [remoteOrigin, remoteUpstream])

    // A newer read clears the old list failure on start but keeps the list.
    const failed = transition(started.state, {
      type: 'remote/load-failed',
      repoKey: '/work/a',
      epoch: base.repository.epoch,
      requestId,
      failure: makeFailure('remotes', 'offline'),
    }).state
    assert.equal(failed.remote.failure?.code, 'remotes')
    const retried = readStarted(failed)
    assert.equal(retried.state.remote.failure, null)
    assert.equal(retried.state.remote.loading, true)
    assert.equal(retried.requestId, requestId + 1)

    const switched = transition(loaded, {
      type: 'repository/changed',
      key: '/work/b',
      repoId: 'idB',
    }).state
    assert.equal(switched.repository.epoch, base.repository.epoch + 1)
    assert.equal(switched.remote.remotes, null)
    assert.equal(switched.remote.failure, null)
    assert.equal(switched.remote.loading, false)
    assert.equal(switched.remote.generation, switched.repository.epoch)
    assert.equal(switched.remote.pending, null)

    const sameKey = transition(loaded, {
      type: 'repository/changed',
      key: '/work/a',
      repoId: 'idA2',
    }).state
    assert.equal(sameKey.remote, loaded.remote)
  })

  it('loads the list when the remote menu opens only without a cached answer or failure', () => {
    const base = stateWithStatus()
    const opened = transition(base, {
      type: 'surfaces/event',
      event: { type: 'toggle-menu', menu: 'remote' },
    })
    assert.equal(opened.state.surfaces.menu, 'remote')
    assert.deepEqual(opened.effects, [
      {
        type: 'read-remotes',
        scope: {
          repoKey: '/work/a',
          repoId: 'idA',
          epoch: base.repository.epoch,
          operationId: null,
        },
        mode: 'ensure',
      },
    ])
    const closed = transition(opened.state, {
      type: 'surfaces/event',
      event: { type: 'toggle-menu', menu: 'remote' },
    })
    assert.deepEqual(closed.effects, [])

    const cached = withRemotes(base, [remoteOrigin])
    const reopened = transition(cached, {
      type: 'surfaces/event',
      event: { type: 'toggle-menu', menu: 'remote' },
    })
    assert.deepEqual(reopened.effects, [])

    const failed = transition(readStarted(cached).state, {
      type: 'remote/load-failed',
      repoKey: '/work/a',
      epoch: cached.repository.epoch,
      requestId: readStarted(cached).requestId,
      failure: makeFailure('remotes', 'offline'),
    }).state
    const failedOpen = transition(failed, {
      type: 'surfaces/event',
      event: { type: 'toggle-menu', menu: 'remote' },
    })
    assert.deepEqual(failedOpen.effects, [])
    // A fresh read attempt clears the failure on start.
    const retry = readStarted(failed)
    assert.equal(retry.state.remote.loading, true)
    assert.equal(retry.state.remote.failure, null)
  })

  it('keeps the previous list when a later read fails and updates it on success', () => {
    const cached = withRemotes(stateWithStatus(), [remoteOrigin])
    const started = readStarted(cached)
    const failed = transition(started.state, {
      type: 'remote/load-failed',
      repoKey: '/work/a',
      epoch: cached.repository.epoch,
      requestId: started.requestId,
      failure: makeFailure('remotes', 'offline'),
    }).state
    assert.deepEqual(failed.remote.remotes, [remoteOrigin])
    assert.equal(failed.remote.failure?.code, 'remotes')
    assert.equal(failed.remote.loading, false)

    const retried = readStarted(failed)
    const loaded = transition(retried.state, {
      type: 'remote/loaded',
      repoKey: '/work/a',
      epoch: cached.repository.epoch,
      requestId: retried.requestId,
      remotes: [remoteUpstream],
    }).state
    assert.deepEqual(loaded.remote.remotes, [remoteUpstream])
    assert.equal(loaded.remote.failure, null)
  })
})

describe('remote form model', () => {
  it('opens Add Remote through the surfaces prompt and clears the menu and failure', () => {
    const base = transition(stateWithStatus(), {
      type: 'changes/failure-set',
      failure: { code: 'old' },
    }).state
    const withMenu = transition(base, {
      type: 'surfaces/event',
      event: { type: 'toggle-menu', menu: 'remote' },
    }).state
    const opened = transition(withMenu, { type: 'remote/add-requested' })
    assert.equal(opened.state.changes.actionFailure, null)
    assert.equal(opened.state.surfaces.menu, null)
    assert.equal(opened.state.surfaces.prompt?.kind, 'remote')
    if (opened.state.surfaces.prompt?.kind !== 'remote') throw new Error('expected remote prompt')
    assert.equal(opened.state.surfaces.prompt.value.kind, 'add')
    assert.equal(opened.state.surfaces.prompt.value.name, '')
    assert.equal(opened.state.surfaces.prompt.value.url, '')
    const id = opened.state.surfaces.prompt.id
    assert.equal(typeof id, 'symbol')

    const edited = transition(opened.state, {
      type: 'remote/field-set',
      field: 'name',
      value: 'origin',
    }).state
    assert.equal(edited.surfaces.prompt?.kind, 'remote')
    if (edited.surfaces.prompt?.kind !== 'remote') throw new Error('expected remote prompt')
    assert.equal(edited.surfaces.prompt.id, id)
    assert.equal(edited.surfaces.prompt.value.name, 'origin')
  })

  it('rejects empty Add Remote fields without writing and trims accepted values', () => {
    const base = stateWithStatus()
    const emptyName = submitAdd(base, '   ', 'https://example.com/repo.git')
    assert.equal(emptyName.changes.busy, null)
    assert.equal(emptyName.surfaces.prompt?.kind, 'remote')
    if (emptyName.surfaces.prompt?.kind !== 'remote') throw new Error('expected remote prompt')
    assert.equal(emptyName.surfaces.prompt.value.kind, 'add')

    const emptyUrl = submitAdd(base, 'origin', '   ')
    assert.equal(emptyUrl.changes.busy, null)
    assert.equal(emptyUrl.surfaces.prompt?.kind, 'remote')

    let opened = openAddPrompt(base)
    opened = transition(opened, {
      type: 'remote/field-set',
      field: 'name',
      value: ' origin ',
    }).state
    opened = transition(opened, {
      type: 'remote/field-set',
      field: 'url',
      value: ' https://example.com/repo.git ',
    }).state
    const submitted = transition(opened, { type: 'remote/submit-requested' })
    const valid = submitted.state
    assert.equal(valid.changes.busy?.name, 'add-remote')
    assert.equal(valid.changes.actionFailure, null)
    assert.deepEqual(valid.write.active?.command, {
      kind: 'add-remote',
      name: 'origin',
      url: 'https://example.com/repo.git',
    })
    assert.deepEqual(valid.write.active?.notice, {
      key: 'remote.addDone',
      params: { name: 'origin' },
    })
    assert.equal(valid.write.active?.graph, true)
    assert.equal(valid.write.active?.refreshOnFailure, true)
    assert.equal(
      valid.write.active?.remotePromptId,
      valid.surfaces.prompt?.kind === 'remote' ? valid.surfaces.prompt.id : null,
    )
    assert.deepEqual(submitted.effects, [
      {
        type: 'write-command',
        scope: {
          repoKey: '/work/a',
          repoId: 'idA',
          epoch: valid.repository.epoch,
          operationId: valid.changes.busy?.id ?? 0,
        },
        command: { kind: 'add-remote', name: 'origin', url: 'https://example.com/repo.git' },
      },
    ])

    // The busy lock rejects a duplicate submit in the same transition.
    const duplicate = transition(valid, { type: 'remote/submit-requested' })
    assert.equal(duplicate.state, valid)
    assert.deepEqual(duplicate.effects, [])
  })

  it('keeps a failed form open, refreshes the list after Remove, and closes only the target prompt', () => {
    let state = withRemotes(stateWithStatus(), [remoteOrigin, remoteUpstream])
    state = transition(state, { type: 'remote/remove-requested' }).state
    assert.notEqual(state.surfaces.remoteIntent, null)
    assert.equal(state.remote.pending?.kind, 'remove')
    const started = readStarted(state)
    state = transition(started.state, {
      type: 'remote/loaded',
      repoKey: '/work/a',
      epoch: state.repository.epoch,
      requestId: started.requestId,
      remotes: [remoteOrigin, remoteUpstream],
    }).state
    assert.equal(state.surfaces.prompt?.kind, 'remote')
    if (state.surfaces.prompt?.kind !== 'remote') throw new Error('expected remote prompt')
    assert.equal(state.surfaces.prompt.value.kind, 'remove')
    assert.equal(state.surfaces.prompt.value.name, 'origin')
    assert.equal(state.surfaces.remoteIntent, null)
    assert.equal(state.remote.pending, null)

    const submitted = transition(state, { type: 'remote/submit-requested' })
    assert.equal(submitted.state.changes.busy?.name, 'remove-remote')
    assert.deepEqual(submitted.state.write.active?.command, {
      kind: 'remove-remote',
      name: 'origin',
    })
    assert.deepEqual(submitted.state.write.active?.notice, {
      key: 'remote.removeDone',
      params: { name: 'origin' },
    })
    const scope = {
      repoKey: submitted.state.repository.key,
      repoId: submitted.state.repository.repoId,
      epoch: submitted.state.repository.epoch,
      operationId: submitted.state.changes.busy?.id ?? 0,
    }
    const failed = transition(submitted.state, {
      type: 'changes/write-failed',
      operationId: scope.operationId,
      epoch: scope.epoch,
      failure: makeFailure('git-command-failed', 'refused'),
    })
    assert.equal(failed.state.surfaces.prompt, submitted.state.surfaces.prompt)
    assert.equal(failed.state.changes.actionFailure?.code, 'git-command-failed')
    assert.deepEqual(failed.effects, [
      { type: 'refresh-remotes-after-write', scope },
      { type: 'refresh-status-after-write', scope },
      { type: 'finish-write', scope },
    ])

    const succeeded = transition(submitted.state, {
      type: 'changes/write-succeeded',
      operationId: scope.operationId,
      epoch: scope.epoch,
      result: { ok: true },
    })
    assert.equal(succeeded.state.surfaces.prompt, null)
    assert.deepEqual(succeeded.effects, [
      { type: 'notify', notice: 'remote.removeDone', params: { name: 'origin' }, success: true },
      { type: 'refresh-remotes-after-write', scope },
      { type: 'refresh-status-after-write', scope },
      { type: 'refresh-history-after-write', scope },
      { type: 'finish-write', scope },
    ])

    // A newer remote prompt that replaced the target form stays open.
    const replacement = {
      kind: 'remote' as const,
      value: { kind: 'add' as const, name: '', url: '' },
      id: Symbol('newer prompt'),
    }
    const reopened: PanelState = {
      ...submitted.state,
      surfaces: { ...submitted.state.surfaces, prompt: replacement },
    }
    const replayed = transition(reopened, {
      type: 'changes/write-succeeded',
      operationId: scope.operationId,
      epoch: scope.epoch,
      result: { ok: true },
    }).state
    assert.deepEqual(replayed.surfaces.prompt, replacement)
  })

  it('closes an idle remote form without Git and ignores changes while a write runs', () => {
    const opened = openAddPrompt(stateWithStatus())
    const closed = transition(opened, { type: 'remote/close-requested' }).state
    assert.equal(closed.surfaces.prompt, null)
    assert.equal(closed.changes.busy, null)
    assert.deepEqual(transition(opened, { type: 'remote/close-requested' }).effects, [])

    const submitted = submitAdd(stateWithStatus(), 'origin', 'https://example.com/repo.git')
    const ignoredClose = transition(submitted, { type: 'remote/close-requested' })
    assert.equal(ignoredClose.state, submitted)
    const ignoredEdit = transition(submitted, {
      type: 'remote/field-set',
      field: 'name',
      value: 'other',
    })
    assert.equal(ignoredEdit.state, submitted)
    assert.equal(submitted.surfaces.prompt?.kind, 'remote')
    if (submitted.surfaces.prompt?.kind !== 'remote') throw new Error('expected remote prompt')
    assert.equal(submitted.surfaces.prompt.value.name, 'origin')
  })
})

describe('publish read-then-act model', () => {
  it('acts immediately on a cached list: error with none, write with one, prompt with several', () => {
    const base = stateWithStatus()
    const none = withRemotes(base, [])
    const noneResult = transition(none, { type: 'remote/publish-requested' })
    assert.equal(noneResult.state.changes.busy, null)
    assert.equal(noneResult.state.changes.actionFailure?.code, 'no-remotes')
    assert.equal(noneResult.state.surfaces.prompt, null)
    assert.equal(noneResult.state.surfaces.remoteIntent, null)
    assert.deepEqual(noneResult.effects, [])

    const one = withRemotes(base, [remoteOrigin])
    const oneResult = transition(one, { type: 'remote/publish-requested' })
    assert.equal(oneResult.state.changes.busy?.name, 'publish')
    assert.deepEqual(oneResult.state.write.active?.command, {
      kind: 'publish',
      remote: 'origin',
    })
    assert.deepEqual(oneResult.state.write.active?.notice, { key: 'remote.publishDone' })
    assert.equal(oneResult.state.write.active?.graph, true)
    assert.equal(oneResult.state.write.active?.refreshOnFailure, true)
    assert.equal(oneResult.state.write.active?.remotePromptId, null)
    assert.equal(oneResult.effects[0]?.type, 'write-command')

    const several = withRemotes(base, [remoteUpstream, remoteOrigin])
    const severalResult = transition(several, { type: 'remote/publish-requested' })
    assert.equal(severalResult.state.changes.busy, null)
    assert.equal(severalResult.state.surfaces.prompt?.kind, 'remote')
    if (severalResult.state.surfaces.prompt?.kind !== 'remote')
      throw new Error('expected remote prompt')
    assert.equal(severalResult.state.surfaces.prompt.value.kind, 'publish')
    assert.equal(severalResult.state.surfaces.prompt.value.name, 'origin')
    assert.equal(severalResult.state.surfaces.remoteIntent, null)
    assert.deepEqual(severalResult.effects, [])
  })

  it('reads before a single publish write, rejects on a failed read, and ignores stale answers', () => {
    const base = stateWithStatus()
    let state = transition(base, {
      type: 'changes/failure-set',
      failure: { code: 'old' },
    }).state
    state = transition(state, {
      type: 'surfaces/event',
      event: { type: 'toggle-menu', menu: 'remote' },
    }).state
    const requested = transition(state, { type: 'remote/publish-requested' })
    assert.equal(requested.state.changes.busy, null)
    assert.equal(requested.state.changes.actionFailure, null)
    assert.equal(requested.state.surfaces.menu, null)
    assert.notEqual(requested.state.surfaces.remoteIntent, null)
    assert.equal(requested.state.remote.pending?.kind, 'publish')
    assert.deepEqual(requested.effects, [
      {
        type: 'read-remotes',
        scope: {
          repoKey: '/work/a',
          repoId: 'idA',
          epoch: base.repository.epoch,
          operationId: null,
        },
        mode: 'fresh',
      },
    ])

    const oldEpoch = requested.state.repository.epoch
    const afterSwitch = transition(requested.state, {
      type: 'repository/changed',
      key: '/work/b',
      repoId: 'idB',
    }).state
    assert.equal(afterSwitch.surfaces.remoteIntent, null)
    assert.equal(afterSwitch.remote.pending, null)
    const stale = transition(afterSwitch, {
      type: 'remote/loaded',
      repoKey: '/work/a',
      epoch: oldEpoch,
      requestId: 99,
      remotes: [remoteOrigin],
    })
    assert.equal(stale.state, afterSwitch)

    const started = readStarted(requested.state)
    const wrongRequest = transition(started.state, {
      type: 'remote/loaded',
      repoKey: '/work/a',
      epoch: oldEpoch,
      requestId: started.requestId - 1,
      remotes: [remoteOrigin],
    })
    assert.equal(wrongRequest.state, started.state)

    const loaded = transition(started.state, {
      type: 'remote/loaded',
      repoKey: '/work/a',
      epoch: oldEpoch,
      requestId: started.requestId,
      remotes: [remoteOrigin],
    })
    assert.equal(loaded.state.changes.busy?.name, 'publish')
    assert.deepEqual(loaded.state.write.active?.command, {
      kind: 'publish',
      remote: 'origin',
    })
    assert.equal(loaded.state.surfaces.remoteIntent, null)
    assert.equal(loaded.state.remote.pending, null)
    assert.equal(loaded.effects[0]?.type, 'write-command')

    const failedRead = transition(started.state, {
      type: 'remote/load-failed',
      repoKey: '/work/a',
      epoch: oldEpoch,
      requestId: started.requestId,
      failure: makeFailure('remotes', 'offline'),
    })
    assert.equal(failedRead.state.changes.busy, null)
    assert.equal(failedRead.state.changes.actionFailure?.code, 'remotes')
    assert.equal(failedRead.state.surfaces.remoteIntent, null)
    assert.equal(failedRead.state.remote.pending, null)
    assert.equal(failedRead.state.remote.failure?.code, 'remotes')
  })

  it('opens the remote picker after the read when several remotes exist', () => {
    const requested = transition(stateWithStatus(), { type: 'remote/publish-requested' }).state
    const started = readStarted(requested)
    const loaded = transition(started.state, {
      type: 'remote/loaded',
      repoKey: '/work/a',
      epoch: requested.repository.epoch,
      requestId: started.requestId,
      remotes: [remoteUpstream, remoteOrigin],
    })
    assert.equal(loaded.state.changes.busy, null)
    assert.equal(loaded.state.surfaces.prompt?.kind, 'remote')
    if (loaded.state.surfaces.prompt?.kind !== 'remote') throw new Error('expected remote prompt')
    assert.equal(loaded.state.surfaces.prompt.value.kind, 'publish')
    assert.equal(loaded.state.surfaces.prompt.value.name, 'origin')
    assert.equal(loaded.state.surfaces.remoteIntent, null)
    assert.equal(loaded.state.remote.pending, null)
    assert.deepEqual(loaded.effects, [])
  })

  it('drops a publish result when the branch changed or another write took the lock', () => {
    const requested = transition(stateWithStatus(), { type: 'remote/publish-requested' }).state
    const started = readStarted(requested)
    // Another write takes the lock while the remote list is still being read.
    const busy = transition(started.state, {
      type: 'changes/ignore-requested',
      path: 'src/a.ts',
    }).state
    const loaded = transition(busy, {
      type: 'remote/loaded',
      repoKey: '/work/a',
      epoch: busy.repository.epoch,
      requestId: started.requestId,
      remotes: [remoteOrigin],
    })
    assert.equal(loaded.state.changes.busy?.name, 'ignore')
    assert.equal(loaded.state.surfaces.prompt, null)
    assert.equal(loaded.state.surfaces.remoteIntent, null)
    assert.equal(loaded.state.remote.pending, null)

    // The selected branch changed while the list read was in flight.
    const branchChanged: PanelState = {
      ...started.state,
      status: {
        ...started.state.status,
        status: statusOf({ branch: 'feature', headOid: 'def456' }),
      },
    }
    const staleBranch = transition(branchChanged, {
      type: 'remote/loaded',
      repoKey: '/work/a',
      epoch: branchChanged.repository.epoch,
      requestId: started.requestId,
      remotes: [remoteOrigin],
    })
    assert.equal(staleBranch.state.changes.busy, null)
    assert.equal(staleBranch.state.surfaces.prompt, null)
    assert.equal(staleBranch.state.surfaces.remoteIntent, null)
    assert.equal(staleBranch.state.remote.pending, null)
  })

  it('submits the open publish form under the busy lock and keeps it on failure', () => {
    const several = withRemotes(stateWithStatus(), [remoteUpstream, remoteOrigin])
    const opened = transition(several, { type: 'remote/publish-requested' }).state
    assert.equal(opened.surfaces.prompt?.kind, 'remote')
    if (opened.surfaces.prompt?.kind !== 'remote') throw new Error('expected remote prompt')
    const selected = transition(opened, {
      type: 'remote/field-set',
      field: 'name',
      value: 'upstream',
    }).state
    assert.equal(selected.surfaces.prompt?.kind, 'remote')
    if (selected.surfaces.prompt?.kind !== 'remote') throw new Error('expected remote prompt')
    const submitted = transition(selected, { type: 'remote/submit-requested' })
    assert.equal(submitted.state.changes.busy?.name, 'publish')
    assert.deepEqual(submitted.state.write.active?.command, {
      kind: 'publish',
      remote: 'upstream',
    })
    assert.deepEqual(submitted.state.write.active?.notice, { key: 'remote.publishDone' })
    assert.equal(submitted.state.write.active?.remotePromptId, selected.surfaces.prompt.id)
    assert.equal(
      transition(submitted.state, { type: 'remote/submit-requested' }).state,
      submitted.state,
    )
    const scope = {
      repoKey: submitted.state.repository.key,
      repoId: submitted.state.repository.repoId,
      epoch: submitted.state.repository.epoch,
      operationId: submitted.state.changes.busy?.id ?? 0,
    }
    const failed = transition(submitted.state, {
      type: 'changes/write-failed',
      operationId: scope.operationId,
      epoch: scope.epoch,
      failure: makeFailure('remote-timeout', 'timed out'),
    })
    assert.equal(failed.state.surfaces.prompt, submitted.state.surfaces.prompt)
    assert.equal(failed.state.changes.actionFailure?.code, 'remote-timeout')
    assert.deepEqual(failed.effects, [
      { type: 'refresh-status-after-write', scope },
      { type: 'finish-write', scope },
    ])
    const succeeded = transition(submitted.state, {
      type: 'changes/write-succeeded',
      operationId: scope.operationId,
      epoch: scope.epoch,
      result: { ok: true },
    })
    assert.equal(succeeded.state.surfaces.prompt, null)
    assert.deepEqual(succeeded.effects, [
      { type: 'notify', notice: 'remote.publishDone', success: true },
      { type: 'refresh-status-after-write', scope },
      { type: 'refresh-history-after-write', scope },
      { type: 'finish-write', scope },
    ])
  })

  it('does not open Remove Remote over a write that started while the list was read', () => {
    const requested = transition(stateWithStatus(), { type: 'remote/remove-requested' }).state
    const started = readStarted(requested)
    const busy = transition(started.state, {
      type: 'changes/ignore-requested',
      path: 'src/a.ts',
    }).state
    const loaded = transition(busy, {
      type: 'remote/loaded',
      repoKey: '/work/a',
      epoch: busy.repository.epoch,
      requestId: started.requestId,
      remotes: [remoteOrigin],
    })
    assert.equal(loaded.state.changes.busy?.name, 'ignore')
    assert.equal(loaded.state.surfaces.prompt, null)
    assert.equal(loaded.state.surfaces.remoteIntent, null)
    assert.equal(loaded.state.remote.pending, null)
  })

  it('reads fresh before Remove Remote and reports an empty list without opening a form', () => {
    const cached = withRemotes(stateWithStatus(), [remoteOrigin])
    const requested = transition(cached, { type: 'remote/remove-requested' })
    assert.equal(requested.state.remote.pending?.kind, 'remove')
    assert.notEqual(requested.state.surfaces.remoteIntent, null)
    assert.equal(requested.effects[0]?.type, 'read-remotes')
    if (requested.effects[0]?.type !== 'read-remotes') throw new Error('expected read effect')
    assert.equal(requested.effects[0].mode, 'fresh')

    const started = readStarted(requested.state)
    const empty = transition(started.state, {
      type: 'remote/loaded',
      repoKey: '/work/a',
      epoch: started.state.repository.epoch,
      requestId: started.requestId,
      remotes: [],
    })
    assert.equal(empty.state.surfaces.prompt, null)
    assert.equal(empty.state.changes.actionFailure?.code, 'no-remotes')
    assert.equal(empty.state.surfaces.remoteIntent, null)
    assert.equal(empty.state.remote.pending, null)
  })
})

describe('remote branch command model', () => {
  const cases = [
    { command: 'fetch', name: 'fetch', notice: 'remote.fetchDone', kind: 'fetch-all-prune' },
    { command: 'pull', name: 'pull', notice: 'remote.pullDone', kind: 'pull', rebase: false },
    {
      command: 'pull-rebase',
      name: 'pull',
      notice: 'remote.pullRebaseDone',
      kind: 'pull',
      rebase: true,
    },
    { command: 'push', name: 'push', notice: 'remote.pushDone', kind: 'push' },
    { command: 'sync', name: 'sync', notice: 'remote.syncDone', kind: 'sync' },
  ] as const

  it('acquires the busy lock atomically, closes the menu and clears failures for each command', () => {
    for (const entry of cases) {
      let base = transition(stateWithStatus(), {
        type: 'changes/failure-set',
        failure: { code: 'old' },
      }).state
      base = transition(base, {
        type: 'surfaces/event',
        event: { type: 'toggle-menu', menu: 'remote' },
      }).state
      const result = transition(base, {
        type: 'remote/command-requested',
        command: entry.command,
      })
      assert.equal(result.state.changes.busy?.name, entry.name)
      assert.equal(result.state.changes.actionFailure, null)
      assert.equal(result.state.surfaces.menu, null)
      assert.equal(result.state.surfaces.prompt, null)
      assert.equal(result.state.surfaces.remoteIntent, null)
      assert.equal(result.state.write.active?.notice?.key, entry.notice)
      assert.equal(result.state.write.active?.graph, true)
      assert.equal(result.state.write.active?.refreshOnFailure, true)
      assert.deepEqual(result.state.write.active?.command, {
        kind: entry.kind,
        ...('rebase' in entry ? { rebase: entry.rebase } : {}),
      })
      const scope = {
        repoKey: '/work/a',
        repoId: 'idA',
        epoch: result.state.repository.epoch,
        operationId: result.state.changes.busy?.id ?? 0,
      }
      assert.deepEqual(result.effects, [
        { type: 'write-command', scope, command: result.state.write.active?.command },
      ])

      const second = transition(result.state, {
        type: 'remote/command-requested',
        command: entry.command,
      })
      assert.equal(second.state, result.state)
      assert.deepEqual(second.effects, [])
    }
  })

  it('allows Fetch without a branch or upstream and rejects branch commands without one', () => {
    const detached = stateWithStatus({
      detached: true,
      branch: null,
      upstream: null,
      headOid: null,
    })
    const fetchDetached = transition(detached, {
      type: 'remote/command-requested',
      command: 'fetch',
    })
    assert.equal(fetchDetached.state.changes.busy?.name, 'fetch')
    assert.equal(fetchDetached.effects[0]?.type, 'write-command')

    const unborn = stateWithStatus({ unborn: true, branch: 'main', upstream: null, headOid: null })
    const fetchUnborn = transition(unborn, {
      type: 'remote/command-requested',
      command: 'fetch',
    })
    assert.equal(fetchUnborn.state.changes.busy?.name, 'fetch')

    for (const state of [detached, unborn]) {
      for (const command of ['pull', 'pull-rebase', 'push', 'sync'] as const) {
        const rejected = transition(state, { type: 'remote/command-requested', command })
        assert.equal(rejected.state, state)
        assert.deepEqual(rejected.effects, [])
      }
    }

    const noUpstream = stateWithStatus({ upstream: null })
    for (const command of ['pull', 'pull-rebase', 'push', 'sync'] as const) {
      const rejected = transition(noUpstream, { type: 'remote/command-requested', command })
      assert.equal(rejected.state, noUpstream)
      assert.deepEqual(rejected.effects, [])
    }
    const fetch = transition(noUpstream, { type: 'remote/command-requested', command: 'fetch' })
    assert.equal(fetch.state.changes.busy?.name, 'fetch')
  })
})

describe('remote runtime execution', () => {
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

  function createFixture(initialState: PanelState): RuntimeFixture {
    const calls: Array<{ readonly op: string; readonly payload?: Record<string, unknown> }> = []
    const notices: Array<{
      readonly text: string
      readonly success?: boolean
      readonly action?: ToastAction
    }> = []
    let handler: (op: string, payload?: Record<string, unknown>) => Promise<unknown> = (op) => {
      if (op === 'status') return Promise.resolve(statusOf())
      if (op === 'history') return Promise.resolve(historyResult())
      if (op === 'remotes') return Promise.resolve({ remotes: [remoteOrigin] })
      return Promise.resolve({ ok: true })
    }
    const sessionCall = (async (
      op: string,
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

  it('dedupes concurrent remote reads, caches the list and retries after a failure', async () => {
    const runtime = createPanelRuntime({ initialState: stateWithStatus() })
    const calls: string[] = []
    const firstAnswer = deferred<{ readonly remotes: readonly RemoteInfo[] }>()
    let attempts = 0
    const sessionCall = (async (op: string): Promise<unknown> => {
      calls.push(op)
      if (op === 'remotes') {
        attempts += 1
        if (attempts === 1) return firstAnswer.promise
        return { remotes: [remoteOrigin] }
      }
      return { ok: true }
    }) as SessionCall
    runtime.reads.configure({ sessionCall })
    const first = runtime.reads.remote.read()
    const second = runtime.reads.remote.read()
    await flush()
    assert.equal(calls.filter((op) => op === 'remotes').length, 1)
    firstAnswer.reject(makeFailure('remotes', 'offline'))
    const results = await Promise.all([first, second])
    assert.equal(results[0]?.failure?.code, 'remotes')
    assert.equal(results[1]?.failure?.code, 'remotes')
    assert.equal(runtime.store.getState().remote.failure?.code, 'remotes')
    assert.equal(runtime.store.getState().remote.loading, false)

    const retried = await runtime.reads.remote.read()
    assert.equal(retried.list?.length, 1)
    assert.equal(runtime.store.getState().remote.failure, null)
    assert.deepEqual(runtime.store.getState().remote.remotes, [remoteOrigin])
    assert.equal(calls.filter((op) => op === 'remotes').length, 2)
    await runtime.reads.remote.ensure()
    assert.equal(calls.filter((op) => op === 'remotes').length, 2)
  })

  it('runs each remote branch write in order with its notice and refreshes', async () => {
    const fixture = createFixture(stateWithStatus())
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
    assert.equal(fixture.notices[0]?.text, 'remote.pullRebaseDone')
    assert.equal(fixture.runtime.store.getState().changes.busy, null)

    const fetchFixture = createFixture(
      stateWithStatus({ detached: true, branch: null, headOid: null }),
    )
    await fetchFixture.runtime.writes.request({
      type: 'remote/command-requested',
      command: 'fetch',
    })
    assert.deepEqual(
      fetchFixture.calls.map((call) => call.op),
      ['fetch-all-prune', 'status', 'history'],
    )
    assert.equal(fetchFixture.notices[0]?.text, 'remote.fetchDone')
  })

  it('records remote failures without success and still refreshes status', async () => {
    const fixture = createFixture(stateWithStatus())
    fixture.setHandler((op) => {
      if (op === 'push') return Promise.reject(makeFailure('remote-timeout', 'timed out'))
      if (op === 'status') return Promise.resolve(statusOf())
      if (op === 'history') return Promise.resolve(historyResult())
      return Promise.resolve({ ok: true })
    })
    const result = await fixture.runtime.writes.request({
      type: 'remote/command-requested',
      command: 'push',
    })
    assert.equal(result, undefined)
    assert.equal(fixture.runtime.store.getState().changes.actionFailure?.code, 'remote-timeout')
    assert.deepEqual(
      fixture.calls.map((call) => call.op),
      ['push', 'status'],
    )
    assert.equal(
      fixture.notices.some((notice) => notice.text === 'remote.pushDone'),
      false,
    )
    assert.equal(fixture.runtime.store.getState().changes.busy, null)
  })

  it('reloads the remote list after Add and Remove and keeps a failed Remove form open', async () => {
    let state = openAddPrompt(stateWithStatus())
    state = transition(state, { type: 'remote/field-set', field: 'name', value: 'origin' }).state
    state = transition(state, {
      type: 'remote/field-set',
      field: 'url',
      value: 'https://example.com/repo.git',
    }).state
    const addFixture = createFixture(state)
    await addFixture.runtime.writes.request({ type: 'remote/submit-requested' })
    // The write-command event is dispatched by the runtime request above.
    await flush()
    assert.deepEqual(
      addFixture.calls.map((call) => call.op),
      ['add-remote', 'remotes', 'status', 'history'],
    )
    assert.equal(addFixture.notices[0]?.text, 'remote.addDone:{"name":"origin"}')
    assert.equal(addFixture.runtime.store.getState().surfaces.prompt, null)
    assert.equal(addFixture.runtime.store.getState().changes.busy, null)

    const removeState = openRemoveWithPrompt(stateWithStatus())
    const removeFixture = createFixture(removeState)
    removeFixture.setHandler((op) => {
      if (op === 'remove-remote') return Promise.reject(makeFailure('git-command-failed', 'no'))
      if (op === 'remotes') return Promise.resolve({ remotes: [remoteOrigin] })
      if (op === 'status') return Promise.resolve(statusOf())
      return Promise.resolve({ ok: true })
    })
    await removeFixture.runtime.writes.request({ type: 'remote/submit-requested' })
    await flush()
    assert.deepEqual(
      removeFixture.calls.map((call) => call.op),
      ['remove-remote', 'remotes', 'status'],
    )
    assert.equal(removeFixture.runtime.store.getState().surfaces.prompt?.kind, 'remote')
    assert.equal(
      removeFixture.runtime.store.getState().changes.actionFailure?.code,
      'git-command-failed',
    )
    assert.equal(removeFixture.runtime.store.getState().changes.busy, null)
  })

  it('reads remotes before a publish write and drops stale epoch answers', async () => {
    const fixture = createFixture(stateWithStatus())
    const pending = deferred<{ readonly remotes: readonly RemoteInfo[] }>()
    fixture.setHandler((op) => {
      if (op === 'remotes') return pending.promise
      if (op === 'publish') return Promise.resolve({ ok: true })
      if (op === 'status') return Promise.resolve(statusOf())
      if (op === 'history') return Promise.resolve(historyResult())
      return Promise.resolve({ ok: true })
    })
    fixture.runtime.writes.request({ type: 'remote/publish-requested' })
    await flush()
    assert.deepEqual(
      fixture.calls.map((call) => call.op),
      ['remotes'],
    )
    assert.equal(fixture.runtime.store.getState().changes.busy, null)
    pending.resolve({ remotes: [remoteOrigin] })
    await flush()
    await flush()
    assert.deepEqual(
      fixture.calls.map((call) => call.op),
      ['remotes', 'publish', 'status', 'history'],
    )
    assert.deepEqual(fixture.calls[1]?.payload, { remote: 'origin', repoId: 'idA' })
    assert.equal(
      fixture.notices.some((notice) => notice.text === 'remote.publishDone'),
      true,
    )
    assert.equal(fixture.runtime.store.getState().changes.busy, null)

    const staleFixture = createFixture(stateWithStatus())
    const stalePending = deferred<{ readonly remotes: readonly RemoteInfo[] }>()
    staleFixture.setHandler((op) => {
      if (op === 'remotes') return stalePending.promise
      if (op === 'status') return Promise.resolve(statusOf())
      if (op === 'history') return Promise.resolve(historyResult())
      return Promise.resolve({ ok: true })
    })
    staleFixture.runtime.writes.request({ type: 'remote/publish-requested' })
    await flush()
    staleFixture.runtime.store.dispatch({
      type: 'repository/changed',
      key: '/work/b',
      repoId: 'idB',
    })
    stalePending.resolve({ remotes: [remoteOrigin] })
    await flush()
    assert.equal(staleFixture.runtime.store.getState().repository.key, '/work/b')
    assert.equal(staleFixture.runtime.store.getState().changes.busy, null)
    assert.equal(staleFixture.runtime.store.getState().surfaces.prompt, null)
    assert.equal(
      staleFixture.calls.some((call) => call.op === 'publish'),
      false,
    )
  })
})

function openRemoveWithPrompt(base: PanelState): PanelState {
  let state = withRemotes(base, [remoteOrigin])
  state = transition(state, { type: 'remote/remove-requested' }).state
  const started = readStarted(state)
  return transition(started.state, {
    type: 'remote/loaded',
    repoKey: state.repository.key ?? '/work/a',
    epoch: state.repository.epoch,
    requestId: started.requestId,
    remotes: [remoteOrigin],
  }).state
}
