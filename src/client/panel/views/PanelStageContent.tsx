/**
 * The panel's content stage: the Repositories partition, commit box, initial
 * state or split with the Workspace and Commit graph panes, plus the covering
 * card overlay.
 */

import * as React from 'react'
import foundation from '../../styles/foundation.module.css'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { PanelRuntimeState } from '../hooks/usePanelRuntime.ts'
import type { PanelScmState } from '../hooks/usePanelScm.ts'
import type { PanelPresentation } from '../panel-presentation.ts'
import type { PanelRequests } from '../panel-requests.ts'
import { pageGraphOnScroll } from '../scroll.ts'
import { CommitBox } from './CommitBox.tsx'
import { InitialPanelState } from './InitialPanelState.tsx'
import { PanelCards } from './PanelCards.tsx'
import { PanelGraph } from './PanelGraph.tsx'
import { PanelStage } from './PanelLayers.tsx'
import { PanelWorkspace } from './PanelWorkspace.tsx'
import { RepositoriesSection } from './RepositoriesSection.tsx'
import { ScmMenuRows } from './ScmToolbar.tsx'
import { SplitView } from './SplitView.tsx'

/** Props of the panel content stage. */
export interface PanelStageContentProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Runtime controllers. */
  readonly runtime: PanelRuntimeState
  /** Source Control menu wiring. */
  readonly scm: PanelScmState
  /** Derived presentation values. */
  readonly presentation: PanelPresentation
  /** Guarded request callbacks. */
  readonly requests: PanelRequests
}

/**
 * Render the panel's main stage contents and covering card.
 * @param props - locale, runtime, scm, presentation and requests.
 * @returns the PanelStage element.
 */
export function PanelStageContent(props: PanelStageContentProps): React.ReactElement {
  const { t, runtime, scm, presentation, requests } = props
  const { refs, layout, surfaces, changeView, repository, operations, cards } = runtime
  const { actions, remote, reference, commitMenu } = operations
  const { busy, message } = actions
  const { state, dispatch } = surfaces
  const { menu, card, channel } = state
  const { repo, repositories, groups, history, statusState } = repository
  const { status } = statusState
  const isOutput = card?.kind === 'output'
  const ahead = repo?.ahead ?? 0
  const scmCommands = scm.rows.scm.commands
  return (
    <PanelStage
      card={
        card === null ? null : (
          <PanelCards
            t={t}
            card={card}
            output={cards.output}
            details={cards.details}
            channel={channel}
            onSelectChannel={(next) => dispatch({ type: 'select-output-channel', channel: next })}
            onBackOutput={() => dispatch({ type: 'close-card', kind: 'output' })}
            onBackDetails={() => dispatch({ type: 'close-card', kind: 'details' })}
            onOpenFile={cards.diff.openFileAtCommit}
            menuTrigger={statusState.menuTrigger}
            rowTarget={presentation.targets.rowTarget}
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
        repositories={repositories.repositories}
        selectedRepoId={repositories.selectedRepoId}
        loading={repositories.loading}
        failure={repositories.failure}
        truncated={repositories.truncated}
        busy={busy !== null}
        menuOpen={menu === 'repository'}
        syncActions={scm.rows.syncActions}
        menuContent={
          menu === 'repository' ? <ScmMenuRows {...scm.menuProps} includeViewSort={false} /> : null
        }
        onSelect={scm.rows.selectRepository}
        onSync={scm.rows.syncRepository}
        onToggleMenu={scm.rows.toggleRepositoryMenu}
        onRetry={() => {
          void repositories.reload()
        }}
      />
      {repo === null || layout.views.workspace !== true ? null : (
        <CommitBox
          t={t}
          message={message}
          hint={t(groups.stagedRows.length > 0 ? 'commit.hint' : 'commit.hintNone')}
          placeholder={t('commit.placeholder', { branch: presentation.branchLabel ?? '' })}
          busy={busy}
          menuOpen={menu === 'commit'}
          menuWrapRef={commitMenu.wrap}
          menuTriggerRef={commitMenu.trigger}
          onToggleMenu={() => {
            if (busy === null && message.trim() !== '' && refs.busy.current === null)
              dispatch({ type: 'toggle-menu', menu: 'commit' })
          }}
          onChoose={requests.requestCommit}
          syncCount={repository.clean && ahead > 0 && remote.branch.hasUpstream ? ahead : 0}
          onSync={remote.branch.sync}
          canPush={remote.branch.hasUpstream}
          canSuggest={repository.files.length > 0}
          suggesting={actions.suggestion.suggesting}
          onChange={actions.setMessage}
          onSuggest={actions.suggestion.suggest}
        />
      )}
      {presentation.initialPhase !== null ? (
        <div className={foundation.scroll}>
          <InitialPanelState
            t={t}
            phase={presentation.initialPhase}
            sessionDirectory={repository.sessionDirectory}
            onRetry={() => {
              if (repositories.selectedRepoId === null) void repositories.reload()
              else void statusState.loadStatus()
            }}
            onRefresh={requests.refreshAll}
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
          groupSections={repository.changeGroups.length}
          groupsCollapsed={presentation.fold.groupsCollapsed}
          workspaceCollapsed={presentation.fold.workspaceCollapsed}
          graphCollapsed={presentation.fold.graphCollapsed}
          workspaceVisible={layout.views.workspace}
          graphVisible={layout.views.graph}
          onGraphScroll={(event) => pageGraphOnScroll(event, history.loadMore)}
          graphRef={layout.graphPane}
          workspace={
            <PanelWorkspace
              t={t}
              fold={presentation.fold}
              openSections={layout.openSections}
              onToggleSection={layout.toggleSection}
              onToggle={() => layout.toggleSection('workspace')}
              clean={repository.clean}
              untrackedCollapsed={status?.untrackedCollapsed === true}
              groups={groups}
              changeView={changeView}
              scmMenu={scm.menuProps}
              scmOpen={menu === 'workspace'}
              onScmOpenChange={(open) => {
                if (open) {
                  if (menu !== 'workspace') dispatch({ type: 'toggle-menu', menu: 'workspace' })
                } else {
                  dispatch({ type: 'close-menu', menu: 'workspace' })
                }
              }}
              busy={busy !== null}
              canAct={repo !== null && busy === null}
              onStage={actions.stage}
              onUnstage={actions.unstage}
              onOpenDiff={cards.diff.openDiff}
              onDiscard={(entry) => requests.requestConfirmation({ kind: 'discard', entry })}
              onDiscardAll={() =>
                requests.requestConfirmation({ kind: 'discardAll', entries: groups.changedRows })
              }
              menuTrigger={statusState.menuTrigger}
              targets={presentation.targets}
            />
          }
          graph={
            <PanelGraph
              t={t}
              history={history}
              reloadHistory={repository.reloadHistory}
              graphId={statusState.panelId}
              open={!presentation.fold.graphCollapsed}
              onToggle={() => layout.toggleSection('graph')}
              remote={remote}
              hasRepo={repo !== null}
              busy={busy !== null}
              onRefreshHistory={requests.refreshAll}
              onToggleRemoteMenu={() => dispatch({ type: 'toggle-menu', menu: 'remote' })}
              onCloseRemoteMenu={surfaces.remote.closeMenu}
              expansion={cards.expansion}
              onOpenFile={cards.diff.openFileAtCommit}
              menuTrigger={statusState.menuTrigger}
              targets={presentation.targets}
              onInvokeMenu={reference.rememberTrigger}
            />
          }
        />
      )}
    </PanelStage>
  )
}
