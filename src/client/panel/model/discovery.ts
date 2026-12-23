/**
 * Repository discovery and selection transitions.
 */

import type { RepositoryEntry } from '../../types/domain.ts'
import type { TransitionResult } from './effects.ts'
import type { PanelEvent } from './events.ts'
import type { CoreTransition } from './helpers.ts'
import { canStartWrite } from './selectors.ts'
import type { PanelState } from './state.ts'

/**
 * Compare two repository entries by relative path, then identity.
 * @param left - one entry.
 * @param right - the other.
 * @returns ordering for `sort`.
 */
export function byRelativePath(left: RepositoryEntry, right: RepositoryEntry): number {
  return left.relativePath < right.relativePath
    ? -1
    : left.relativePath > right.relativePath
      ? 1
      : left.repoId < right.repoId
        ? -1
        : left.repoId > right.repoId
          ? 1
          : 0
}

type DiscoveryEvent = Extract<PanelEvent, { type: `discovery/${string}` }>

/**
 * Apply one repository discovery or selection event.
 */
export function transitionDiscovery(
  state: PanelState,
  event: DiscoveryEvent,
  core: CoreTransition,
): TransitionResult {
  switch (event.type) {
    case 'discovery/load-started': {
      return {
        state: {
          ...state,
          discovery: {
            ...state.discovery,
            loading: true,
            failure: null,
            requestId: state.discovery.requestId + 1,
          },
        },
        effects: [],
      }
    }
    case 'discovery/load-succeeded': {
      if (event.requestId !== state.discovery.requestId) return { state, effects: [] }
      const list = Array.isArray(event.value.repositories)
        ? [...event.value.repositories].sort(byRelativePath)
        : []
      const previous = state.repository
      const previousKey = previous.key
      const hadPrevious =
        previousKey !== null &&
        state.discovery.repositories.some((entry) => entry.root === previousKey)
      let nextKey = previousKey
      let nextId = previous.repoId
      let missingKey: string | null = null
      const preferred =
        event.prefer === undefined ? undefined : list.find((entry) => entry.repoId === event.prefer)
      if (preferred !== undefined) {
        nextKey = preferred.root
        nextId = preferred.repoId
      } else if (previousKey !== null) {
        const kept = list.find((entry) => entry.root === previousKey)
        if (kept !== undefined) {
          nextKey = kept.root
          nextId = kept.repoId
        } else {
          missingKey = previousKey
          const fallback = list.find((entry) => entry.containsSession) ?? list[0]
          nextKey = fallback?.root ?? null
          nextId = fallback?.repoId ?? null
        }
      } else {
        const fallback = list.find((entry) => entry.containsSession) ?? list[0]
        nextKey = fallback?.root ?? null
        nextId = fallback?.repoId ?? null
      }
      const repoResult = core(state, {
        type: 'repository/changed',
        key: nextKey,
        repoId: nextId,
      })
      const actual = repoResult.state.repository
      let missingReported = state.discovery.missingReported
      const effects = [...repoResult.effects]
      if (actual.key !== previousKey) missingReported = false
      if (missingKey !== null && hadPrevious && !missingReported) {
        missingReported = true
        effects.push({ type: 'notify', notice: 'repositories.missing', success: false })
      }
      const pendingSelection = actual.key !== nextKey ? { key: nextKey, repoId: nextId } : null
      const sessionDirectory =
        typeof event.value.sessionDirectory === 'string' ? event.value.sessionDirectory : ''
      const nextState: PanelState = {
        ...repoResult.state,
        discovery: {
          ...repoResult.state.discovery,
          sessionDirectory,
          repositories: list,
          truncated: event.value.truncated === true,
          failure: null,
          loading: false,
          pendingSelection,
          missingReported,
        },
      }
      return { state: nextState, effects }
    }
    case 'discovery/load-failed': {
      if (event.requestId !== state.discovery.requestId) return { state, effects: [] }
      return {
        state: {
          ...state,
          discovery: { ...state.discovery, loading: false, failure: event.failure },
        },
        effects: [],
      }
    }
    case 'discovery/load-cancelled': {
      if (event.requestId !== state.discovery.requestId) return { state, effects: [] }
      if (!state.discovery.loading) return { state, effects: [] }
      return {
        state: { ...state, discovery: { ...state.discovery, loading: false } },
        effects: [],
      }
    }
    case 'discovery/select-requested': {
      if (!canStartWrite(state)) return { state, effects: [] }
      if (state.repository.repoId === event.repoId) return { state, effects: [] }
      const entry = state.discovery.repositories.find(
        (candidate) => candidate.repoId === event.repoId,
      )
      if (entry === undefined) return { state, effects: [] }
      return core(state, {
        type: 'repository/changed',
        key: entry.root,
        repoId: entry.repoId,
      })
    }
  }
}
