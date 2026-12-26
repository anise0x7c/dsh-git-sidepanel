/**
 * The panel runtime controller: binds the panel's feature hooks once in the
 * order their lifecycles need, owns the infrastructure shared by every view
 * (store, root ref, layout, surfaces, command bus, effects and progress) and
 * returns each feature's own narrow binding for the feature providers in
 * GitPanel. No view receives this handle or a composed runtime object.
 */

import type { RefObject } from 'react'
import { useEffect, useRef, useState } from 'react'
import type { CommandBus } from '../../menu/bus.ts'
import type { Notify } from '../../toast/notify.ts'
import type { LocaleBinder, TabInfoHook, UseContextMenu } from '../../types/dsh.ts'
import type { ChangePreferenceSource } from '../change-preference.ts'
import { type PanelRefs, usePanelRefs } from '../menu.ts'
import type {
  PanelMenuBinding,
  PanelPickerBinding,
  PanelSurfaceBinding,
  RepositoryReadsBinding,
} from '../panel-feature-context.tsx'
import { selectCommitMenuMessage, selectWorkspaceLoading } from '../panel-model.ts'
import { createPanelRuntime } from '../panel-runtime.ts'
import type { PanelStore } from '../panel-store.ts'
import type { ViewPreferenceSource } from '../view-preference.ts'
import type { BranchesState } from './useBranches.ts'
import { useBranches } from './useBranches.ts'
import type { ChangeActionsState } from './useChangeActions.ts'
import { useChangeActions } from './useChangeActions.ts'
import type { ChangeViewState } from './useChangeView.ts'
import { useChangeView } from './useChangeView.ts'
import type { CommitActionMenuState } from './useCommitActionMenu.ts'
import { useCommitActionMenu } from './useCommitActionMenu.ts'
import type { CommitDetailsState } from './useCommitDetails.ts'
import { useCommitDetails } from './useCommitDetails.ts'
import type { CommitExpansionState } from './useCommitExpansion.ts'
import { useCommitExpansion } from './useCommitExpansion.ts'
import type { CommitMenuActionsState } from './useCommitMenuActions.ts'
import { useCommitMenuActions } from './useCommitMenuActions.ts'
import { useOutputChannels } from './useOutputChannels.ts'
import type { OutputLogState } from './useOutputLog.ts'
import { usePanelCommands } from './usePanelCommands.ts'
import type { PanelDiffActions } from './usePanelDiffTabs.ts'
import { usePanelDiffTabs } from './usePanelDiffTabs.ts'
import { usePanelEffects } from './usePanelEffects.ts'
import type { PanelLayoutState } from './usePanelLayout.ts'
import { usePanelLayout } from './usePanelLayout.ts'
import { usePanelRefresh } from './usePanelRefresh.ts'
import { usePanelSelector as useStoreSelector } from './usePanelStore.ts'
import type { PanelSurfaceControls } from './usePanelSurfaces.ts'
import { usePanelSurfaces } from './usePanelSurfaces.ts'
import type { RemoteActionsState } from './useRemoteActions.ts'
import { useRemoteActions } from './useRemoteActions.ts'
import { useRepositoryReads } from './useRepositoryReads.ts'
import type { RepositoryRowsState } from './useRepositoryRows.ts'
import { useRepositoryRows } from './useRepositoryRows.ts'
import { useRepositoryViewData, useWorkspaceRepositoryViews } from './useRepositoryView.ts'
import type { ScmActionsState } from './useScmActions.ts'
import { useScmActions } from './useScmActions.ts'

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
  /** Plugin-owned menu command bus the panel subscribes to. */
  readonly commands: CommandBus
  /** Profile record of change view and order. */
  readonly changePreference: ChangePreferenceSource
  /** Profile record of the three partition visibility flags. */
  readonly viewPreference: ViewPreferenceSource
}

/** Store, root ref, infrastructure results and per-feature bindings. */
export interface PanelRuntimeHandle {
  /** Panel store the Provider gives to the views. */
  readonly store: PanelStore
  /** Panel root element ref. */
  readonly root: RefObject<HTMLDivElement | null>
  /** Whether the progress indicator should be visible now. */
  readonly progress: boolean
  /** Layout local state: open sections, split ratio, views and graph pane. */
  readonly layout: PanelLayoutState
  /** Change view, sort and collapsed folders. */
  readonly changeView: ChangeViewState
  /** Narrow surface dispatch and confirmation binding. */
  readonly surface: PanelSurfaceBinding
  /** The panel's refresh command. */
  readonly refresh: () => void
  /** Toolbar picker trigger and close binding. */
  readonly picker: PanelPickerBinding
  /** Repository read callbacks views invoke. */
  readonly repositoryReads: RepositoryReadsBinding
  /** Host menu wiring views use. */
  readonly menu: PanelMenuBinding
  /** Change actions, draft and suggestion controls. */
  readonly actions: ChangeActionsState
  /** Commit action menu dismissal refs. */
  readonly commitMenu: CommitActionMenuState
  /** Branch picker state and handlers. */
  readonly branches: BranchesState
  /** Commit reference forms and mutations. */
  readonly references: CommitMenuActionsState
  /** Remote menu, branch commands and forms. */
  readonly remote: RemoteActionsState
  /** Active output channel's cache and controls. */
  readonly output: OutputLogState
  /** Selected commit's details state and controls. */
  readonly details: CommitDetailsState
  /** Expanded commit state and controls. */
  readonly expansion: CommitExpansionState
  /** Diff-tab openers. */
  readonly diff: PanelDiffActions
  /** Source Control menu lists, form and command entry point. */
  readonly scm: ScmActionsState
  /** Repository-row menu controls and adaptive sync actions. */
  readonly rows: RepositoryRowsState
}

/**
 * Compose the panel's feature bindings once for one mounted panel.
 * @param options - Session identity, locale, slot hooks, commands and profile sources.
 * @returns the store, shared infrastructure results and narrow feature bindings.
 */
export function usePanelRuntime(options: UsePanelRuntimeOptions): PanelRuntimeHandle {
  const {
    sessionId,
    t,
    useTabInfo,
    useContextMenu,
    notify,
    commands,
    changePreference,
    viewPreference,
  } = options
  const tab = useTabInfo().tab
  const visible = tab.visible !== false
  const root = useRef<HTMLDivElement | null>(null)
  const refs: PanelRefs = usePanelRefs()
  const [runtime] = useState(() => createPanelRuntime())
  const store = runtime.store
  useEffect(() => {
    runtime.activate()
    return () => runtime.dispose()
  }, [runtime])
  useEffect(() => {
    store.dispatch({ type: 'output/visibility-set', visible })
  }, [store, visible])
  const layout = usePanelLayout({ source: viewPreference, notify, t })
  const { graphPane, views } = layout
  const surfaces: PanelSurfaceControls = usePanelSurfaces(store, refs, visible, views)
  const { state, dispatch } = surfaces
  const { menu, prompt, card, channel } = state
  const closePicker = (): void => {
    dispatch({ type: 'close-prompt', kind: 'picker' })
    queueMicrotask(() => refs.pickerTrigger.current?.focus())
  }
  const changeView = useChangeView(changePreference, store)
  const repository = useRepositoryReads({
    sessionId,
    store,
    runtime: runtime.reads,
    useContextMenu,
    visible,
    graphPane,
    notify,
    t,
  })
  const repoView = useRepositoryViewData(changeView.sort, store)
  const workspaceRepositories = useWorkspaceRepositoryViews(changeView.sort, store)
  const repo = repoView.repo
  const repositoryKey = repository.repositories.selectedRepositoryKey
  const repoId = repository.repositories.selectedRepoId

  const actions = useChangeActions({ store, runtime, t })
  const branches = useBranches({
    repoId,
    store,
    runtime,
    selectRepository: repository.repositories.select,
  })
  const references = useCommitMenuActions({
    refs,
    store,
    runtime,
    prompt: prompt?.kind === 'reference' ? prompt.value : null,
  })
  const remote = useRemoteActions({
    store,
    runtime,
    refs,
    closeMenu: surfaces.remote.closeMenu,
  })
  const commitMenuMessage = useStoreSelector(store, selectCommitMenuMessage)
  const commitMenu = useCommitActionMenu({
    enabled: actions.busy === null && commitMenuMessage.trim() !== '',
    open: menu === 'commit',
    closeMenu: surfaces.commit.closeMenu,
  })

  const isOutput = card?.kind === 'output'
  const output = useOutputChannels({
    store,
    visible,
    active: isOutput,
    channel,
  }).current
  const selected = card?.kind === 'details' ? card : null
  const details = useCommitDetails({
    store,
    runtime,
    selection: selected,
  })
  const expansion = useCommitExpansion({ store })
  const diff = usePanelDiffTabs(tab.actions, repoId ?? '', repositoryKey, repoView.repoRoot)

  const scmMenuKind = menu === 'workspace' || menu === 'repository' ? menu : null
  const scm = useScmActions({
    store,
    runtime,
    refs,
    onOpenChange: (open) => {
      if (!open) {
        if (scmMenuKind !== null) dispatch({ type: 'close-menu', menu: scmMenuKind })
        return
      }
      if (scmMenuKind !== 'workspace') dispatch({ type: 'toggle-menu', menu: 'workspace' })
    },
    requestCommit: actions.requestCommit,
    captureConfirm: surfaces.confirm.capture,
    onShowStash: (entry) =>
      dispatch({
        type: 'show-details',
        commit: {
          oid: entry.oid,
          shortOid: entry.oid.slice(0, 7),
          author: entry.author,
          authoredAt: entry.authoredAt,
          refs: '',
          parents: [],
          subject: entry.message,
        },
      }),
    onView: changeView.setView,
    onSort: changeView.setSort,
    remote: {
      publish: remote.branch.publish,
      openAddRemote: remote.form.openAddRemote,
      openRemoveRemote: remote.form.openRemoveRemote,
    },
  })
  const rows = useRepositoryRows({
    repo,
    repoId,
    repositoriesVisible: views.repositories,
    menu,
    busy: actions.busy !== null,
    promptOpen: prompt !== null,
    loadFailed: repository.status.loadFailure !== null,
    selectRepository: repository.repositories.select,
    selectRepositories: repository.repositories.selectMany,
    runSync: remote.branch.sync,
    runPublish: remote.branch.publish,
    dispatch,
    store,
  })

  const repositoryReads: RepositoryReadsBinding = {
    reloadRepositories: repository.repositories.reload,
    loadStatus: repository.status.loadStatus,
    reloadHistory: repository.reloadHistory,
    loadMoreHistory: repository.history.loadMore,
    reloadWorkspaceStatus: (repoKey, options) => runtime.reads.workspace.load(repoKey, options),
  }
  const workspaceLoading = useStoreSelector(store, selectWorkspaceLoading)

  const refresh = usePanelRefresh({
    clearActionFailure: () => actions.setActionFailure(null),
    reloadRepositories: () => repository.repositories.reload(),
    reloadStatus: () => repository.status.loadStatus({ silent: true }),
    reloadWorkspaceStatuses: repository.reloadWorkspaceStatuses,
    reloadHistory: repository.reloadHistory,
    retryDetails: details.retryCommit,
    refreshOutput: output.refresh,
    card,
  })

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
      hasStatus: repository.status.status !== null,
      statusFailure: repository.status.loadFailure,
      actionFailure: actions.actionFailure,
      historyFailure: repository.history.graphFailure,
      detailsFailure: details.failure,
      retryStatus: () => {
        repository.status.setLoadFailure(null)
        void repository.status.loadStatus()
      },
      retryHistory: () => {
        void repository.reloadHistory()
      },
      retryDetails: details.retryCommit,
    },
    progressActive:
      repository.status.loading ||
      repository.history.graphLoading ||
      repository.history.moreLoading ||
      actions.suggestion.suggesting ||
      actions.busy !== null ||
      repository.repositories.loading ||
      workspaceLoading,
  })

  usePanelCommands({
    sessionId,
    t,
    notify,
    commands,
    store,
    panelId: repository.panelId,
    repo,
    historyGraph: repository.history.graph,
    files: repoView.files,
    stagedFiles: repoView.groups.stagedRows,
    changedFiles: repoView.groups.changedRows,
    mergeFiles: repoView.groups.mergeRows,
    refreshAll: refresh,
    stage: actions.stage,
    unstage: actions.unstage,
    resolveConflict: actions.resolveConflict,
    ignore: actions.ignore,
    checkout: branches.checkout,
    checkoutDetached: references.checkoutDetached,
    createBranch: references.createBranch,
    createTag: references.createTag,
    deleteBranch: references.deleteBranch,
    showDetails: (commit) => dispatch({ type: 'show-details', commit }),
    setConfirm: surfaces.confirm.open,
    openDiff: (entry, mode, repoKey) => {
      if (repoKey === undefined) {
        diff.openDiff(entry, mode)
        return
      }
      const view = workspaceRepositories.find((candidate) => candidate.key === repoKey)
      if (view === undefined || view.repoId === null) return
      diff.openDiffFor(entry, mode, {
        repoId: view.repoId,
        repositoryKey: view.key,
        root: view.root,
      })
    },
    repositoryEntries: (repoKey) => {
      const view = workspaceRepositories.find((candidate) => candidate.key === repoKey)
      if (view === undefined) return null
      return {
        repo: view.repo,
        files: view.files,
        stagedFiles: view.groups.stagedRows,
        changedFiles: view.groups.changedRows,
        mergeFiles: view.groups.mergeRows,
      }
    },
  })

  return {
    store,
    root,
    progress,
    layout,
    changeView,
    surface: {
      dispatch,
      openConfirm: surfaces.confirm.open,
      closeRemoteMenu: surfaces.remote.closeMenu,
    },
    refresh,
    picker: { triggerRef: refs.pickerTrigger, closePicker },
    repositoryReads,
    menu: { panelId: repository.panelId, menuTrigger: repository.menuTrigger },
    actions,
    commitMenu,
    branches,
    references,
    remote,
    output,
    details,
    expansion,
    diff,
    scm,
    rows,
  }
}
