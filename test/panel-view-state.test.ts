import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { PanelState, ReferencePrompt } from '../src/client/panel/panel-model.ts'
import {
  INITIAL_PANEL_STATE,
  selectActionFailure,
  selectBranches,
  selectBusyName,
  selectChanges,
  selectCollapsedFolders,
  selectCurrentRepo,
  selectCurrentStatus,
  selectDiscovery,
  selectExpanded,
  selectHasRepository,
  selectHistory,
  selectLive,
  selectLoadFailure,
  selectMessage,
  selectRepoId,
  selectRepoRoot,
  selectRepository,
  selectRepositoryEpoch,
  selectRepositoryKey,
  selectScmLists,
  selectStatus,
  selectStatusLoading,
  selectSuggestionBusy,
  selectSurfaces,
  selectWatching,
  selectWritePlan,
  transitionPanel,
} from '../src/client/panel/panel-model.ts'
import type {
  CommitSummary,
  Failure,
  RepositoryStatus,
  StatusResult,
} from '../src/client/types/domain.ts'

const failure: Failure = { code: 'failed', message: 'failed' }

const repo: RepositoryStatus = {
  root: '/work/a',
  cwd: '/work',
  branch: 'main',
  detached: false,
  unborn: false,
  upstream: null,
  ahead: 0,
  behind: 0,
  headOid: 'abc123',
}

const status: StatusResult = { repo, files: [] }

const commit: CommitSummary = {
  oid: 'abc123',
  shortOid: 'abc123',
  author: 'A',
  authoredAt: 1,
  refs: '',
  parents: [],
  subject: 'subject',
}

const referencePrompt: ReferencePrompt = {
  dialog: { kind: 'createBranch', oid: 'abc123', name: '' },
  invoker: null,
  id: Symbol('reference prompt'),
}

function stateWith(overrides: Partial<PanelState>): PanelState {
  return { ...INITIAL_PANEL_STATE, ...overrides }
}

describe('panel view selectors', () => {
  const active = stateWith({
    repository: { key: '/work/a', repoId: 'idA', epoch: 1 },
    surfaces: { ...INITIAL_PANEL_STATE.surfaces, channel: 'plugin', menu: 'commit' },
    changes: {
      ...INITIAL_PANEL_STATE.changes,
      busy: { id: 1, name: 'stage', epoch: 1 },
      lastOperationId: 1,
      drafts: { '/work/a': 'draft' },
      actionFailure: failure,
    },
    suggestion: {
      lastRequestId: 1,
      active: { requestId: 1, repoKey: '/work/a', epoch: 1, originDraft: 'draft' },
    },
    write: {
      active: {
        operationId: 1,
        repoKey: '/work/a',
        repoId: 'idA',
        epoch: 1,
        command: {
          kind: 'commit',
          mode: 'commit',
          message: 'draft',
          stageAll: false,
          amend: false,
          signoff: false,
        },
        notice: null,
        graph: false,
        refreshOnFailure: false,
        referencePromptId: null,
        remotePromptId: null,
        scmPromptId: null,
        branchRefresh: null,
      },
    },
    expansion: {
      expanded: new Map([
        [
          'abc123',
          {
            loading: false,
            failure: null,
            files: [],
            truncated: false,
            requestId: 1,
          },
        ],
      ]),
      nextRequestId: 1,
    },
    discovery: {
      ...INITIAL_PANEL_STATE.discovery,
      sessionDirectory: '/work',
      loading: false,
    },
    history: { ...INITIAL_PANEL_STATE.history, graph: [commit] },
    status: {
      ...INITIAL_PANEL_STATE.status,
      status,
      loading: true,
      failure,
    },
    live: {
      ...INITIAL_PANEL_STATE.live,
      watching: true,
      baseline: { worktree: 1, references: 2 },
    },
    branches: {
      ...INITIAL_PANEL_STATE.branches,
      branches: [{ name: 'main', current: true }],
      remoteBranches: [{ remote: 'origin', branch: 'main', name: 'origin/main' }],
    },
  })

  it('returns the same existing slice or primitive for the same state', () => {
    const nonPrimitiveSelectors: ReadonlyArray<{
      readonly name: string
      readonly select: (state: PanelState) => unknown
      readonly expected: unknown
    }> = [
      { name: 'selectRepository', select: selectRepository, expected: active.repository },
      { name: 'selectSurfaces', select: selectSurfaces, expected: active.surfaces },
      { name: 'selectChanges', select: selectChanges, expected: active.changes },
      { name: 'selectActionFailure', select: selectActionFailure, expected: failure },
      { name: 'selectWritePlan', select: selectWritePlan, expected: active.write.active },
      { name: 'selectExpanded', select: selectExpanded, expected: active.expansion.expanded },
      { name: 'selectBranches', select: selectBranches, expected: active.branches },
      { name: 'selectScmLists', select: selectScmLists, expected: active.scmLists },
      {
        name: 'selectCollapsedFolders',
        select: selectCollapsedFolders,
        expected: active.changeView.collapsedFolders,
      },
      { name: 'selectDiscovery', select: selectDiscovery, expected: active.discovery },
      { name: 'selectStatus', select: selectStatus, expected: active.status },
      { name: 'selectHistory', select: selectHistory, expected: active.history },
      { name: 'selectLive', select: selectLive, expected: active.live },
      { name: 'selectCurrentStatus', select: selectCurrentStatus, expected: status },
      { name: 'selectCurrentRepo', select: selectCurrentRepo, expected: repo },
      { name: 'selectLoadFailure', select: selectLoadFailure, expected: failure },
    ]
    for (const { name, select, expected } of nonPrimitiveSelectors) {
      const first = select(active)
      assert.equal(typeof first, 'object', `${name} returns a non-primitive`)
      assert.notEqual(first, null, `${name} selects a value in the active state`)
      assert.equal(select(active), first, `${name} returns the same value twice`)
      assert.equal(first, expected, `${name} returns the existing slice or object`)
    }

    const primitiveSelectors: ReadonlyArray<{
      readonly name: string
      readonly select: (state: PanelState) => unknown
      readonly expected: unknown
    }> = [
      { name: 'selectMessage', select: selectMessage, expected: 'draft' },
      { name: 'selectBusyName', select: selectBusyName, expected: 'stage' },
      { name: 'selectSuggestionBusy', select: selectSuggestionBusy, expected: true },
      { name: 'selectRepositoryKey', select: selectRepositoryKey, expected: '/work/a' },
      { name: 'selectRepositoryEpoch', select: selectRepositoryEpoch, expected: 1 },
      { name: 'selectWatching', select: selectWatching, expected: true },
      { name: 'selectHasRepository', select: selectHasRepository, expected: true },
      { name: 'selectStatusLoading', select: selectStatusLoading, expected: true },
      { name: 'selectRepoId', select: selectRepoId, expected: 'idA' },
      { name: 'selectRepoRoot', select: selectRepoRoot, expected: '/work/a' },
    ]
    for (const { name, select, expected } of primitiveSelectors) {
      const first = select(active)
      assert.equal(
        typeof first === 'object' && first !== null,
        false,
        `${name} returns a primitive`,
      )
      assert.equal(select(active), first, `${name} returns the same value twice`)
      assert.equal(first, expected, `${name} returns the expected primitive`)
    }
  })

  it('gates stale status and identity reads behind the selected repository', () => {
    const stale = stateWith({
      repository: { key: null, repoId: null, epoch: 2 },
      discovery: {
        ...INITIAL_PANEL_STATE.discovery,
        sessionDirectory: '/work',
        loading: false,
      },
      status: {
        ...INITIAL_PANEL_STATE.status,
        status,
        loading: true,
        failure,
      },
    })
    assert.equal(selectHasRepository(stale), false)
    assert.equal(selectCurrentStatus(stale), null)
    assert.equal(selectCurrentRepo(stale), null)
    assert.equal(selectStatusLoading(stale), false)
    assert.equal(selectLoadFailure(stale), null)
    assert.equal(selectRepoId(stale), null)
    assert.equal(selectRepoRoot(stale), '/work')
    const noDirectory = stateWith({
      repository: { key: null, repoId: null, epoch: 2 },
      discovery: { ...INITIAL_PANEL_STATE.discovery, sessionDirectory: null, loading: false },
    })
    assert.equal(selectRepoRoot(noDirectory), undefined)
  })
})

describe('panel view intents', () => {
  it('opens a reference prompt and clears the previous action failure', () => {
    const initial = stateWith({
      repository: { key: '/work/a', repoId: 'idA', epoch: 1 },
      surfaces: {
        ...INITIAL_PANEL_STATE.surfaces,
        menu: 'commit',
        card: { kind: 'details', commit },
      },
      changes: { ...INITIAL_PANEL_STATE.changes, actionFailure: failure },
    })
    const result = transitionPanel(initial, {
      type: 'changes/reference-requested',
      prompt: referencePrompt,
    })
    assert.deepEqual(result.state.surfaces.prompt, {
      kind: 'reference',
      value: referencePrompt,
    })
    assert.equal(result.state.surfaces.menu, null)
    assert.equal(result.state.changes.actionFailure, null)
    assert.equal(result.state.surfaces.card, initial.surfaces.card)
    assert.equal(result.effects.length, 0)
  })

  it('ignores a reference request while a write owns the busy lock', () => {
    const initial = stateWith({
      repository: { key: '/work/a', repoId: 'idA', epoch: 1 },
      changes: {
        ...INITIAL_PANEL_STATE.changes,
        busy: { id: 1, name: 'stage', epoch: 1 },
        lastOperationId: 1,
        actionFailure: failure,
      },
    })
    const result = transitionPanel(initial, {
      type: 'changes/reference-requested',
      prompt: referencePrompt,
    })
    assert.equal(result.state, initial)
    assert.equal(result.state.surfaces.prompt, null)
    assert.equal(result.state.changes.actionFailure, failure)
    assert.equal(result.effects.length, 0)
  })

  it('clears the action failure and opens the output card', () => {
    const initial = stateWith({
      surfaces: {
        ...INITIAL_PANEL_STATE.surfaces,
        menu: 'toolbar',
        prompt: { kind: 'confirm', value: { kind: 'discardAll', entries: [] } },
        card: { kind: 'details', commit },
        channel: 'plugin',
      },
      changes: { ...INITIAL_PANEL_STATE.changes, actionFailure: failure },
    })
    const result = transitionPanel(initial, { type: 'changes/show-output-requested' })
    assert.deepEqual(result.state.surfaces.card, { kind: 'output' })
    assert.equal(result.state.surfaces.menu, null)
    assert.equal(result.state.surfaces.prompt, null)
    assert.equal(result.state.surfaces.channel, 'plugin')
    assert.equal(result.state.changes.actionFailure, null)
    assert.equal(result.effects.length, 0)
  })
})
