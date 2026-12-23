/**
 * The panel's covering card: either the three-channel output card or the
 * selected commit's details, rendered over the still-mounted split.
 */

import * as React from 'react'
import { sortChangeEntries } from '../../git/list.ts'
import type {
  MenuTarget,
  MenuTargetDetail,
  MenuTargetKind,
  MenuTriggerFactory,
} from '../../menu/trigger.ts'
import type {
  CommitFileRow,
  CommitSummary,
  GraphReferences,
  OutputChannel,
} from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { CommitDetailsState } from '../hooks/useCommitDetails.ts'
import type { OutputLogState } from '../hooks/useOutputLog.ts'
import type { PanelSurfaceState } from '../hooks/usePanelSurfaces.ts'
import { CommitDetails } from './CommitDetails.tsx'
import { OutputPanel } from './OutputPanel.tsx'

/** Props of the covering card component. */
export interface PanelCardsProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Open card, or null when no card is shown. */
  readonly card: NonNullable<PanelSurfaceState['card']>
  /** Active output channel's cache and controls. */
  readonly output: OutputLogState
  /** Selected commit's details state. */
  readonly details: CommitDetailsState
  /** Checked-out, upstream and base references, when known. */
  readonly references: GraphReferences | null
  /** Output channel the card shows. */
  readonly channel: OutputChannel
  /** Select one output channel tab. */
  readonly onSelectChannel: (channel: OutputChannel) => void
  /** Close the output card. */
  readonly onBackOutput: () => void
  /** Close the commit-details card. */
  readonly onBackDetails: () => void
  /** Open one file listed under the selected commit. */
  readonly onOpenFile: (commit: CommitSummary, entry: CommitFileRow) => void
  /** Host context-menu trigger binding, or null. */
  readonly menuTrigger: MenuTriggerFactory | null
  /** Build a commit-file row menu target. */
  readonly rowTarget: (kind: MenuTargetKind, detail: MenuTargetDetail) => MenuTarget
}

/**
 * Render the open output or commit-details card.
 * @param props - card kind, card data and handlers.
 * @returns the open card element.
 */
export function PanelCards(props: PanelCardsProps): React.ReactElement {
  const { t, card, details } = props
  const commitRows = React.useMemo<CommitFileRow[]>(
    () =>
      sortChangeEntries(card.kind === 'details' ? (details.details?.files ?? []) : []).map(
        (file) => ({ ...file, kind: 'commit' }),
      ),
    [card.kind, details.details],
  )
  if (card.kind === 'output') {
    return (
      <OutputPanel
        t={t}
        channel={props.channel}
        onSelectChannel={props.onSelectChannel}
        lines={props.output.lines}
        loading={props.output.loading}
        failure={props.output.failure}
        truncated={props.output.truncated}
        onBack={props.onBackOutput}
        onRefresh={props.output.refresh}
        onClear={props.output.clear}
      />
    )
  }
  const selected = card
  return (
    <CommitDetails
      t={t}
      summary={selected.commit}
      details={details.details}
      references={props.references}
      loading={details.loading}
      failure={details.failure}
      files={commitRows}
      collapsedFolders={details.collapsedFolders}
      onToggleFolder={details.toggleFolder}
      onBack={props.onBackDetails}
      onRetry={details.retryCommit}
      onOpenFile={(entry) => props.onOpenFile(selected.commit, entry)}
      menuTrigger={props.menuTrigger}
      rowTarget={props.rowTarget}
    />
  )
}
