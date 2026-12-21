/**
 * Covering-card data for one panel: the output channel cache, the selected
 * commit's details, inline commit expansion and the diff-tab openers. The
 * panel owns which card is showing; this hook composes the four readers.
 */

import type { OutputChannel, RepositoryCall, SessionCall } from '../../types/domain.ts'
import type { SidebarRightTabActions } from '../../types/dsh.ts'
import type { PanelRefs } from '../menu.ts'
import type { CommitDetailsState, CommitSelection } from './useCommitDetails.ts'
import { useCommitDetails } from './useCommitDetails.ts'
import type { CommitExpansionState } from './useCommitExpansion.ts'
import { useCommitExpansion } from './useCommitExpansion.ts'
import { useOutputChannels } from './useOutputChannels.ts'
import type { OutputLogState } from './useOutputLog.ts'
import { usePanelDiffTabs } from './usePanelDiffTabs.ts'

/** Inputs of {@link usePanelCards}. */
export interface UsePanelCardsOptions {
  /** Repository-scoped RPC caller for details and expansion. */
  readonly call: RepositoryCall
  /** Session-addressed RPC caller for output channels. */
  readonly sessionCall: SessionCall
  /** Shared panel refs. */
  readonly refs: PanelRefs
  /** Stable selected repository key, or null when none is selected. */
  readonly repositoryKey: string | null
  /** Current Host-assigned identity for opened diff tabs, or null. */
  readonly repoId: string | null
  /** Display-only repository root passed to diff tabs. */
  readonly repoRoot: string | undefined
  /** Whether the panel tab is visible. */
  readonly visible: boolean
  /** Whether the output card is active. */
  readonly outputActive: boolean
  /** Output channel the card shows. */
  readonly channel: OutputChannel
  /** Selected commit whose details card is open, or null. */
  readonly selection: CommitSelection | null
  /** The panel's tab navigation actions. */
  readonly tabActions: SidebarRightTabActions
}

/** Diff openers derived for the current repository. */
export interface PanelDiffActions {
  /** Open one working-tree or staged file's diff. */
  readonly openDiff: ReturnType<typeof usePanelDiffTabs>['openDiff']
  /** Open one file listed under an expanded commit. */
  readonly openFileAtCommit: ReturnType<typeof usePanelDiffTabs>['openFileAtCommit']
}

/** Covering-card readers and diff openers for one panel. */
export interface PanelCardsState {
  /** Active output channel's cache and controls. */
  readonly output: OutputLogState
  /** Selected commit's details state. */
  readonly details: CommitDetailsState
  /** Expanded commit state. */
  readonly expansion: CommitExpansionState
  /** Diff-tab openers. */
  readonly diff: PanelDiffActions
}

/**
 * Compose the covering-card data hooks for one panel render.
 * @param options - callers, refs, repository identity and card selection.
 * @returns output, details, expansion and diff openers.
 */
export function usePanelCards(options: UsePanelCardsOptions): PanelCardsState {
  const {
    call,
    sessionCall,
    refs,
    repositoryKey,
    repoId,
    repoRoot,
    visible,
    outputActive,
    channel,
    selection,
    tabActions,
  } = options
  const output = useOutputChannels({
    call: sessionCall,
    refs,
    visible,
    active: outputActive,
    channel,
  }).current
  const details = useCommitDetails({ call, refs, repositoryKey, selection })
  const expansion = useCommitExpansion({ call, refs, repositoryKey })
  const diff = usePanelDiffTabs(tabActions, repoId ?? '', repositoryKey, repoRoot)
  return { output, details, expansion, diff }
}
