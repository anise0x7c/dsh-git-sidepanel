/**
 * Effects the pure panel transitions ask the runtime to perform.
 */

import type { OutputChannel } from '../../types/domain.ts'
import type { PanelEvent } from './events.ts'
import type { PanelState, WriteCommand, WriteScope } from './state.ts'

/** Identity and operation scope one effect was issued for. */
export interface EffectScope {
  /** Canonical repository root at issue time. */
  readonly repoKey: string | null
  /** Host-assigned identity at issue time. */
  readonly repoId: string | null
  /** Logical repository generation at issue time. */
  readonly epoch: number
  /** Write lock id when the effect owns one, otherwise null. */
  readonly operationId: number | null
}

/** Abort requests of an earlier repository generation. */
export interface InvalidateStaleEffect {
  readonly type: 'invalidate-stale'
  readonly scope: EffectScope
  readonly previousEpoch: number
}

/** Show one notification through the runtime's presentation ports. */
export interface NotifyEffect {
  readonly type: 'notify'
  /** Locale key of the notice. */
  readonly notice: string
  /** Interpolation values the runtime supplies to the locale binder. */
  readonly params?: Readonly<Record<string, string | number>>
  readonly success: boolean
  /** Optional Toast action label and the event it dispatches. */
  readonly action?: {
    readonly labelKey: string
    readonly event: PanelEvent
  }
}

/** Log the watch fallback once per fallback episode. */
export interface WarnWatchFallbackEffect {
  readonly type: 'warn-watch-fallback'
  readonly cause: unknown
}

/** Refresh the status after a working-tree or index change signal. */
export interface RefreshWorktreeEffect {
  readonly type: 'refresh-worktree'
}

/** Refresh references, status and the graph after a reference change signal. */
export interface RefreshReferencesEffect {
  readonly type: 'refresh-references'
}

/** Execute one primary Host write under its accepted operation scope. */
export interface WriteCommandEffect {
  readonly type: 'write-command'
  readonly scope: WriteScope
  readonly command: WriteCommand
}

/** Execute the post-commit push or sync while the commit still holds the lock. */
export interface WriteFollowUpEffect {
  readonly type: 'write-followup'
  readonly scope: WriteScope
  readonly command: 'push' | 'sync'
}

/** Refresh status silently after a write result. */
export interface RefreshStatusAfterWriteEffect {
  readonly type: 'refresh-status-after-write'
  readonly scope: WriteScope
}

/** Refresh history after a write result. */
export interface RefreshHistoryAfterWriteEffect {
  readonly type: 'refresh-history-after-write'
  readonly scope: WriteScope
}

/** Refresh the cached branch list after a successful write. */
export interface RefreshBranchesAfterWriteEffect {
  readonly type: 'refresh-branches-after-write'
  readonly scope: WriteScope
  readonly mode: 'reset' | 'reload'
}

/** Reload repository discovery after a successful clone or creation. */
export interface ReloadRepositoriesAfterWriteEffect {
  readonly type: 'reload-repositories-after-write'
  readonly scope: WriteScope
  /** Repository identity to prefer in the fresh list, or null to keep the policy. */
  readonly prefer: string | null
}

/** Release the busy lock after all write work and refreshes settled. */
export interface FinishWriteEffect {
  readonly type: 'finish-write'
  readonly scope: WriteScope
}

/** Ask the runtime to call the model's commit-message suggestion route. */
export interface RequestCommitSuggestionEffect {
  readonly type: 'request-commit-suggestion'
  readonly scope: EffectScope
  readonly requestId: number
}

/** Abort one in-flight suggestion request. */
export interface AbortSuggestionEffect {
  readonly type: 'abort-suggestion'
  readonly requestId: number
}

/** Read the configured remote list for one repository generation. */
export interface ReadRemotesEffect {
  readonly type: 'read-remotes'
  readonly scope: EffectScope
  /** Use the cached answer when possible, or always start a fresh read. */
  readonly mode: 'ensure' | 'fresh'
}

/** Read the selected repository's branch list for the lazy picker. */
export interface ReadBranchesEffect {
  readonly type: 'read-branches'
  readonly scope: EffectScope
}

/** Read every Source Control menu list for one repository scope. */
export interface ReadScmListsEffect {
  readonly type: 'read-scm-lists'
  readonly scope: EffectScope
  /** Open and lazy triggers join an active round; reloads and identity changes replace it. */
  readonly mode: 'load' | 'reload'
}

/** Abort one Source Control menu list round that closed or was replaced. */
export interface CancelScmListsEffect {
  readonly type: 'cancel-scm-lists'
  readonly requestId: number
}

/** Reload the configured remotes after a remote-configuring write. */
export interface RefreshRemotesAfterWriteEffect {
  readonly type: 'refresh-remotes-after-write'
  readonly scope: WriteScope
}

/** Read the adaptive row actions for the shown repository identities. */
export interface ReadRepositorySyncStatesEffect {
  readonly type: 'read-repository-sync-states'
  readonly requestId: number
  readonly repoIds: readonly string[]
}

/** Abort one sync-state read that the visibility or list replaced. */
export interface CancelRepositorySyncStatesEffect {
  readonly type: 'cancel-repository-sync-states'
  readonly requestId: number
}

/** Read the working-tree status of one non-active selected repository. */
export interface ReadWorkspaceStatusEffect {
  readonly type: 'read-workspace-status'
  readonly repoKey: string
}

/** Abort in-flight workspace status reads for repositories no longer shown. */
export interface CancelWorkspaceStatusEffect {
  readonly type: 'cancel-workspace-status'
  readonly repoKeys: readonly string[]
}

/** Read one commit's details for its selection and request generation. */
export interface ReadCommitDetailsEffect {
  readonly type: 'read-commit-details'
  readonly scope: EffectScope
  readonly oid: string
  readonly selectionId: number
  readonly requestId: number
}

/** Abort one commit-details read that closed or was replaced. */
export interface CancelCommitDetailsEffect {
  readonly type: 'cancel-commit-details'
  readonly requestId: number
}

/** Read one expanded commit's changed files for its request generation. */
export interface ReadCommitExpansionEffect {
  readonly type: 'read-commit-expansion'
  readonly scope: EffectScope
  readonly oid: string
  readonly requestId: number
}

/** Abort one expanded commit's file-list read that closed or was replaced. */
export interface CancelCommitExpansionEffect {
  readonly type: 'cancel-commit-expansion'
  readonly oid: string
  readonly requestId: number
}

/** Abort every in-flight expanded commit file-list read. */
export interface CancelAllCommitExpansionsEffect {
  readonly type: 'cancel-all-commit-expansions'
}

/** Read entries newer than one channel's captured cursor. */
export interface ReadOutputEffect {
  readonly type: 'read-output'
  readonly channel: OutputChannel
  readonly requestId: number
  readonly cursor: number
}

/** Abort any active read request of one output channel. */
export interface CancelOutputReadEffect {
  readonly type: 'cancel-output-read'
  readonly channel: OutputChannel
}

/** Start (or replace) the visible output channel's polling timer. */
export interface StartOutputPollEffect {
  readonly type: 'start-output-poll'
  readonly channel: OutputChannel
  readonly pollId: number
}

/** Stop one output channel's polling timer. */
export interface StopOutputPollEffect {
  readonly type: 'stop-output-poll'
  readonly channel: OutputChannel
  readonly pollId: number
}

/** Clear one Session output channel on the Host. */
export interface ClearOutputEffect {
  readonly type: 'clear-output'
  readonly channel: OutputChannel
  readonly clearId: number
}

/** Effects a transition asks the runtime to perform. */
export type PanelEffect =
  | InvalidateStaleEffect
  | NotifyEffect
  | WarnWatchFallbackEffect
  | RefreshWorktreeEffect
  | RefreshReferencesEffect
  | WriteCommandEffect
  | WriteFollowUpEffect
  | RefreshStatusAfterWriteEffect
  | RefreshHistoryAfterWriteEffect
  | RefreshBranchesAfterWriteEffect
  | ReloadRepositoriesAfterWriteEffect
  | FinishWriteEffect
  | RequestCommitSuggestionEffect
  | AbortSuggestionEffect
  | ReadRemotesEffect
  | ReadBranchesEffect
  | ReadScmListsEffect
  | CancelScmListsEffect
  | RefreshRemotesAfterWriteEffect
  | ReadRepositorySyncStatesEffect
  | CancelRepositorySyncStatesEffect
  | ReadWorkspaceStatusEffect
  | CancelWorkspaceStatusEffect
  | ReadCommitDetailsEffect
  | CancelCommitDetailsEffect
  | ReadCommitExpansionEffect
  | CancelCommitExpansionEffect
  | CancelAllCommitExpansionsEffect
  | ReadOutputEffect
  | CancelOutputReadEffect
  | StartOutputPollEffect
  | StopOutputPollEffect
  | ClearOutputEffect

/** Result of one pure transition. */
export interface TransitionResult {
  /** Next state; the same object when nothing changed. */
  readonly state: PanelState
  /** Effects the runtime must run after the state commits. */
  readonly effects: readonly PanelEffect[]
}
