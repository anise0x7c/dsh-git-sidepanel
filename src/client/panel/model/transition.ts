/**
 * Panel transition orchestration: routes each event to its slice module and
 * reconciles the cross-slice effects every transition can imply.
 */

import { transitionBranches } from './branches.ts'
import { transitionChangeView } from './change-view.ts'
import { transitionChanges } from './changes.ts'
import { reconcileCommitDetails, transitionDetails } from './details.ts'
import { transitionDiscovery } from './discovery.ts'
import type { TransitionResult } from './effects.ts'
import type { PanelEvent } from './events.ts'
import { transitionExpansion } from './expansion.ts'
import type { CoreTransition } from './helpers.ts'
import { transitionHistory } from './history.ts'
import { transitionLive } from './live.ts'
import { reconcileOutputPolling, transitionOutput } from './output.ts'
import { transitionRemote } from './remote.ts'
import { transitionRepository } from './repository.ts'
import {
  reconcileRepositorySyncTriggers,
  reconcileSelectedRepositorySync,
  transitionRepositorySync,
} from './repository-sync.ts'
import { transitionScm } from './scm.ts'
import {
  cancelScmListsRound,
  isScmMenuOpen,
  readScmListsEffect,
  scmListsIdentityChanged,
  transitionScmLists,
} from './scmlists.ts'
import type { PanelState } from './state.ts'
import { transitionStatus } from './status.ts'
import { transitionSuggestion } from './suggestion.ts'
import { transitionSurfacesEvent } from './surfaces.ts'
import { reconcileWorkspace, transitionWorkspace } from './workspace.ts'
import { transitionWrite } from './write.ts'

/**
 * Apply one event to the panel state.
 * @param state - current state.
 * @param event - event to apply.
 * @returns next state and the effects it requests.
 */
function transitionCore(state: PanelState, event: PanelEvent): TransitionResult {
  const core: CoreTransition = transitionCore
  switch (event.type) {
    case 'repository/changed':
      return transitionRepository(state, event)
    case 'repository-sync/visibility-set':
    case 'repository-sync/loaded':
    case 'repository-sync/load-failed':
    case 'repository-sync/load-finished':
      return transitionRepositorySync(state, event)
    case 'workspace/status-load-started':
    case 'workspace/status-queued':
    case 'workspace/status-loaded':
    case 'workspace/status-load-failed':
    case 'workspace/status-finished':
    case 'workspace/commit-menu-toggled':
      return transitionWorkspace(state, event)
    case 'surfaces/event':
      return transitionSurfacesEvent(state, event)
    case 'changes/message-set':
    case 'changes/failure-set':
    case 'changes/confirm-requested':
    case 'changes/reference-requested':
    case 'changes/reference-field-set':
    case 'changes/reference-close-requested':
    case 'changes/reference-submit-requested':
    case 'changes/checkout-detached-requested':
    case 'changes/show-output-requested':
    case 'changes/stage-requested':
    case 'changes/unstage-requested':
    case 'changes/resolve-conflict-requested':
    case 'changes/ignore-requested':
    case 'changes/commit-requested':
    case 'changes/confirm-accepted':
      return transitionChanges(state, event)
    case 'changes/operation-start':
    case 'changes/write-failed':
    case 'changes/operation-finished':
    case 'changes/write-succeeded':
    case 'changes/write-followup-succeeded':
    case 'changes/write-followup-failed':
      return transitionWrite(state, event, core)
    case 'changes/suggestion-requested':
    case 'changes/suggestion-invalidated':
    case 'changes/suggestion-succeeded':
    case 'changes/suggestion-failed':
    case 'changes/message-undo-requested':
      return transitionSuggestion(state, event)
    case 'expansion/open-requested':
    case 'expansion/close-requested':
    case 'expansion/retry-requested':
    case 'expansion/clear':
    case 'expansion/load-succeeded':
    case 'expansion/load-failed':
      return transitionExpansion(state, event)
    case 'branches/load-started':
    case 'branches/loaded':
    case 'branches/load-failed':
    case 'branches/load-finished':
    case 'branches/reset':
    case 'branches/checkout-requested':
    case 'branches/picker-checkout-requested':
      return transitionBranches(state, event)
    case 'scmLists/load-started':
    case 'scmLists/reload-requested':
    case 'scmLists/branches-loaded':
    case 'scmLists/branches-failed':
    case 'scmLists/branches-finished':
    case 'scmLists/loaded':
    case 'scmLists/failed':
    case 'scmLists/finished':
      return transitionScmLists(state, event)
    case 'changeView/folder-toggled':
    case 'changeView/folders-reset':
      return transitionChangeView(state, event)
    case 'discovery/load-started':
    case 'discovery/load-succeeded':
    case 'discovery/load-failed':
    case 'discovery/load-cancelled':
    case 'discovery/select-requested':
    case 'discovery/selection-requested':
      return transitionDiscovery(state, event, core)
    case 'status/load-started':
    case 'status/queued':
    case 'status/loaded':
    case 'status/load-failed':
    case 'status/finished':
    case 'status/failure-set':
      return transitionStatus(state, event)
    case 'history/graph-started':
    case 'history/graph-loaded':
    case 'history/graph-failed':
    case 'history/references-started':
    case 'history/references-loaded':
    case 'history/more-requested':
    case 'history/more-loaded':
    case 'history/more-failed':
    case 'history/cleared':
      return transitionHistory(state, event)
    case 'commit-details/loaded':
    case 'commit-details/failed':
    case 'commit-details/retry-requested':
    case 'commit-details/folder-toggled':
      return transitionDetails(state, event)
    case 'output/visibility-set':
    case 'output/refresh-requested':
    case 'output/poll-tick':
    case 'output/loaded':
    case 'output/load-failed':
    case 'output/load-cancelled':
    case 'output/clear-requested':
    case 'output/cleared':
    case 'output/clear-failed':
      return transitionOutput(state, event)
    case 'scm/clone-url-set':
    case 'scm/clone-path-set':
    case 'scm/init-set':
    case 'scm/name-set':
    case 'scm/tag-set':
    case 'scm/ref-set':
    case 'scm/close-requested':
    case 'scm/submit-requested':
    case 'scm/command-requested':
      return transitionScm(state, event, core)
    case 'remote/read-requested':
    case 'remote/load-started':
    case 'remote/loaded':
    case 'remote/load-failed':
    case 'remote/load-finished':
    case 'remote/field-set':
    case 'remote/add-requested':
    case 'remote/remove-requested':
    case 'remote/publish-requested':
    case 'remote/close-requested':
    case 'remote/submit-requested':
    case 'remote/command-requested':
      return transitionRemote(state, event)
    case 'live/subscribe-started':
    case 'live/subscribe-succeeded':
    case 'live/subscribe-failed':
    case 'live/poll-started':
    case 'live/poll-succeeded':
    case 'live/poll-failed':
    case 'live/poll-finished':
    case 'live/suspended':
      return transitionLive(state, event)
    default:
      return event
  }
}

/**
 * Apply one event, drop a pending remote read-then-act request whenever the
 * surfaces no longer own its intent token, remember the selected repository's
 * live sync state, drive the row sync-state lifecycle from the visible list,
 * and drive the Source Control menu lazy-list lifecycle from the menu open edge
 * and the repository identity.
 * @param state - current panel state.
 * @param event - event to apply.
 * @returns next state and the effects it requests.
 */
export function transitionPanel(state: PanelState, event: PanelEvent): TransitionResult {
  let result = transitionCore(state, event)
  if (result.state !== state) {
    const pending = result.state.remote.pending
    if (pending !== null && result.state.surfaces.remoteIntent !== pending.token) {
      result = {
        ...result,
        state: {
          ...result.state,
          remote: { ...result.state.remote, pending: null },
        },
      }
    }
    const reconciled = reconcileSelectedRepositorySync(result.state)
    if (reconciled !== result.state) result = { ...result, state: reconciled }
    result = reconcileRepositorySyncTriggers(state, result)
  }
  result = reconcileCommitDetails(state, event, result)
  result = reconcileOutputPolling(result)
  result = reconcileWorkspace(state, result)

  const wasOpen = isScmMenuOpen(state.surfaces.menu)
  const isOpen = isScmMenuOpen(result.state.surfaces.menu)
  if (wasOpen && !isOpen) {
    const cancelled = cancelScmListsRound(result.state)
    if (cancelled !== null) {
      result = {
        state: cancelled.state,
        effects: [...result.effects, cancelled.effect],
      }
    }
  } else if (isOpen && (!wasOpen || scmListsIdentityChanged(state, result.state))) {
    result = {
      state: result.state,
      effects: [...result.effects, readScmListsEffect(result.state, wasOpen ? 'reload' : 'load')],
    }
  }
  return result
}
