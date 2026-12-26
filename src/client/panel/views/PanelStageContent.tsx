/**
 * The panel's content stage: the Repositories partition, commit box, initial
 * state or split with the Workspace and Commit graph panes, plus the covering
 * card overlay. Each feature comes from its own narrow binding and repository
 * state is selected from the store.
 */

import * as React from 'react'
import { useMemo } from 'react'
import foundation from '../../styles/foundation.module.css'
import type { ChangeEntry, ConflictResolution } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import { changeGroupSectionId } from '../change-groups.ts'
import { useInitialPanelPhase } from '../hooks/useInitialPanelPhase.ts'
import { useMenuTargets } from '../hooks/useMenuTargets.ts'
import { panelFoldState } from '../hooks/usePanelLayout.ts'
import {
  usePanelHistoryView,
  useRepositoryViewData,
  useWorkspaceRepositoryViews,
} from '../hooks/useRepositoryView.ts'
import { useScmMenuProps } from '../hooks/useScmMenuProps.ts'
import {
  usePanelChangeActionsBinding,
  usePanelChangeViewBinding,
  usePanelCommitMenuBinding,
  usePanelDetailsBinding,
  usePanelDiffBinding,
  usePanelExpansionBinding,
  usePanelLayoutBinding,
  usePanelMenuBinding,
  usePanelOutputBinding,
  usePanelReferencesBinding,
  usePanelRefreshCommand,
  usePanelRemoteBinding,
  usePanelRepositoryRowsBinding,
  usePanelScmBinding,
  usePanelSurfaceBinding,
  useRepositoryReadsBinding,
} from '../panel-feature-context.tsx'
import { selectDiscovery, selectRepoId, selectSurfaces, selectWorkspace } from '../panel-model.ts'
import {
  usePanelDispatch,
  usePanelSelector,
  usePanelStoreContext,
} from '../panel-store-context.tsx'
import { pageGraphOnScroll } from '../scroll.ts'
import { InitialPanelState } from './InitialPanelState.tsx'
import { PanelCards } from './PanelCards.tsx'
import { PanelGraph } from './PanelGraph.tsx'
import { PanelStage } from './PanelLayers.tsx'
import { PanelWorkspace } from './PanelWorkspace.tsx'
import { RepositoriesSection } from './RepositoriesSection.tsx'
import { ScmMenuRows } from './ScmToolbar.tsx'
import { SplitView } from './SplitView.tsx'
import type { WorkspaceRepositoryActions } from './WorkspaceRepository.tsx'

/** Props of the panel content stage. */
export interface PanelStageContentProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Session the panel is bound to. */
  readonly sessionId: string
}

/**
 * Render the panel's main stage contents and covering card.
 * @param props - locale binder and Session identity.
 * @returns the PanelStage element.
 */
export function PanelStageContent(props: PanelStageContentProps): React.ReactElement {
  const { t, sessionId } = props
  const store = usePanelStoreContext()
  const panelDispatch = usePanelDispatch()
  const layout = usePanelLayoutBinding()
  const surfaces = usePanelSelector(selectSurfaces)
  const { menu, card, channel } = surfaces
  const { dispatch, openConfirm, closeRemoteMenu } = usePanelSurfaceBinding()
  const changeView = usePanelChangeViewBinding()
  const actions = usePanelChangeActionsBinding()
  const { busy } = actions
  const remote = usePanelRemoteBinding()
  const references = usePanelReferencesBinding()
  const commitMenu = usePanelCommitMenuBinding()
  const scm = usePanelScmBinding()
  const rows = usePanelRepositoryRowsBinding()
  const output = usePanelOutputBinding()
  const details = usePanelDetailsBinding()
  const expansion = usePanelExpansionBinding()
  const diff = usePanelDiffBinding()
  const reads = useRepositoryReadsBinding()
  const { panelId, menuTrigger } = usePanelMenuBinding()
  const discovery = usePanelSelector(selectDiscovery)
  const selectedRepoId = usePanelSelector(selectRepoId)
  const workspaceSlice = usePanelSelector(selectWorkspace)
  const repoData = useRepositoryViewData(changeView.sort, store)
  const workspaceRepositories = useWorkspaceRepositoryViews(changeView.sort, store)
  const { repo, sessionDirectory } = repoData
  const history = usePanelHistoryView()
  const scmMenuProps = useScmMenuProps(t)
  const refreshAll = usePanelRefreshCommand()
  const initialPhase = useInitialPanelPhase()
  const targets = useMenuTargets(sessionId, panelId)
  const changeGroupIds = useMemo(
    () =>
      workspaceRepositories.flatMap((view) =>
        view.changeGroups.map((mode) => changeGroupSectionId(view.key, mode)),
      ),
    [workspaceRepositories],
  )
  const fold = useMemo(
    () => panelFoldState(layout.openSections, changeGroupIds),
    [layout.openSections, changeGroupIds],
  )
  const isOutput = card?.kind === 'output'
  const activeView = workspaceRepositories.find((view) => view.isActive)
  const ahead = activeView?.repo?.ahead ?? 0
  const activeClean = activeView?.clean ?? false
  const scmCommands = scm.commands
  const workspaceActions: WorkspaceRepositoryActions = {
    setMessage: (repoKey, text) => actions.setMessageFor(repoKey, text),
    requestCommit: (repoKey, mode) => actions.requestCommit(mode, repoKey),
    suggest: (repoKey) => actions.suggestion.suggest(repoKey),
    stopSuggest: (repoKey) => actions.suggestion.stop(repoKey),
    toggleCommitMenu: (repoKey) =>
      panelDispatch({ type: 'workspace/commit-menu-toggled', repoKey }),
    stage: (repoKey, entries) => {
      void actions.stage(entries, repoKey)
    },
    unstage: (repoKey, entries) => {
      void actions.unstage(entries, repoKey)
    },
    resolveConflict: (repoKey, path, resolution: ConflictResolution) => {
      void actions.resolveConflict(path, resolution, repoKey)
    },
    abortMerge: (repoKey) => openConfirm({ kind: 'abortMerge', repoKey }),
    discard: (repoKey, entry: ChangeEntry) => openConfirm({ kind: 'discard', entry, repoKey }),
    discardAll: (repoKey, entries: readonly ChangeEntry[]) =>
      openConfirm({ kind: 'discardAll', entries, repoKey }),
    openDiff: (repoKey, entry, mode) => {
      const target = workspaceRepositories.find((view) => view.key === repoKey)
      if (target === undefined || target.repoId === null) return
      diff.openDiffFor(entry, mode, {
        repoId: target.repoId,
        repositoryKey: target.key,
        root: target.root,
      })
    },
    reload: (repoKey) => {
      void reads.reloadWorkspaceStatus(repoKey)
    },
  }
  return (
    <PanelStage
      card={
        card === null ? null : (
          <PanelCards
            t={t}
            card={card}
            output={output}
            details={details}
            references={history.references}
            channel={channel}
            onSelectChannel={(next) => dispatch({ type: 'select-output-channel', channel: next })}
            onBackOutput={() => dispatch({ type: 'close-card', kind: 'output' })}
            onBackDetails={() => dispatch({ type: 'close-card', kind: 'details' })}
            onOpenFile={diff.openFileAtCommit}
            menuTrigger={menuTrigger}
            rowTarget={targets.rowTarget}
          />
        )
      }
      output={isOutput}
    >
      <RepositoriesSection
        t={t}
        visible={layout.views.repositories}
        open={layout.openSections.repositories === true}
        onToggle={() => layout.toggleSection('repositories')}
        repositories={discovery.repositories}
        selectedRepoId={selectedRepoId}
        selectedKeys={discovery.selectedKeys}
        loading={discovery.loading}
        failure={discovery.failure}
        truncated={discovery.truncated}
        busy={busy !== null}
        menuOpen={menu === 'repository'}
        syncActions={rows.syncActions}
        menuContent={
          menu === 'repository' ? <ScmMenuRows {...scmMenuProps} includeViewSort={false} /> : null
        }
        onSelection={rows.selectRepositories}
        onSync={rows.syncRepository}
        onToggleMenu={rows.toggleRepositoryMenu}
        onRetry={() => {
          void reads.reloadRepositories()
        }}
      />
      {initialPhase !== null ? (
        <div className={foundation.scroll}>
          <InitialPanelState
            t={t}
            phase={initialPhase}
            sessionDirectory={sessionDirectory}
            onRetry={() => {
              if (selectedRepoId === null) void reads.reloadRepositories()
              else void reads.loadStatus()
            }}
            onRefresh={refreshAll}
            onInit={() => {
              scmCommands.run('init')
            }}
            onClone={() => {
              scmCommands.run('clone')
            }}
          />
        </div>
      ) : (
        <SplitView
          ratio={layout.splitRatio}
          onRatioChange={layout.setSplitRatio}
          label={t('split.label')}
          hint={t('split.hint')}
          groupSections={repoData.changeGroups.length}
          groupsCollapsed={fold.groupsCollapsed}
          workspaceCollapsed={fold.workspaceCollapsed}
          graphCollapsed={fold.graphCollapsed}
          workspaceVisible={layout.views.workspace}
          graphVisible={layout.views.graph}
          onGraphScroll={(event) => pageGraphOnScroll(event, history.loadMore)}
          graphRef={layout.graphPane}
          workspace={
            <PanelWorkspace
              t={t}
              fold={fold}
              openSections={layout.openSections}
              onToggleSection={layout.toggleSection}
              onToggle={() => layout.toggleSection('workspace')}
              repositories={workspaceRepositories}
              changeView={changeView}
              actions={workspaceActions}
              menu={menu}
              commitMenuKey={workspaceSlice.commitMenuKey}
              commitMenuWrapRef={commitMenu.wrap}
              commitMenuTriggerRef={commitMenu.trigger}
              activeSync={{
                syncCount: activeClean && ahead > 0 && remote.branch.hasUpstream ? ahead : 0,
                onSync: remote.branch.sync,
                canPush: remote.branch.hasUpstream,
              }}
              scmMenu={scmMenuProps}
              scmOpen={menu === 'workspace'}
              onScmOpenChange={(open) => {
                if (open) {
                  if (menu !== 'workspace') dispatch({ type: 'toggle-menu', menu: 'workspace' })
                } else {
                  dispatch({ type: 'close-menu', menu: 'workspace' })
                }
              }}
              menuTrigger={menuTrigger}
              targets={targets}
            />
          }
          graph={
            <PanelGraph
              t={t}
              history={history}
              reloadHistory={reads.reloadHistory}
              graphId={panelId}
              open={!fold.graphCollapsed}
              onToggle={() => layout.toggleSection('graph')}
              remote={remote}
              hasRepo={repo !== null}
              busy={busy !== null}
              onRefreshHistory={refreshAll}
              onToggleRemoteMenu={() => dispatch({ type: 'toggle-menu', menu: 'remote' })}
              onCloseRemoteMenu={closeRemoteMenu}
              expansion={expansion}
              onOpenFile={diff.openFileAtCommit}
              menuTrigger={menuTrigger}
              targets={targets}
              onInvokeMenu={references.rememberTrigger}
            />
          }
        />
      )}
    </PanelStage>
  )
}
