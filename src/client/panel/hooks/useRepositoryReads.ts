/**
 * Repository read bindings for one panel: one Session-addressed menu wiring,
 * discovery, status, history and live-watch lifecycles, plus the graph scroll
 * reset a history reload performs. The read runtime owns requests, queues,
 * AbortControllers and scope checks; this hook binds the browser lifecycle once
 * for the panel and exposes the resulting controllers to the root composition.
 */

import type { RefObject } from 'react'
import { useCallback, useEffect, useLayoutEffect } from 'react'
import { POLL_INTERVAL_MS } from '../../constants.ts'
import type { MenuTriggerFactory } from '../../menu/trigger.ts'
import type { Notify } from '../../toast/notify.ts'
import type { LocaleBinder, UseContextMenu } from '../../types/dsh.ts'
import { usePanelMenu } from '../menu.ts'
import type { PanelReadRuntime } from '../panel-read-runtime.ts'
import type { PanelStore } from '../panel-store.ts'
import type { HistoryState } from './useHistory.ts'
import { useHistory } from './useHistory.ts'
import { useLiveUpdates } from './useLiveUpdates.ts'
import type { RepoStatusState } from './useRepoStatus.ts'
import { useRepoStatus } from './useRepoStatus.ts'
import type { RepositoryDiscoveryState } from './useRepositoryDiscovery.ts'
import { useRepositoryDiscovery } from './useRepositoryDiscovery.ts'

/** Inputs of {@link useRepositoryReads}. */
export interface UseRepositoryReadsOptions {
  /** Session the panel is bound to. */
  readonly sessionId: string
  /** Panel store holding the selected repository identity and read slices. */
  readonly store: PanelStore
  /** Read runtime services owning requests and scope checks. */
  readonly runtime: PanelReadRuntime
  /** Host context-menu trigger hook; undefined when menus are unavailable. */
  readonly useContextMenu: UseContextMenu | undefined
  /** Whether the tab is visible. */
  readonly visible: boolean
  /** Graph pane whose scroll position a history refresh resets. */
  readonly graphPane: RefObject<HTMLDivElement | null>
  /** Native Toast delivery for repository fallback notices. */
  readonly notify: Notify
  /** Locale binder. */
  readonly t: LocaleBinder
}

/** Repository read controllers bound once for one mounted panel. */
export interface RepositoryReadsState {
  /** Per-panel id used to scope menu commands and live subscriptions. */
  readonly panelId: string
  /** Host context-menu trigger binding, or null when menus are unavailable. */
  readonly menuTrigger: MenuTriggerFactory | null
  /** Repository list, selection and discovery lifecycle. */
  readonly repositories: RepositoryDiscoveryState
  /** Status state, its loader and the panel wiring. */
  readonly status: RepoStatusState
  /** Commit-history state and its loaders. */
  readonly history: HistoryState
  /** Reload the newest history page and return the graph pane to the top. */
  readonly reloadHistory: () => Promise<void>
  /** Refresh the status of every non-active selected repository. */
  readonly reloadWorkspaceStatuses: () => void
}

/**
 * Bind repository discovery, status, history and live updates once.
 * @param options - Session identity, visibility, store, runtime and locale.
 * @returns the read controllers the panel composition binds.
 */
export function useRepositoryReads(options: UseRepositoryReadsOptions): RepositoryReadsState {
  const { sessionId, store, runtime, useContextMenu, visible, graphPane, notify, t } = options
  const menu = usePanelMenu({ sessionId, useContextMenu })
  const { call: sessionCall, menuTrigger, panelId } = menu

  // Bind the current callers, toast delivery, locale and DOM scroll reset for
  // the runtime services before their lifecycle effects start any request.
  useLayoutEffect(() => {
    runtime.configure({
      sessionCall,
      notify,
      translate: t,
      scrollGraphTop: () => {
        if (graphPane.current !== null) graphPane.current.scrollTop = 0
      },
    })
  }, [runtime, sessionCall, notify, t, graphPane])

  const repositories = useRepositoryDiscovery({ store, runtime })
  const status = useRepoStatus({
    store,
    runtime,
    menuTrigger,
    panelId,
    visible,
  })
  const history = useHistory({ store, runtime })
  const { loadGraph } = history

  const reloadHistory = useCallback(async (): Promise<void> => {
    await loadGraph()
    if (graphPane.current !== null) graphPane.current.scrollTop = 0
  }, [loadGraph, graphPane])

  useLiveUpdates({
    store,
    runtime,
    panelId,
    visible,
  })

  const reloadWorkspaceStatuses = useCallback((): void => {
    const state = store.getState()
    for (const key of state.discovery.selectedKeys) {
      if (key === state.repository.key) continue
      if (state.workspace.entries[key] === undefined) continue
      void runtime.workspace.load(key, { silent: true })
    }
  }, [runtime, store])

  // Non-active selected repositories are not watched by the single Host watch
  // subscription, so keep their Workspace statuses fresh while the tab is visible.
  useEffect(() => {
    if (!visible) return undefined
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      const state = store.getState()
      if (state.changes.busy !== null || state.surfaces.prompt?.kind === 'confirm') return
      for (const key of state.discovery.selectedKeys) {
        if (key === state.repository.key) continue
        const entry = state.workspace.entries[key]
        if (entry === undefined || entry.inFlight) continue
        void runtime.workspace.load(key, { silent: true })
      }
    }, POLL_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [visible, runtime, store])

  return {
    panelId,
    menuTrigger,
    repositories,
    status,
    history,
    reloadHistory,
    reloadWorkspaceStatuses,
  }
}
