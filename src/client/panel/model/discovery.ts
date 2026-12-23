/**
 * Repository discovery and selection transitions.
 */

import type { RepositoryEntry } from '../../types/domain.ts'
import { orderedSelection } from '../repository-selection.ts'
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
      const order = list.map((entry) => entry.root)
      let selectedKeys: readonly string[]
      if (actual.key !== nextKey) {
        selectedKeys = orderedSelection(order, state.discovery.selectedKeys)
        if (
          actual.key !== null &&
          order.includes(actual.key) &&
          !selectedKeys.includes(actual.key)
        ) {
          selectedKeys = orderedSelection(order, [...selectedKeys, actual.key])
        }
        if (selectedKeys.length === 0 && actual.key !== null) selectedKeys = [actual.key]
      } else if (preferred !== undefined) {
        selectedKeys = [preferred.root]
      } else if (previousKey !== null && nextKey === previousKey) {
        selectedKeys = orderedSelection(order, [...state.discovery.selectedKeys, nextKey])
      } else if (previousKey !== null) {
        const kept = orderedSelection(order, state.discovery.selectedKeys)
        if (actual.key !== null && !kept.includes(actual.key)) {
          selectedKeys = orderedSelection(order, [...kept, actual.key])
        } else {
          selectedKeys = kept
        }
      } else {
        selectedKeys = nextKey === null ? [] : [nextKey]
      }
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
          selectedKeys,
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
      const entry = state.discovery.repositories.find(
        (candidate) => candidate.repoId === event.repoId,
      )
      if (entry === undefined) return { state, effects: [] }
      const wasSelected = state.discovery.selectedKeys.includes(entry.root)
      if (
        state.repository.key === entry.root &&
        state.repository.repoId === entry.repoId &&
        wasSelected
      ) {
        return { state, effects: [] }
      }
      const result = core(state, {
        type: 'repository/changed',
        key: entry.root,
        repoId: entry.repoId,
      })
      const order = state.discovery.repositories.map((candidate) => candidate.root)
      const selectedKeys = wasSelected
        ? orderedSelection(order, [...state.discovery.selectedKeys, entry.root])
        : [entry.root]
      const current = result.state.discovery.selectedKeys
      if (
        current.length === selectedKeys.length &&
        current.every((key, index) => key === selectedKeys[index])
      ) {
        return result
      }
      return {
        state: {
          ...result.state,
          discovery: { ...result.state.discovery, selectedKeys },
        },
        effects: result.effects,
      }
    }
    case 'discovery/selection-requested': {
      if (!canStartWrite(state)) return { state, effects: [] }
      const order = state.discovery.repositories.map((entry) => entry.root)
      const activeEntry = state.discovery.repositories.find(
        (entry) => entry.root === event.activeKey,
      )
      if (activeEntry === undefined || order.length === 0) return { state, effects: [] }
      const selectedKeys = orderedSelection(order, [...event.repoKeys, event.activeKey])
      if (!selectedKeys.includes(event.activeKey)) return { state, effects: [] }
      let next: PanelState = state
      if (state.repository.key !== event.activeKey) {
        const result = core(state, {
          type: 'repository/changed',
          key: activeEntry.root,
          repoId: activeEntry.repoId,
        })
        next = result.state
        if (next.repository.key !== event.activeKey) return result
        const current = next.discovery.selectedKeys
        if (
          current.length === selectedKeys.length &&
          current.every((key, index) => key === selectedKeys[index])
        ) {
          return result
        }
        return {
          state: {
            ...next,
            discovery: { ...next.discovery, selectedKeys },
          },
          effects: result.effects,
        }
      }
      const current = next.discovery.selectedKeys
      if (
        current.length === selectedKeys.length &&
        current.every((key, index) => key === selectedKeys[index])
      ) {
        return { state, effects: [] }
      }
      return {
        state: {
          ...state,
          discovery: { ...state.discovery, selectedKeys },
        },
        effects: [],
      }
    }
  }
}
