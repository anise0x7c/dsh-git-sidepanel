/** Compose the source-control tab for one Session. */
import * as React from 'react'
import { PROGRESS_MIN_VISIBLE_MS } from '../constants.ts'
import { sortChangeEntries } from '../git/list.ts'
import foundation from '../styles/foundation.module.css'
import type { Notify } from '../toast/notify.ts'
import type { CommitFileRow } from '../types/domain.ts'
import type { LocaleBinder, TabInfoHook, UseContextMenu } from '../types/dsh.ts'
import type { ChangePreferenceSource } from './change-preference.ts'
import type { CommitMode } from './commit-mode.ts'
import type { ConfirmState } from './confirm.ts'
import { useBranches } from './hooks/useBranches.ts'
import { useCardEscape } from './hooks/useCardEscape.ts'
import { useChangeActions } from './hooks/useChangeActions.ts'
import { useChangeView } from './hooks/useChangeView.ts'
import { useCommitActionMenu } from './hooks/useCommitActionMenu.ts'
import { useCommitDetails } from './hooks/useCommitDetails.ts'
import { useCommitExpansion } from './hooks/useCommitExpansion.ts'
import { useCommitMenuActions } from './hooks/useCommitMenuActions.ts'
import { useMenuCommands } from './hooks/useMenuCommands.ts'
import { useMinimumVisible } from './hooks/useMinimumVisible.ts'
import { useOutputChannels } from './hooks/useOutputChannels.ts'
import { usePanelDiffTabs } from './hooks/usePanelDiffTabs.ts'
import { usePanelFeedback } from './hooks/usePanelFeedback.ts'
import { pageGraphOnScroll, panelFoldState, usePanelLayout } from './hooks/usePanelLayout.ts'
import { usePanelRepository } from './hooks/usePanelRepository.ts'
import { usePanelSurfaces } from './hooks/usePanelSurfaces.ts'
import { useRemoteActions } from './hooks/useRemoteActions.ts'
import { useRepositoryRows } from './hooks/useRepositoryRows.ts'
import { createMenuTargets, usePanelRefs } from './menu.ts'
import type { ViewPreferenceSource } from './view-preference.ts'
import { CommitBox } from './views/CommitBox.tsx'
import { CommitDetails } from './views/CommitDetails.tsx'
import { GraphSection } from './views/GraphSection.tsx'
import { InitialPanelState, initialPanelPhase } from './views/InitialPanelState.tsx'
import { OutputPanel } from './views/OutputPanel.tsx'
import { PanelStage, PromptLayer } from './views/PanelLayers.tsx'
import { PanelPrompt } from './views/PanelPrompt.tsx'
import { PanelRemoteControls } from './views/PanelRemoteControls.tsx'
import { RepoHeader } from './views/RepoHeader.tsx'
import { RepositoriesSection } from './views/RepositoriesSection.tsx'
import { ScmMenuRows, ScmToolbar } from './views/ScmToolbar.tsx'
import { SplitView } from './views/SplitView.tsx'
import { WorkspaceSection } from './views/WorkspaceSection.tsx'

/** Host-provided capabilities for one tab. */
export interface GitPanelProps {
  readonly sessionId: string
  readonly t: LocaleBinder
  readonly useTabInfo: TabInfoHook
  readonly useContextMenu?: UseContextMenu
  readonly notify: Notify
  /** Profile record of the change groups' file view and display order. */
  readonly changePreference: ChangePreferenceSource
  /** Profile record of the three partition visibility flags. */
  readonly viewPreference: ViewPreferenceSource
}

/** Render and wire the Session's toolbar, split, and transient surfaces. */
export function GitPanel({
  sessionId,
  t,
  useTabInfo,
  useContextMenu,
  notify,
  changePreference,
  viewPreference,
}: GitPanelProps) {
  const tab = useTabInfo().tab
  const visible = tab.visible !== false
  const root = React.useRef<HTMLDivElement | null>(null)
  const refs = usePanelRefs()
  const layout = usePanelLayout({ source: viewPreference, notify, t })
  const { graphPane, openSections, toggleSection, views, toggleView } = layout
  const surfaces = usePanelSurfaces(refs, visible, views)
  const { state, dispatch } = surfaces
  const { menu, prompt, card, channel } = state
  const pickerOpen = prompt?.kind === 'picker'
  const closePicker = (): void => {
    dispatch({ type: 'close-prompt', kind: 'picker' })
    queueMicrotask(() => refs.pickerTrigger.current?.focus())
  }
  const changeView = useChangeView(changePreference)
  const {
    statusState,
    history,
    reloadHistory,
    repo,
    sessionDirectory,
    repoRoot,
    files,
    groups,
    changeGroups,
    clean,
    repositories,
    sessionCall,
  } = usePanelRepository({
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
      actions.setActionFailure(null)
      expansion.reset()
      branch.resetBranches()
      changeView.resetFolders()
    },
  })
  const { call, menuTrigger, panelId, status, loading, loadFailure, setLoadFailure, loadStatus } =
    statusState
  const { graph, graphLoading, graphFailure } = history
  const { mergeRows, stagedRows, changedRows } = groups
  const actions = useChangeActions({
    call,
    repoId: repositories.selectedRepoId,
    t,
    refs,
    files,
    stagedFiles: stagedRows,
    loadStatus,
    loadGraph: reloadHistory,
    notify,
    setConfirm: surfaces.setConfirm,
  })
  const { busy, message, perform, setActionFailure } = actions
  const branch = useBranches({
    call,
    sessionCall,
    t,
    refs,
    repo,
    repoId: repositories.selectedRepoId,
    perform,
    open: pickerOpen,
    closePicker,
    selectRepository: repositories.select,
  })
  const reference = useCommitMenuActions({
    call,
    t,
    refs,
    perform,
    onReferencesChanged: branch.resetBranches,
    prompt: prompt?.kind === 'reference' ? prompt.value : null,
    openPrompt: surfaces.openReference,
    closePrompt: surfaces.closeReference,
    updateDialog: surfaces.updateReference,
    isCurrentPrompt: surfaces.isCurrentReference,
  })
  const remote = useRemoteActions({
    call,
    sessionCall,
    repoId: repositories.selectedRepoId,
    t,
    refs,
    repo,
    perform,
    setActionFailure,
    menuOpen: menu === 'remote',
    closeMenu: surfaces.closeRemoteMenu,
    dialog: prompt?.kind === 'remote' ? prompt.value : null,
    openDialog: surfaces.openRemote,
    closeDialog: surfaces.closeRemote,
    updateDialog: surfaces.updateRemote,
    clearForAction: () => {
      surfaces.prepareRemote()
      setActionFailure(null)
    },
    startIntent: () => {
      setActionFailure(null)
      return surfaces.startRemoteIntent()
    },
    isCurrentIntent: surfaces.isCurrentRemoteIntent,
    finishIntent: surfaces.finishRemoteIntent,
  })
  const commitEnabled = busy === null && message.trim() !== ''
  const commitMenu = useCommitActionMenu({
    enabled: commitEnabled,
    open: menu === 'commit',
    closeMenu: surfaces.closeCommitMenu,
  })

  const isOutput = card?.kind === 'output'
  const output = useOutputChannels({
    call: sessionCall,
    refs,
    visible,
    active: isOutput,
    channel,
  }).current
  const selected = card?.kind === 'details' ? card : null
  const details = useCommitDetails({
    call,
    refs,
    repoId: repositories.selectedRepoId,
    selection: selected,
  })
  const expansion = useCommitExpansion({ call, refs, repoId: repositories.selectedRepoId })
  const { openDiff, openFileAtCommit } = usePanelDiffTabs(
    tab.actions,
    repositories.selectedRepoId ?? '',
    repoRoot,
  )

  useCardEscape({
    visible,
    root,
    cardOpen: card !== null,
    obstructed: menu !== null || prompt !== null,
    close: () => {
      if (card !== null) dispatch({ type: 'close-card', kind: card.kind })
    },
  })
  usePanelFeedback({
    t,
    notify,
    hasStatus: status !== null,
    statusFailure: loadFailure,
    actionFailure: actions.actionFailure,
    historyFailure: graphFailure,
    detailsFailure: details.failure,
    retryStatus: () => {
      setLoadFailure(null)
      void loadStatus()
    },
    retryHistory: () => {
      void reloadHistory()
    },
    retryDetails: details.retryCommit,
  })
  const progress = useMinimumVisible(
    loading || graphLoading || history.moreLoading || busy !== null || repositories.loading,
    PROGRESS_MIN_VISIBLE_MS,
  )

  const requestConfirmation = (next: ConfirmState | null): void => {
    if (refs.busy.current !== null) return
    if (next !== null) setActionFailure(null)
    surfaces.setConfirm(next)
  }
  const requestReference = (open: () => void): void => {
    if (refs.busy.current !== null) return
    setActionFailure(null)
    open()
  }
  const requestCommit = (mode: CommitMode): void => {
    if (refs.busy.current !== null || message.trim() === '') return
    dispatch({ type: 'prepare-commit' })
    setActionFailure(null)
    actions.requestCommit(mode)
  }
  const refreshAll = (): void => {
    setActionFailure(null)
    void repositories.reload()
    void loadStatus({ silent: true })
    void reloadHistory()
    if (selected !== null) details.retryCommit()
    if (isOutput) output.refresh()
  }
  useMenuCommands({
    sessionId,
    panelId,
    repo,
    busyRef: refs.busy,
    t,
    files,
    stagedFiles: stagedRows,
    changedFiles: changedRows,
    mergeFiles: mergeRows,
    refreshAll,
    stage: actions.stage,
    unstage: actions.unstage,
    ignore: actions.ignore,
    checkout: branch.checkout,
    checkoutDetached: reference.checkoutDetached,
    createBranch: (oid) => requestReference(() => reference.createBranch(oid)),
    createTag: (oid) => requestReference(() => reference.createTag(oid)),
    deleteBranch: (name) => requestReference(() => reference.deleteBranch(name)),
    viewCommit: (oid) => {
      const commit = graph?.find((candidate) => candidate.oid === oid)
      if (commit === undefined) return false
      dispatch({ type: 'show-details', commit })
      return true
    },
    setConfirm: requestConfirmation,
    notify,
    openDiff,
  })
  const scmMenuKind = menu === 'workspace' || menu === 'repository' ? menu : null
  const { scm, selectRepository, toggleRepositoryMenu, syncRepository, syncActions } =
    useRepositoryRows({
      t,
      call,
      sessionCall,
      repoId: repositories.selectedRepoId,
      repositoriesVisible: views.repositories,
      refs,
      repo,
      open: scmMenuKind !== null,
      menu,
      busy: busy !== null,
      promptOpen: prompt !== null,
      loadFailed: loadFailure !== null,
      selectRepository: repositories.select,
      repositories: repositories.repositories,
      selectedRepo: repo,
      selectedRemotes: remote.remotes,
      runSync: remote.sync,
      runPublish: remote.publish,
      dispatch,
      onOpenChange: (open) => {
        if (!open) {
          if (scmMenuKind !== null) dispatch({ type: 'close-menu', menu: scmMenuKind })
          return
        }
        if (scmMenuKind !== 'workspace') dispatch({ type: 'toggle-menu', menu: 'workspace' })
      },
      perform,
      requestCommit,
      setConfirm: requestConfirmation,
      onReferencesChanged: branch.resetBranches,
      stageAll: () => {
        void actions.stage(changedRows)
      },
      unstageAll: () => {
        void actions.unstage(stagedRows)
      },
      discardAll: () => requestConfirmation({ kind: 'discardAll', entries: changedRows }),
      onShowOutput: () => {
        setActionFailure(null)
        dispatch({ type: 'show-output' })
      },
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
        publish: remote.publish,
        openAddRemote: remote.openAddRemote,
        openRemoveRemote: remote.openRemoveRemote,
      },
      reference: {
        createBranch: (oid) => requestReference(() => reference.createBranch(oid)),
        createTag: (oid) => requestReference(() => reference.createTag(oid)),
        deleteBranch: (name) => requestReference(() => reference.deleteBranch(name)),
      },
      dialog: prompt?.kind === 'scm' ? prompt.value : null,
      openDialog: surfaces.openScm,
      closeDialog: surfaces.closeScm,
      updateDialog: surfaces.updateScm,
      onRepositoryCloned: () => {
        void repositories.reload()
      },
      onRepositoryCreated: (repoId) => {
        void repositories.reload({ prefer: repoId })
      },
    })
  const scmMenuProps = {
    t,
    busy,
    repo,
    view: changeView.view,
    sort: changeView.sort,
    counts: { staged: stagedRows.length, changed: changedRows.length },
    message,
    lists: scm.lists,
    reload: scm.reload,
    commands: scm.commands,
  }
  const targets = createMenuTargets({
    sessionId,
    panelId,
    busy,
    ...(repoRoot === undefined ? {} : { cwd: repoRoot }),
  })
  const branchLabel =
    repo === null
      ? (repositories.loading || loading) && status === null
        ? t('loading')
        : null
      : repo.detached === true
        ? t('branch.detached')
        : repo.unborn === true
          ? t('branch.unborn')
          : repo.branch
  const ahead = repo?.ahead ?? 0
  const pickerModel = {
    repositories: repositories.repositories,
    selectedRepoId: branch.picker.repoId,
    repositoryLoading: repositories.loading,
    repositoryFailure: repositories.failure,
    repositoryTruncated: repositories.truncated,
    hasRepository: branch.picker.hasRepository,
    branches: branch.branches,
    remoteBranches: branch.remoteBranches,
    branchLoading: branch.branchLoading,
    branchFailure: branch.branchFailure,
    onSelectRepository: branch.picker.chooseRepository,
    onRetryRepositories: (): void => {
      void repositories.reload()
    },
    onSelectBranch: branch.picker.chooseBranch,
    onRetryBranches: (): void => {
      void branch.loadBranches()
    },
    onClose: closePicker,
  }
  const fold = panelFoldState(openSections, changeGroups)
  const discoveryFailure =
    repositories.failure !== null &&
    repositories.repositories.length === 0 &&
    repositories.selectedRepoId === null
  const initialPhase =
    repositories.selectedRepoId === null
      ? discoveryFailure
        ? ({ kind: 'failure', failure: repositories.failure } as const)
        : repositories.sessionDirectory === null || repositories.loading
          ? ({ kind: 'loading' } as const)
          : ({ kind: 'no-repository' } as const)
      : initialPanelPhase({
          loading,
          hasStatus: status !== null,
          hasRepository: repo !== null,
          failure: loadFailure,
        })
  const commitRows = React.useMemo<CommitFileRow[]>(
    () =>
      sortChangeEntries(details.details?.files ?? []).map((file) => ({ ...file, kind: 'commit' })),
    [details.details],
  )
  const cardNode = isOutput ? (
    <OutputPanel
      t={t}
      channel={channel}
      onSelectChannel={(next) => dispatch({ type: 'select-output-channel', channel: next })}
      lines={output.lines}
      loading={output.loading}
      failure={output.failure}
      truncated={output.truncated}
      onBack={() => dispatch({ type: 'close-card', kind: 'output' })}
      onRefresh={output.refresh}
      onClear={output.clear}
    />
  ) : selected === null ? null : (
    <CommitDetails
      t={t}
      summary={selected.commit}
      details={details.details}
      loading={details.loading}
      failure={details.failure}
      files={commitRows}
      collapsedFolders={details.collapsedFolders}
      onToggleFolder={details.toggleFolder}
      onBack={() => dispatch({ type: 'close-card', kind: 'details' })}
      onRetry={details.retryCommit}
      onOpenFile={(entry) => openFileAtCommit(selected.commit, entry)}
      menuTrigger={menuTrigger}
      rowTarget={targets.rowTarget}
    />
  )

  return (
    <div className='dshgg-root' data-dsh-git-sidepanel='' ref={root}>
      <RepoHeader
        t={t}
        triggerRef={refs.pickerTrigger}
        repo={repo}
        repositories={repositories.repositories}
        selectedRepoId={repositories.selectedRepoId}
        repoFailure={repositories.failure}
        pickerOpen={pickerOpen}
        onTogglePicker={() => {
          if (pickerOpen) closePicker()
          else dispatch({ type: 'open-prompt', prompt: { kind: 'picker' } })
        }}
        branchLabel={branchLabel}
        ahead={ahead}
        behind={repo?.behind ?? 0}
        busy={busy}
        progress={progress}
        onRefresh={refreshAll}
        toolbarMenu={menu === 'toolbar'}
        onToggleToolbarMenu={() => dispatch({ type: 'toggle-menu', menu: 'toolbar' })}
        onCloseToolbarMenu={() => dispatch({ type: 'close-menu', menu: 'toolbar' })}
        onShowOutput={() => {
          setActionFailure(null)
          dispatch({ type: 'show-output' })
        }}
        views={views}
        onToggleView={toggleView}
      />
      <PanelStage card={cardNode} output={isOutput}>
        <RepositoriesSection
          t={t}
          visible={views.repositories}
          open={openSections.repositories === true}
          onToggle={() => toggleSection('repositories')}
          repositories={repositories.repositories}
          selectedRepoId={repositories.selectedRepoId}
          loading={repositories.loading}
          failure={repositories.failure}
          truncated={repositories.truncated}
          busy={busy !== null}
          menuOpen={menu === 'repository'}
          syncActions={syncActions}
          menuContent={
            menu === 'repository' ? <ScmMenuRows {...scmMenuProps} includeViewSort={false} /> : null
          }
          onSelect={selectRepository}
          onSync={syncRepository}
          onToggleMenu={toggleRepositoryMenu}
          onRetry={() => {
            void repositories.reload()
          }}
        />
        {repo === null || views.workspace !== true ? null : (
          <CommitBox
            t={t}
            message={message}
            hint={t(stagedRows.length > 0 ? 'commit.hint' : 'commit.hintNone')}
            placeholder={t('commit.placeholder', { branch: branchLabel ?? '' })}
            busy={busy}
            menuOpen={menu === 'commit'}
            menuWrapRef={commitMenu.wrap}
            onToggleMenu={() => {
              if (commitEnabled && refs.busy.current === null)
                dispatch({ type: 'toggle-menu', menu: 'commit' })
            }}
            onChoose={requestCommit}
            syncCount={clean && ahead > 0 && remote.hasUpstream ? ahead : 0}
            onSync={remote.sync}
            canPush={remote.hasUpstream}
            canSuggest={files.length > 0}
            suggesting={actions.suggesting}
            onChange={actions.setMessage}
            onSuggest={actions.suggest}
          />
        )}
        {initialPhase !== null ? (
          <div className={foundation.scroll}>
            <InitialPanelState
              t={t}
              phase={initialPhase}
              sessionDirectory={sessionDirectory}
              onRetry={() => {
                if (repositories.selectedRepoId === null) void repositories.reload()
                else void loadStatus()
              }}
              onRefresh={refreshAll}
              onInit={() => {
                scm.commands.run('init')
              }}
              onClone={() => {
                scm.commands.run('clone')
              }}
            />
          </div>
        ) : (
          <SplitView
            ratio={layout.splitRatio}
            onRatioChange={layout.setSplitRatio}
            label={t('split.label')}
            hint={t('split.hint')}
            groupSections={changeGroups.length}
            groupsCollapsed={fold.groupsCollapsed}
            workspaceCollapsed={fold.workspaceCollapsed}
            graphCollapsed={fold.graphCollapsed}
            workspaceVisible={views.workspace}
            graphVisible={views.graph}
            onGraphScroll={(event) => pageGraphOnScroll(event, history.loadMore)}
            graphRef={graphPane}
            workspace={
              <WorkspaceSection
                t={t}
                open={!fold.workspaceCollapsed}
                retainBody={fold.workspaceRetainBody}
                onToggle={() => toggleSection('workspace')}
                clean={clean}
                untrackedCollapsed={status?.untrackedCollapsed === true}
                mergeRows={mergeRows}
                stagedRows={stagedRows}
                changedRows={changedRows}
                view={changeView.view}
                sort={changeView.sort}
                collapsedFolders={changeView.collapsedFolders}
                onToggleFolder={changeView.toggleFolder}
                scmMenu={
                  <ScmToolbar
                    {...scmMenuProps}
                    open={menu === 'workspace'}
                    onOpenChange={(open) => {
                      if (open) {
                        if (menu !== 'workspace')
                          dispatch({ type: 'toggle-menu', menu: 'workspace' })
                      } else {
                        dispatch({ type: 'close-menu', menu: 'workspace' })
                      }
                    }}
                  />
                }
                openSections={openSections}
                foldBodies={fold.groupRetainBody}
                busy={busy !== null}
                canAct={repo !== null && busy === null}
                onToggleSection={toggleSection}
                onStage={actions.stage}
                onUnstage={actions.unstage}
                onOpenDiff={openDiff}
                onDiscard={(entry) => requestConfirmation({ kind: 'discard', entry })}
                onDiscardAll={() =>
                  requestConfirmation({ kind: 'discardAll', entries: changedRows })
                }
                menuTrigger={menuTrigger}
                sectionTarget={targets.sectionTarget}
                rowTarget={targets.rowTarget}
              />
            }
            graph={
              <GraphSection
                t={t}
                commits={graph}
                references={history.references}
                graphId={panelId}
                loading={graphLoading}
                failure={graphFailure}
                hasMore={history.hasMore}
                truncated={history.truncated}
                limit={history.limit}
                moreLoading={history.moreLoading}
                moreFailure={history.moreFailure}
                onLoadMore={() => {
                  void history.loadMore()
                }}
                open={!fold.graphCollapsed}
                actions={
                  <PanelRemoteControls
                    t={t}
                    hasRepo={repo !== null}
                    busy={busy !== null}
                    remote={remote}
                    onRefreshHistory={refreshAll}
                    onToggle={() => dispatch({ type: 'toggle-menu', menu: 'remote' })}
                    onClose={surfaces.closeRemoteMenu}
                  />
                }
                onActivate={expansion.toggleCommit}
                expanded={expansion.expanded}
                onOpenChange={openFileAtCommit}
                onRetryChanges={expansion.retryCommit}
                onToggle={() => toggleSection('graph')}
                onRetry={() => {
                  void reloadHistory()
                }}
                menu={{
                  trigger: menuTrigger,
                  commitTarget: targets.commitTarget,
                  fileTarget: (path) =>
                    targets.rowTarget('commitFile', { section: 'commit', path }),
                  onInvoke: reference.rememberTrigger,
                }}
              />
            }
          />
        )}
      </PanelStage>
      <PromptLayer
        prompt={
          prompt === null ? null : prompt.kind === 'confirm' ? (
            <PanelPrompt
              t={t}
              busy={busy}
              kind='confirm'
              value={prompt.value}
              cancel={() => requestConfirmation(null)}
              submit={() => {
                actions.confirmAction()
                // A confirmed write may delete a remote branch or undo a
                // commit, so the toolbar picker's lazy branch cache is stale now.
                branch.resetBranches()
              }}
            />
          ) : prompt.kind === 'reference' ? (
            <PanelPrompt t={t} busy={busy} kind='reference' model={reference} />
          ) : prompt.kind === 'scm' ? (
            <PanelPrompt t={t} busy={busy} kind='scm' model={scm.form} />
          ) : prompt.kind === 'picker' ? (
            <PanelPrompt t={t} busy={busy} kind='picker' model={pickerModel} />
          ) : (
            <PanelPrompt
              t={t}
              busy={busy}
              kind='remote'
              model={remote}
              branch={branchLabel ?? repo?.branch ?? ''}
            />
          )
        }
      />
    </div>
  )
}
