/**
 * Multi-repository Workspace transitions: per-repository status reads of the
 * non-active selected repositories, the repository a commit menu belongs to,
 * and reconciliation of the stored entries with the current selection.
 */

import { orderedSelection } from '../repository-selection.ts'
import { transitionSurfaces } from '../surfaces.ts'
import type { PanelEffect, TransitionResult } from './effects.ts'
import type { PanelEvent } from './events.ts'
import { draftText, isSelectedRepository, targetRepository } from './helpers.ts'
import { canStartWrite } from './selectors.ts'
import type { PanelState, WorkspaceRepositoryStatus } from './state.ts'

type WorkspaceEvent = Extract<PanelEvent, { type: `workspace/${string}` }>

/** Initial status entry of a non-active selected repository. */
function initialWorkspaceEntry(repoKey: string, repoId: string | null): WorkspaceRepositoryStatus {
  return {
    repoKey,
    repoId,
    status: null,
    loading: true,
    failure: null,
    requestId: 0,
    inFlight: false,
    queued: false,
  }
}

/** Entry seeded from the status of a repository that just became non-active. */
function seededWorkspaceEntry(
  repoKey: string,
  repoId: string | null,
  before: PanelState,
): WorkspaceRepositoryStatus {
  const activeStatus = before.status
  if (activeStatus.status === null && activeStatus.failure === null) {
    return initialWorkspaceEntry(repoKey, repoId)
  }
  return {
    repoKey,
    repoId,
    status: activeStatus.status,
    loading: false,
    failure: activeStatus.failure,
    requestId: activeStatus.requestId,
    inFlight: false,
    queued: false,
  }
}

/**
 * Reconcile the non-active Workspace entries with the selected repositories.
 * The active repository keeps using the ordinary status slice; entries exist
 * only for selected repositories other than the active one. Newly selected
 * entries start one status read and removed entries cancel theirs.
 * @param before - state before the transition ran.
 * @param result - transition result to extend.
 * @returns the result with reconciled Workspace state and its read effects.
 */
export function reconcileWorkspace(before: PanelState, result: TransitionResult): TransitionResult {
  const state = result.state
  const activeKey = state.repository.key
  const order = state.discovery.repositories.map((entry) => entry.root)
  const desired = orderedSelection(
    order,
    state.discovery.selectedKeys.filter((key) => key !== activeKey),
  )
  const desiredSet = new Set(desired)
  const existing = state.workspace.entries
  const nextEntries: Record<string, WorkspaceRepositoryStatus> = {}
  let entriesChanged = false
  const readEffects: PanelEffect[] = []
  const cancelKeys: string[] = []

  for (const key of Object.keys(existing)) {
    if (desiredSet.has(key)) continue
    cancelKeys.push(key)
    entriesChanged = true
  }
  for (const key of desired) {
    const repoId = state.discovery.repositories.find((entry) => entry.root === key)?.repoId ?? null
    const current = existing[key]
    if (current === undefined) {
      const entry =
        before.repository.key === key && before.repository.key !== activeKey
          ? seededWorkspaceEntry(key, repoId, before)
          : initialWorkspaceEntry(key, repoId)
      nextEntries[key] = entry
      entriesChanged = true
      if (entry.loading) {
        readEffects.push({ type: 'read-workspace-status', repoKey: key })
      }
      continue
    }
    if (current.repoId !== repoId) {
      nextEntries[key] = { ...current, repoId }
      entriesChanged = true
    } else {
      nextEntries[key] = current
    }
  }

  let menuKey = state.workspace.commitMenuKey
  if (state.surfaces.menu !== 'commit') menuKey = null
  else if (
    menuKey !== null &&
    menuKey !== activeKey &&
    !state.discovery.selectedKeys.includes(menuKey)
  ) {
    menuKey = null
  }
  const menuChanged = menuKey !== state.workspace.commitMenuKey
  const activeSuggestion = state.suggestion.active
  const suggestionTargetSelected =
    activeSuggestion === null ||
    activeSuggestion.repoKey === activeKey ||
    (state.discovery.selectedKeys.includes(activeSuggestion.repoKey) &&
      state.discovery.repositories.some((entry) => entry.root === activeSuggestion.repoKey))
  const suggestionCleared = activeSuggestion !== null && !suggestionTargetSelected
  if (!entriesChanged && !menuChanged && !suggestionCleared) return result

  const extraEffects: PanelEffect[] = []
  if (cancelKeys.length > 0) {
    extraEffects.push({ type: 'cancel-workspace-status', repoKeys: cancelKeys })
  }
  extraEffects.push(...readEffects)
  if (suggestionCleared && activeSuggestion !== null) {
    extraEffects.push({ type: 'abort-suggestion', requestId: activeSuggestion.requestId })
  }
  const effects = extraEffects.length > 0 ? [...result.effects, ...extraEffects] : result.effects
  const suggestion = suggestionCleared ? { ...state.suggestion, active: null } : state.suggestion
  return {
    state: {
      ...state,
      suggestion,
      workspace: {
        entries: entriesChanged ? nextEntries : state.workspace.entries,
        commitMenuKey: menuKey,
      },
    },
    effects,
  }
}

/**
 * Apply one workspace status or commit-menu event.
 * @param state - current panel state.
 * @param event - workspace event.
 * @returns next state and effects.
 */
export function transitionWorkspace(state: PanelState, event: WorkspaceEvent): TransitionResult {
  switch (event.type) {
    case 'workspace/status-load-started': {
      if (event.repoKey === state.repository.key) return { state, effects: [] }
      const entry = state.workspace.entries[event.repoKey]
      if (entry === undefined) return { state, effects: [] }
      return {
        state: {
          ...state,
          workspace: {
            ...state.workspace,
            entries: {
              ...state.workspace.entries,
              [event.repoKey]: {
                ...entry,
                requestId: entry.requestId + 1,
                loading: event.silent ? entry.loading : true,
                inFlight: true,
                queued: false,
              },
            },
          },
        },
        effects: [],
      }
    }
    case 'workspace/status-queued': {
      const entry = state.workspace.entries[event.repoKey]
      if (entry === undefined || entry.requestId !== event.requestId || entry.queued) {
        return { state, effects: [] }
      }
      return {
        state: {
          ...state,
          workspace: {
            ...state.workspace,
            entries: {
              ...state.workspace.entries,
              [event.repoKey]: { ...entry, queued: true },
            },
          },
        },
        effects: [],
      }
    }
    case 'workspace/status-loaded': {
      const entry = state.workspace.entries[event.repoKey]
      if (entry === undefined || entry.requestId !== event.requestId) {
        return { state, effects: [] }
      }
      return {
        state: {
          ...state,
          workspace: {
            ...state.workspace,
            entries: {
              ...state.workspace.entries,
              [event.repoKey]: {
                ...entry,
                status: event.status,
                failure: null,
                queued: false,
                loading: event.done ? false : entry.loading,
                inFlight: !event.done,
              },
            },
          },
        },
        effects: [],
      }
    }
    case 'workspace/status-load-failed': {
      const entry = state.workspace.entries[event.repoKey]
      if (entry === undefined || entry.requestId !== event.requestId) {
        return { state, effects: [] }
      }
      return {
        state: {
          ...state,
          workspace: {
            ...state.workspace,
            entries: {
              ...state.workspace.entries,
              [event.repoKey]: {
                ...entry,
                failure: event.failure,
                queued: false,
                loading: event.done ? false : entry.loading,
                inFlight: !event.done,
              },
            },
          },
        },
        effects: [],
      }
    }
    case 'workspace/status-finished': {
      const entry = state.workspace.entries[event.repoKey]
      if (
        entry === undefined ||
        entry.requestId !== event.requestId ||
        (!entry.inFlight && !entry.loading && !entry.queued)
      ) {
        return { state, effects: [] }
      }
      return {
        state: {
          ...state,
          workspace: {
            ...state.workspace,
            entries: {
              ...state.workspace.entries,
              [event.repoKey]: {
                ...entry,
                loading: false,
                inFlight: false,
                queued: false,
              },
            },
          },
        },
        effects: [],
      }
    }
    case 'workspace/commit-menu-toggled': {
      if (!canStartWrite(state) || !isSelectedRepository(state, event.repoKey)) {
        return { state, effects: [] }
      }
      const target = targetRepository(state, event.repoKey)
      if (target === null) return { state, effects: [] }
      if (state.surfaces.menu === 'commit') {
        const owner = state.workspace.commitMenuKey ?? state.repository.key
        if (owner === event.repoKey) {
          const surfaces = transitionSurfaces(state.surfaces, {
            type: 'close-menu',
            menu: 'commit',
          })
          return {
            state: {
              ...state,
              surfaces,
              workspace: { ...state.workspace, commitMenuKey: null },
            },
            effects: [],
          }
        }
        if (draftText(state, event.repoKey).trim() === '') return { state, effects: [] }
        return {
          state: {
            ...state,
            workspace: { ...state.workspace, commitMenuKey: event.repoKey },
          },
          effects: [],
        }
      }
      if (draftText(state, event.repoKey).trim() === '') return { state, effects: [] }
      const surfaces = transitionSurfaces(state.surfaces, {
        type: 'toggle-menu',
        menu: 'commit',
      })
      if (surfaces.menu !== 'commit') return { state, effects: [] }
      return {
        state: {
          ...state,
          surfaces,
          workspace: { ...state.workspace, commitMenuKey: event.repoKey },
        },
        effects: [],
      }
    }
  }
}
