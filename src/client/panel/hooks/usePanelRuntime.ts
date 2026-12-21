/**
 * The panel runtime controller: binds repository, layout, surface, change-view
 * and covering-card hooks in the order the panel needs and exposes the
 * resulting state to the thin GitPanel assembly and its render views.
 */

import type { RefObject } from 'react'
import { useRef } from 'react'
import type { Notify } from '../../toast/notify.ts'
import type { LocaleBinder, TabInfoHook, UseContextMenu } from '../../types/dsh.ts'
import type { ChangePreferenceSource } from '../change-preference.ts'
import { type PanelRefs, usePanelRefs } from '../menu.ts'
import type { ViewPreferenceSource } from '../view-preference.ts'
import type { ChangeViewState } from './useChangeView.ts'
import { useChangeView } from './useChangeView.ts'
import type { PanelCardsState } from './usePanelCards.ts'
import { usePanelCards } from './usePanelCards.ts'
import { usePanelEffects } from './usePanelEffects.ts'
import type { PanelLayoutState } from './usePanelLayout.ts'
import { usePanelLayout } from './usePanelLayout.ts'
import type { PanelOperationsState } from './usePanelOperations.ts'
import { usePanelOperations } from './usePanelOperations.ts'
import type { PanelRepositoryState } from './usePanelRepository.ts'
import { usePanelRepository } from './usePanelRepository.ts'
import type { PanelSurfaceControls } from './usePanelSurfaces.ts'
import { usePanelSurfaces } from './usePanelSurfaces.ts'

/** Inputs of {@link usePanelRuntime}. */
export interface UsePanelRuntimeOptions {
  /** Session the panel is bound to. */
  readonly sessionId: string
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Host slot hook supplying tab visibility and actions. */
  readonly useTabInfo: TabInfoHook
  /** Host context-menu hook, when available. */
  readonly useContextMenu?: UseContextMenu
  /** Host Toast delivery. */
  readonly notify: Notify
  /** Profile record of change view and order. */
  readonly changePreference: ChangePreferenceSource
  /** Profile record of the three partition visibility flags. */
  readonly viewPreference: ViewPreferenceSource
}

/** State and controllers composed for one mounted panel. */
export interface PanelRuntimeState {
  /** Panel root element ref. */
  readonly root: RefObject<HTMLDivElement | null>
  /** Shared panel refs. */
  readonly refs: PanelRefs
  /** Layout state: open sections, split ratio, views and graph pane. */
  readonly layout: PanelLayoutState
  /** Surface state and grouped controls. */
  readonly surfaces: PanelSurfaceControls
  /** Change view, sort and collapsed folders. */
  readonly changeView: ChangeViewState
  /** Repository discovery, status, history and derived rows. */
  readonly repository: PanelRepositoryState
  /** Change, branch, reference, remote and commit-menu controllers. */
  readonly operations: PanelOperationsState
  /** Output, details, expansion and diff controllers. */
  readonly cards: PanelCardsState
  /** Close the picker prompt and restore its trigger focus. */
  readonly closePicker: () => void
  /** Whether the progress indicator should be visible now. */
  readonly progress: boolean
}

/**
 * Compose the panel runtime hooks for one render.
 * @param options - Session identity, locale, slot hooks and profile sources.
 * @returns the composed runtime state.
 */
export function usePanelRuntime(options: UsePanelRuntimeOptions): PanelRuntimeState {
  const { sessionId, t, useTabInfo, useContextMenu, notify, changePreference, viewPreference } =
    options
  const tab = useTabInfo().tab
  const visible = tab.visible !== false
  const root = useRef<HTMLDivElement | null>(null)
  const refs = usePanelRefs()
  const layout = usePanelLayout({ source: viewPreference, notify, t })
  const { graphPane, views } = layout
  const surfaces = usePanelSurfaces(refs, visible, views)
  const { state, dispatch } = surfaces
  const { menu, prompt, card, channel } = state
  const pickerOpen = prompt?.kind === 'picker'
  const closePicker = (): void => {
    dispatch({ type: 'close-prompt', kind: 'picker' })
    queueMicrotask(() => refs.pickerTrigger.current?.focus())
  }
  const changeView = useChangeView(changePreference)
  const repository = usePanelRepository({
    sessionId,
    useContextMenu,
    visible,
    refs,
    graphPane,
    sort: changeView.sort,
    notify,
    t,
    onRepositoryChanged: () => {
      dispatch({ type: 'reset' })
      operations.actions.setActionFailure(null)
      cards.expansion.reset()
      operations.branch.resetBranches()
      changeView.resetFolders()
    },
  })
  const {
    statusState,
    history,
    reloadHistory,
    repo,
    repoRoot,
    files,
    groups,
    repositories,
    sessionCall,
  } = repository
  const { call, status, loading, loadFailure, setLoadFailure, loadStatus } = statusState
  const { stagedRows } = groups
  const operations = usePanelOperations({
    call,
    sessionCall,
    repositoryKey: repositories.selectedRepositoryKey,
    repoId: repositories.selectedRepoId,
    t,
    refs,
    repo,
    files,
    stagedFiles: stagedRows,
    loadStatus,
    loadGraph: reloadHistory,
    notify,
    menu,
    pickerOpen,
    closePicker,
    selectRepository: repositories.select,
    surfaces,
  })
  const { actions } = operations
  const { busy } = actions
  const isOutput = card?.kind === 'output'
  const selected = card?.kind === 'details' ? card : null
  const cards = usePanelCards({
    call,
    sessionCall,
    refs,
    repositoryKey: repositories.selectedRepositoryKey,
    repoId: repositories.selectedRepoId,
    repoRoot,
    visible,
    outputActive: isOutput,
    channel,
    selection: selected,
    tabActions: tab.actions,
  })
  const { details } = cards
  const progress = usePanelEffects({
    visible,
    root,
    card,
    obstructed: menu !== null || prompt !== null,
    onCloseCard: () => {
      if (card !== null) dispatch({ type: 'close-card', kind: card.kind })
    },
    feedback: {
      t,
      notify,
      hasStatus: status !== null,
      statusFailure: loadFailure,
      actionFailure: actions.actionFailure,
      historyFailure: history.graphFailure,
      detailsFailure: details.failure,
      retryStatus: () => {
        setLoadFailure(null)
        void loadStatus()
      },
      retryHistory: () => {
        void reloadHistory()
      },
      retryDetails: details.retryCommit,
    },
    progressActive:
      loading ||
      history.graphLoading ||
      history.moreLoading ||
      busy !== null ||
      repositories.loading,
  })
  return {
    root,
    refs,
    layout,
    surfaces,
    changeView,
    repository,
    operations,
    cards,
    closePicker,
    progress,
  }
}
