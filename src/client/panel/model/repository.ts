/**
 * Repository identity and repository-switch transitions.
 */

import { NO_COLLAPSED_FOLDERS } from '../change-view.ts'
import { transitionSurfaces } from '../surfaces.ts'
import { lazyBranchRead } from './branches.ts'
import type { TransitionResult } from './effects.ts'
import type { RepositoryChangedEvent } from './events.ts'
import { resetHistory } from './history.ts'
import { INITIAL_BRANCHES, INITIAL_REMOTE } from './initial.ts'
import type {
  BranchCacheSlice,
  ChangesSlice,
  ChangeViewSlice,
  ExpansionSlice,
  HistorySlice,
  LiveSlice,
  PanelState,
  RemoteSlice,
  StatusSlice,
} from './state.ts'

/**
 * Apply a repository identity change, resetting per-repository state and
 * invalidating reads of the previous generation.
 */
export function transitionRepository(
  state: PanelState,
  event: RepositoryChangedEvent,
): TransitionResult {
  switch (event.type) {
    case 'repository/changed': {
      const current = state.repository
      const key = event.key
      const repoId = key === null ? null : event.repoId
      if (key === current.key) {
        const selected = state.discovery.selectedKeys
        if (key !== null && !selected.includes(key)) {
          return {
            state: {
              ...state,
              repository: { ...current, repoId },
              discovery: {
                ...state.discovery,
                selectedKeys: [...selected, key],
              },
            },
            effects: [],
          }
        }
        if (repoId === current.repoId) return { state, effects: [] }
        return {
          state: { ...state, repository: { ...current, repoId } },
          effects: [],
        }
      }
      // A running write owns the panel: user or discovery selection waits.
      if (state.changes.busy !== null) return { state, effects: [] }
      const epoch = current.epoch + 1
      const surfaces = transitionSurfaces(state.surfaces, { type: 'reset' })
      const changes: ChangesSlice = {
        ...state.changes,
        busy: null,
        actionFailure: null,
      }
      const expansion: ExpansionSlice = {
        ...state.expansion,
        expanded: new Map(),
      }
      const branches: BranchCacheSlice = {
        ...INITIAL_BRANCHES,
        requestId: state.branches.requestId + 1,
      }
      const remote: RemoteSlice = {
        ...INITIAL_REMOTE,
        requestId: state.remote.requestId + 1,
        generation: epoch,
      }
      const changeView: ChangeViewSlice = {
        collapsedFolders: NO_COLLAPSED_FOLDERS,
      }
      const status: StatusSlice = {
        status: null,
        loading: key !== null,
        failure: null,
        requestId: state.status.requestId,
        inFlight: false,
        queued: false,
      }
      const history: HistorySlice = {
        ...resetHistory(
          state.history.generation + 1,
          state.history.referencesRequestId,
          state.history.moreRequestId,
        ),
        graphLoading: key !== null,
      }
      const live: LiveSlice = {
        ...state.live,
        watching: false,
        baseline: null,
        pollInFlight: false,
      }
      const next: PanelState = {
        repository: { key, repoId, epoch },
        surfaces,
        changes,
        suggestion: { lastRequestId: state.suggestion.lastRequestId, active: null },
        write: { active: null },
        expansion,
        branches,
        scmLists: state.scmLists,
        remote,
        repositorySync: state.repositorySync,
        workspace: state.workspace,
        details: state.details,
        output: state.output,
        changeView,
        discovery: {
          ...state.discovery,
          selectedKeys: key === null ? [] : [key],
        },
        status,
        history,
        live,
      }
      return {
        state: next,
        effects: [
          {
            type: 'invalidate-stale',
            scope: { repoKey: key, repoId, epoch, operationId: null },
            previousEpoch: current.epoch,
          },
          ...(state.expansion.expanded.size > 0
            ? [{ type: 'cancel-all-commit-expansions' } as const]
            : []),
          ...lazyBranchRead(next),
        ],
      }
    }
  }
}
