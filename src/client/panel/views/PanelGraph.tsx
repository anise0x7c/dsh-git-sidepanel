/**
 * The Commit graph pane of the panel split: the history section with its
 * remote controls, inline commit expansion and context-menu targets.
 */

import * as React from 'react'
import type { MenuTriggerFactory } from '../../menu/trigger.ts'
import type { CommitFileRow, CommitSummary } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { CommitExpansionState } from '../hooks/useCommitExpansion.ts'
import type { RemoteActionsState } from '../hooks/useRemoteActions.ts'
import type { PanelHistoryView } from '../hooks/useRepositoryView.ts'
import type { MenuTargetFactories } from '../menu.ts'
import { GraphSection } from './GraphSection.tsx'
import { PanelRemoteControls } from './PanelRemoteControls.tsx'

/** Props of the Commit graph pane component. */
export interface PanelGraphProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Commit-history state and paging callback. */
  readonly history: PanelHistoryView
  /** Reload the newest history page and reset the graph scroll. */
  readonly reloadHistory: () => Promise<void>
  /** Document-unique prefix for the graph line mask id. */
  readonly graphId: string
  /** Whether the graph section is expanded. */
  readonly open: boolean
  /** Toggle the graph section. */
  readonly onToggle: () => void
  /** Remote actions shown in the graph header. */
  readonly remote: RemoteActionsState
  /** Whether the panel has a repository. */
  readonly hasRepo: boolean
  /** A write is running. */
  readonly busy: boolean
  /** Refresh the repository summary and history. */
  readonly onRefreshHistory: () => void
  /** Toggle the remote overflow menu. */
  readonly onToggleRemoteMenu: () => void
  /** Close the remote overflow menu. */
  readonly onCloseRemoteMenu: () => void
  /** Expanded commits and their transitions. */
  readonly expansion: CommitExpansionState
  /** Open one file listed under an expanded commit. */
  readonly onOpenFile: (commit: CommitSummary, entry: CommitFileRow) => void
  /** Host context-menu trigger binding, or null. */
  readonly menuTrigger: MenuTriggerFactory | null
  /** Panel menu target factories. */
  readonly targets: MenuTargetFactories
  /** Remember the row that opened its native menu. */
  readonly onInvokeMenu: (element: HTMLElement) => void
}

/**
 * Render the Commit graph pane.
 * @param props - history state, remote controls, expansion and menu wiring.
 * @returns the Commit graph pane section.
 */
export function PanelGraph(props: PanelGraphProps): React.ReactElement {
  const { t, history, expansion, targets } = props
  return (
    <GraphSection
      t={t}
      commits={history.graph}
      references={history.references}
      graphId={props.graphId}
      loading={history.graphLoading}
      failure={history.graphFailure}
      hasMore={history.hasMore}
      truncated={history.truncated}
      limit={history.limit}
      moreLoading={history.moreLoading}
      moreFailure={history.moreFailure}
      onLoadMore={() => {
        void history.loadMore()
      }}
      open={props.open}
      actions={
        <PanelRemoteControls
          t={t}
          hasRepo={props.hasRepo}
          busy={props.busy}
          remote={props.remote}
          onRefreshHistory={props.onRefreshHistory}
          onToggle={props.onToggleRemoteMenu}
          onClose={props.onCloseRemoteMenu}
        />
      }
      onActivate={expansion.toggleCommit}
      expanded={expansion.expanded}
      onOpenChange={props.onOpenFile}
      onRetryChanges={expansion.retryCommit}
      onToggle={props.onToggle}
      onRetry={() => {
        void props.reloadHistory()
      }}
      menu={{
        trigger: props.menuTrigger,
        commitTarget: targets.commitTarget,
        fileTarget: (path) => targets.rowTarget('commitFile', { section: 'commit', path }),
        onInvoke: props.onInvokeMenu,
      }}
    />
  )
}
