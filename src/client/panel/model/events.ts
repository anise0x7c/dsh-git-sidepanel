/**
 * Every event the pure panel model accepts.
 */

import type {
  BranchInfo,
  ChangedFile,
  ChangeEntry,
  CommitDetailsCommit,
  CommitFileRow,
  ConflictResolution,
  Failure,
  GraphReferences,
  HistoryResult,
  OutputChannel,
  OutputEntry,
  RemoteBranchInfo,
  RemoteInfo,
  RepositoriesResult,
  RepositorySyncActionEntry,
  StatusResult,
  WatchState,
} from '../../types/domain.ts'
import type { ChangeGroupMode } from '../change-groups.ts'
import type { CommitMode } from '../commit-mode.ts'
import type { ConfirmState } from '../confirm.ts'
import type { PickerBranchChoice } from '../picker-branches.ts'
import type { InitDialogValues } from '../scm-dialog.ts'
import type { ScmListItems } from '../scm-lists.ts'
import type { CommitMenuInvoker, PanelSurfaceEvent, ReferencePrompt } from './state.ts'

/** Repository identity the panel switched to or refreshed. */
export interface RepositoryChangedEvent {
  readonly type: 'repository/changed'
  readonly key: string | null
  readonly repoId: string | null
}

/** Events that change only the panel surfaces. */
export interface SurfacesEvent {
  readonly type: 'surfaces/event'
  readonly event: PanelSurfaceEvent
}

/** Commit-message draft change for the selected repository. */
export interface MessageSetEvent {
  readonly type: 'changes/message-set'
  readonly text: string
  /** Target repository root; defaults to the active repository. */
  readonly repoKey?: string
}

/** Direct failure set/clear for synchronous UI and adapters. */
export interface FailureSetEvent {
  readonly type: 'changes/failure-set'
  readonly failure: Failure | null
}

/** Open or close the confirmation prompt, guarded by the busy lock. */
export interface ConfirmRequestedEvent {
  readonly type: 'changes/confirm-requested'
  readonly confirm: ConfirmState | null
}

/** Open one reference form, guarded by the busy lock. */
export interface ReferenceRequestedEvent {
  readonly type: 'changes/reference-requested'
  readonly prompt: ReferencePrompt
}

/** Edit one field of the open reference form. */
export interface ReferenceFieldSetEvent {
  readonly type: 'changes/reference-field-set'
  readonly field: 'name' | 'message'
  readonly value: string
}

/** Close the open reference form without running Git. */
export interface ReferenceCloseRequestedEvent {
  readonly type: 'changes/reference-close-requested'
}

/** Submit the open reference form through the busy-locked write path. */
export interface ReferenceSubmitRequestedEvent {
  readonly type: 'changes/reference-submit-requested'
}

/** Check out a commit with a detached HEAD through the busy-locked write path. */
export interface CheckoutDetachedRequestedEvent {
  readonly type: 'changes/checkout-detached-requested'
  readonly oid: string
}

/** Open the output card and clear the previous action failure. */
export interface ShowOutputRequestedEvent {
  readonly type: 'changes/show-output-requested'
}

/** Edit the clone URL of the open form; the folder may follow its suggestion. */
export interface ScmCloneUrlSetEvent {
  readonly type: 'scm/clone-url-set'
  readonly url: string
  /** When true, derive the clone folder from the typed URL. */
  readonly followPath: boolean
}

/** Edit the clone folder of the open form. */
export interface ScmClonePathSetEvent {
  readonly type: 'scm/clone-path-set'
  readonly path: string
}

/** Edit fields of the New Repository form. */
export interface ScmInitSetEvent {
  readonly type: 'scm/init-set'
  readonly patch: Partial<InitDialogValues>
}

/** Edit the name of the create-branch-from or rename-branch form. */
export interface ScmNameSetEvent {
  readonly type: 'scm/name-set'
  readonly name: string
}

/** Edit the tag of the Delete Remote Tag form. */
export interface ScmTagSetEvent {
  readonly type: 'scm/tag-set'
  readonly tag: string
}

/** Edit the ref of the Checkout Commit form. */
export interface ScmRefSetEvent {
  readonly type: 'scm/ref-set'
  readonly ref: string
}

/** Close the open Source Control form without running Git. */
export interface ScmCloseRequestedEvent {
  readonly type: 'scm/close-requested'
}

/** Submit the open Source Control form through the busy-locked write path. */
export interface ScmSubmitRequestedEvent {
  readonly type: 'scm/submit-requested'
}

/** Start one write and atomically take the busy lock. */
export interface OperationStartEvent {
  readonly type: 'changes/operation-start'
  readonly name: string
}

/** Report a write failure for the matching operation. */
export interface WriteFailedEvent {
  readonly type: 'changes/write-failed'
  readonly operationId: number
  readonly epoch: number
  readonly failure: Failure
}

/** Release the busy lock for the matching operation. */
export interface OperationFinishedEvent {
  readonly type: 'changes/operation-finished'
  readonly operationId: number
  readonly epoch: number
}

/** Ask to stage changed-file rows through the busy-locked write path. */
export interface StageRequestedEvent {
  readonly type: 'changes/stage-requested'
  readonly entries: readonly ChangeEntry[]
  /** Target repository root; defaults to the active repository. */
  readonly repoKey?: string
}

/** Ask to unstage changed-file rows through the busy-locked write path. */
export interface UnstageRequestedEvent {
  readonly type: 'changes/unstage-requested'
  readonly entries: readonly ChangeEntry[]
  /** Target repository root; defaults to the active repository. */
  readonly repoKey?: string
}

/** Ask to resolve one unresolved conflict path through the busy-locked write path. */
export interface ResolveConflictRequestedEvent {
  readonly type: 'changes/resolve-conflict-requested'
  readonly path: string
  readonly resolution: ConflictResolution
  /** Target repository root; defaults to the active repository. */
  readonly repoKey?: string
}

/** Ask to add one path to `.gitignore` through the busy-locked write path. */
export interface IgnoreRequestedEvent {
  readonly type: 'changes/ignore-requested'
  readonly path: string
  readonly untracked?: boolean
  /** Target repository root; defaults to the active repository. */
  readonly repoKey?: string
}

/** Ask to commit the current draft in one commit mode. */
export interface CommitRequestedEvent {
  readonly type: 'changes/commit-requested'
  readonly mode: CommitMode
  /** Localized message for the nothing-to-commit refusal. */
  readonly nothingMessage?: string
  /** Target repository root; defaults to the active repository. */
  readonly repoKey?: string
}

/** Accept the open confirmation and start the write it names. */
export interface ConfirmAcceptedEvent {
  readonly type: 'changes/confirm-accepted'
}

/** Record that the running primary write succeeded. */
export interface WriteSucceededEvent {
  readonly type: 'changes/write-succeeded'
  readonly operationId: number
  readonly epoch: number
  readonly result: unknown
}

/** Record that the post-commit push or sync follow-up succeeded. */
export interface WriteFollowUpSucceededEvent {
  readonly type: 'changes/write-followup-succeeded'
  readonly operationId: number
  readonly epoch: number
}

/** Record that the post-commit push or sync follow-up failed. */
export interface WriteFollowUpFailedEvent {
  readonly type: 'changes/write-followup-failed'
  readonly operationId: number
  readonly epoch: number
  readonly failure: Failure
}

/** Ask the model for a commit-message suggestion. */
export interface SuggestionRequestedEvent {
  readonly type: 'changes/suggestion-requested'
  /** Target repository root; defaults to the active repository. */
  readonly repoKey?: string
}

/** Invalidate the current suggestion request, as a commit does. */
export interface SuggestionInvalidatedEvent {
  readonly type: 'changes/suggestion-invalidated'
  /** Only invalidate the request targeting this repository root, when given. */
  readonly repoKey?: string
}

/** Accept a suggestion answer for its repository generation and request id. */
export interface SuggestionSucceededEvent {
  readonly type: 'changes/suggestion-succeeded'
  readonly repoKey: string
  readonly epoch: number
  readonly requestId: number
  readonly message: string
}

/** Record a suggestion failure for its repository generation and request id. */
export interface SuggestionFailedEvent {
  readonly type: 'changes/suggestion-failed'
  readonly repoKey: string
  readonly epoch: number
  readonly requestId: number
  readonly failure: Failure
}

/** Undo a generated suggestion while the draft still holds its answer. */
export interface MessageUndoRequestedEvent {
  readonly type: 'changes/message-undo-requested'
  readonly repoKey: string
  readonly expectedMessage: string
  readonly restoreMessage: string
}

/** Expand one commit and start its file-list read. */
export interface ExpansionOpenEvent {
  readonly type: 'expansion/open-requested'
  readonly oid: string
}

/** Collapse one expanded commit. */
export interface ExpansionCloseEvent {
  readonly type: 'expansion/close-requested'
  readonly oid: string
}

/** Read an expanded commit's file list again. */
export interface ExpansionRetryEvent {
  readonly type: 'expansion/retry-requested'
  readonly oid: string
}

/** Drop every expanded commit. */
export interface ExpansionClearEvent {
  readonly type: 'expansion/clear'
}

/** Accept one expanded commit's file-list answer. */
export interface ExpansionLoadedEvent {
  readonly type: 'expansion/load-succeeded'
  readonly repoKey: string | null
  readonly oid: string
  readonly requestId: number
  readonly epoch: number
  readonly files: readonly CommitFileRow[]
  readonly truncated: boolean
}

/** Record one expanded commit's failed file-list read. */
export interface ExpansionFailedEvent {
  readonly type: 'expansion/load-failed'
  readonly repoKey: string | null
  readonly oid: string
  readonly requestId: number
  readonly epoch: number
  readonly failure: Failure
}

/** Start one branch-list read. */
export interface BranchesLoadStartedEvent {
  readonly type: 'branches/load-started'
  readonly repoKey: string
  readonly epoch: number
}

/** Accept the current branch-list read. */
export interface BranchesLoadedEvent {
  readonly type: 'branches/loaded'
  readonly repoKey: string
  readonly requestId: number
  readonly epoch: number
  readonly branches: readonly BranchInfo[]
  readonly remoteBranches: readonly RemoteBranchInfo[]
}

/** Record the current branch-list read's failure. */
export interface BranchesFailedEvent {
  readonly type: 'branches/load-failed'
  readonly repoKey: string
  readonly requestId: number
  readonly epoch: number
  readonly failure: Failure
}

/** Release the loading flag of one branch-list read. */
export interface BranchesFinishedEvent {
  readonly type: 'branches/load-finished'
  readonly repoKey: string
  readonly requestId: number
  readonly epoch: number
}

/** Drop the cached branch list and invalidate its in-flight read. */
export interface BranchesResetEvent {
  readonly type: 'branches/reset'
}

/** Identity and request id of one Source Control menu list read round. */
export interface ScmListsRoundScope {
  readonly repoKey: string | null
  readonly repoId: string | null
  readonly epoch: number
  readonly requestId: number
}

/** Start one Source Control menu list read round. */
export interface ScmListsLoadStartedEvent {
  readonly type: 'scmLists/load-started'
  readonly repoKey: string | null
  readonly repoId: string | null
  readonly epoch: number
}

/** Ask the model to reload every Source Control menu list. */
export interface ScmListsReloadRequestedEvent {
  readonly type: 'scmLists/reload-requested'
}

/** Accept the branch read that fills both branch lists at once. */
export interface ScmListsBranchesLoadedEvent extends ScmListsRoundScope {
  readonly type: 'scmLists/branches-loaded'
  readonly branches: readonly BranchInfo[]
  readonly remoteBranches: readonly RemoteBranchInfo[]
}

/** Record a failed branch read for both branch lists. */
export interface ScmListsBranchesFailedEvent extends ScmListsRoundScope {
  readonly type: 'scmLists/branches-failed'
  readonly failure: Failure
}

/** Clear the branch loading flags after a cancelled branch read. */
export interface ScmListsBranchesFinishedEvent extends ScmListsRoundScope {
  readonly type: 'scmLists/branches-finished'
}

/** Accept one independent tag, stash or remote list. */
export type ScmListsLoadedEvent = {
  readonly [Key in 'tags' | 'stashes' | 'remotes']: ScmListsRoundScope & {
    readonly type: 'scmLists/loaded'
    readonly key: Key
    readonly items: readonly ScmListItems[Key][]
  }
}['tags' | 'stashes' | 'remotes']

/** Record one failed tag, stash or remote list. */
export type ScmListsFailedEvent = {
  readonly [Key in 'tags' | 'stashes' | 'remotes']: ScmListsRoundScope & {
    readonly type: 'scmLists/failed'
    readonly key: Key
    readonly failure: Failure
  }
}['tags' | 'stashes' | 'remotes']

/** Clear one list's loading flag after a cancelled read. */
export type ScmListsFinishedEvent = {
  readonly [Key in 'tags' | 'stashes' | 'remotes']: ScmListsRoundScope & {
    readonly type: 'scmLists/finished'
    readonly key: Key
  }
}['tags' | 'stashes' | 'remotes']

/** Check out one local branch from a menu command. */
export interface BranchCheckoutRequestedEvent {
  readonly type: 'branches/checkout-requested'
  readonly branch: string
}

/** Check out one branch choice from the toolbar picker. */
export interface PickerCheckoutRequestedEvent {
  readonly type: 'branches/picker-checkout-requested'
  readonly choice: PickerBranchChoice
}

/** Collapse or expand one folder of one change group. */
export interface FolderToggledEvent {
  readonly type: 'changeView/folder-toggled'
  readonly mode: ChangeGroupMode
  readonly path: string
}

/** Expand every change-group folder again. */
export interface FoldersResetEvent {
  readonly type: 'changeView/folders-reset'
}

/** Start one repository discovery read. */
export interface DiscoveryLoadStartedEvent {
  readonly type: 'discovery/load-started'
}

/** Apply the newest repository discovery answer. */
export interface DiscoveryLoadSucceededEvent {
  readonly type: 'discovery/load-succeeded'
  readonly requestId: number
  readonly value: RepositoriesResult
  readonly prefer?: string
}

/** Record the newest repository discovery read's failure. */
export interface DiscoveryLoadFailedEvent {
  readonly type: 'discovery/load-failed'
  readonly requestId: number
  readonly failure: Failure
}

/** Finish a cancelled repository discovery read without a failure. */
export interface DiscoveryLoadCancelledEvent {
  readonly type: 'discovery/load-cancelled'
  readonly requestId: number
}

/** Select one listed repository from the toolbar picker or menus. */
export interface DiscoverySelectRequestedEvent {
  readonly type: 'discovery/select-requested'
  readonly repoId: string
}

/** Replace or extend the multi-repository Workspace selection. */
export interface DiscoverySelectionRequestedEvent {
  readonly type: 'discovery/selection-requested'
  /** Canonical roots to include in the Workspace view. */
  readonly repoKeys: readonly string[]
  /** Canonical root of the active repository shown in the graph. */
  readonly activeKey: string
}

/** Start one status read for a non-active selected repository. */
export interface WorkspaceStatusLoadStartedEvent {
  readonly type: 'workspace/status-load-started'
  readonly repoKey: string
  readonly silent: boolean
}

/** Queue a follow-up behind the workspace status read of one repository. */
export interface WorkspaceStatusQueuedEvent {
  readonly type: 'workspace/status-queued'
  readonly repoKey: string
  readonly requestId: number
}

/** Accept one workspace status read's answer. */
export interface WorkspaceStatusLoadedEvent {
  readonly type: 'workspace/status-loaded'
  readonly repoKey: string
  readonly requestId: number
  readonly status: StatusResult
  readonly done: boolean
}

/** Record one workspace status read's failure. */
export interface WorkspaceStatusLoadFailedEvent {
  readonly type: 'workspace/status-load-failed'
  readonly repoKey: string
  readonly requestId: number
  readonly failure: Failure
  readonly done: boolean
}

/** Finish a cancelled workspace status read queue. */
export interface WorkspaceStatusFinishedEvent {
  readonly type: 'workspace/status-finished'
  readonly repoKey: string
  readonly requestId: number
}

/** Open, switch or close the commit action menu of one selected repository. */
export interface WorkspaceCommitMenuToggledEvent {
  readonly type: 'workspace/commit-menu-toggled'
  readonly repoKey: string
}

/** Start one status read round. */
export interface StatusLoadStartedEvent {
  readonly type: 'status/load-started'
  readonly repoKey: string
  readonly epoch: number
  readonly silent: boolean
}

/** Queue a follow-up behind the active status read. */
export interface StatusQueuedEvent {
  readonly type: 'status/queued'
  readonly repoKey: string
  readonly epoch: number
  readonly requestId: number
}

/** Accept one status read's answer. */
export interface StatusLoadedEvent {
  readonly type: 'status/loaded'
  readonly repoKey: string
  readonly epoch: number
  readonly requestId: number
  readonly status: StatusResult
  readonly done: boolean
}

/** Record one status read round's failure. */
export interface StatusLoadFailedEvent {
  readonly type: 'status/load-failed'
  readonly repoKey: string
  readonly epoch: number
  readonly requestId: number
  readonly failure: Failure
  readonly done: boolean
}

/** Finish the active status read queue after a cancelled request. */
export interface StatusFinishedEvent {
  readonly type: 'status/finished'
  readonly repoKey: string
  readonly epoch: number
  readonly requestId: number
}

/** Set or clear the status failure for explicit retry or synchronous UI. */
export interface StatusFailureSetEvent {
  readonly type: 'status/failure-set'
  readonly failure: Failure | null
}

/** Start the newest commit-history page read. */
export interface HistoryGraphStartedEvent {
  readonly type: 'history/graph-started'
  readonly repoKey: string
  readonly epoch: number
}

/** Accept the newest commit-history page. */
export interface HistoryGraphLoadedEvent {
  readonly type: 'history/graph-loaded'
  readonly repoKey: string
  readonly epoch: number
  readonly generation: number
  readonly value: HistoryResult
}

/** Record the newest commit-history page failure. */
export interface HistoryGraphFailedEvent {
  readonly type: 'history/graph-failed'
  readonly repoKey: string
  readonly epoch: number
  readonly generation: number
  readonly failure: Failure
}

/** Start one reference refresh. */
export interface HistoryReferencesStartedEvent {
  readonly type: 'history/references-started'
  readonly repoKey: string
  readonly epoch: number
}

/** Accept one reference refresh. */
export interface HistoryReferencesLoadedEvent {
  readonly type: 'history/references-loaded'
  readonly repoKey: string
  readonly epoch: number
  readonly generation: number
  readonly requestId: number
  readonly references: GraphReferences
}

/** Ask to append the next earlier page of commits. */
export interface HistoryMoreRequestedEvent {
  readonly type: 'history/more-requested'
  readonly repoKey: string
  readonly epoch: number
}

/** Accept one earlier page of commits. */
export interface HistoryMoreLoadedEvent {
  readonly type: 'history/more-loaded'
  readonly repoKey: string
  readonly epoch: number
  readonly generation: number
  readonly requestId: number
  readonly value: HistoryResult
}

/** Record one earlier page failure. */
export interface HistoryMoreFailedEvent {
  readonly type: 'history/more-failed'
  readonly repoKey: string
  readonly epoch: number
  readonly generation: number
  readonly requestId: number
  readonly failure: Failure
}

/** Clear history without a repository. */
export interface HistoryClearedEvent {
  readonly type: 'history/cleared'
}

/** Start one watch subscription request. */
export interface LiveSubscribeStartedEvent {
  readonly type: 'live/subscribe-started'
  readonly repoKey: string
  readonly epoch: number
}

/** Accept one watch subscription answer. */
export interface LiveSubscribeSucceededEvent {
  readonly type: 'live/subscribe-succeeded'
  readonly repoKey: string
  readonly epoch: number
  readonly requestId: number
  readonly result: WatchState
}

/** Record one watch subscription failure or cancellation. */
export interface LiveSubscribeFailedEvent {
  readonly type: 'live/subscribe-failed'
  readonly repoKey: string
  readonly epoch: number
  readonly requestId: number
  readonly cause: unknown
}

/** Start one watch counter poll. */
export interface LivePollStartedEvent {
  readonly type: 'live/poll-started'
  readonly repoKey: string
  readonly epoch: number
}

/** Classify one watch counter poll answer. */
export interface LivePollSucceededEvent {
  readonly type: 'live/poll-succeeded'
  readonly repoKey: string
  readonly epoch: number
  readonly requestId: number
  readonly result: WatchState
}

/** Record one watch counter poll failure. */
export interface LivePollFailedEvent {
  readonly type: 'live/poll-failed'
  readonly repoKey: string
  readonly epoch: number
  readonly requestId: number
  readonly cause: unknown
}

/** Release the poll lock after its read and refresh finished. */
export interface LivePollFinishedEvent {
  readonly type: 'live/poll-finished'
  readonly repoKey: string
  readonly epoch: number
  readonly requestId: number
}

/** Suspend live watch state when there is no selected repository. */
export interface LiveSuspendedEvent {
  readonly type: 'live/suspended'
}

/** Ask for a fresh read of the configured remote list. */
export interface RemoteReadRequestedEvent {
  readonly type: 'remote/read-requested'
}

/** Start one remote-list read for a repository generation. */
export interface RemoteLoadStartedEvent {
  readonly type: 'remote/load-started'
  readonly repoKey: string
  readonly epoch: number
}

/** Accept one remote-list read answer. */
export interface RemoteLoadedEvent {
  readonly type: 'remote/loaded'
  readonly repoKey: string
  readonly epoch: number
  readonly requestId: number
  readonly remotes: readonly RemoteInfo[]
}

/** Record one failed remote-list read. */
export interface RemoteLoadFailedEvent {
  readonly type: 'remote/load-failed'
  readonly repoKey: string
  readonly epoch: number
  readonly requestId: number
  readonly failure: Failure
}

/** Release the loading flag of one remote-list read. */
export interface RemoteLoadFinishedEvent {
  readonly type: 'remote/load-finished'
  readonly repoKey: string
  readonly epoch: number
  readonly requestId: number
}

/** Edit one field of the open remote form. */
export interface RemoteFieldSetEvent {
  readonly type: 'remote/field-set'
  readonly field: 'name' | 'url'
  readonly value: string
}

/** Open the Add Remote form without a read. */
export interface RemoteAddRequestedEvent {
  readonly type: 'remote/add-requested'
}

/** Read the configured remotes, then open the Remove Remote form. */
export interface RemoteRemoveRequestedEvent {
  readonly type: 'remote/remove-requested'
}

/** Start the Publish Branch flow. */
export interface RemotePublishRequestedEvent {
  readonly type: 'remote/publish-requested'
}

/** Close the open remote form without running Git. */
export interface RemoteCloseRequestedEvent {
  readonly type: 'remote/close-requested'
}

/** Submit the open remote form through the busy-locked write path. */
export interface RemoteSubmitRequestedEvent {
  readonly type: 'remote/submit-requested'
}

/** Remote branch command kinds the graph controls and the SCM menu run. */
export type RemoteCommandKind =
  | 'fetch'
  | 'fetch-prune'
  | 'fetch-all'
  | 'pull'
  | 'pull-rebase'
  | 'push'
  | 'sync'
  | 'pull-from'
  | 'push-to'
  | 'push-tags'

/** Ask for one remote branch command through the busy lock. */
export interface RemoteCommandRequestedEvent {
  readonly type: 'remote/command-requested'
  readonly command: RemoteCommandKind
  /** Remote name of a targeted remote command, when it needs one. */
  readonly remote?: string
  /** Remote branch name of a pull-from command, when it needs one. */
  readonly branch?: string
  /** Display name of a remote-tracking branch for its notice. */
  readonly name?: string
}

/** Report whether the Repositories partition is shown. */
export interface RepositorySyncVisibilitySetEvent {
  readonly type: 'repository-sync/visibility-set'
  readonly visible: boolean
}

/** Accept the current sync-state read answer. */
export interface RepositorySyncLoadedEvent {
  readonly type: 'repository-sync/loaded'
  readonly requestId: number
  readonly actions: readonly RepositorySyncActionEntry[]
}

/** Record that the current sync-state read failed while keeping requested rows. */
export interface RepositorySyncLoadFailedEvent {
  readonly type: 'repository-sync/load-failed'
  readonly requestId: number
}

/** Release the loading flag of a cancelled or caller-less sync-state read. */
export interface RepositorySyncLoadFinishedEvent {
  readonly type: 'repository-sync/load-finished'
  readonly requestId: number
}

/** Accept the current commit-details read for its selection and scope. */
export interface CommitDetailsLoadedEvent {
  readonly type: 'commit-details/loaded'
  readonly repoKey: string | null
  readonly epoch: number
  readonly selectionId: number
  readonly requestId: number
  readonly commit: CommitDetailsCommit | null
  readonly files: readonly ChangedFile[]
  readonly truncated: boolean
}

/** Record the current commit-details read's failure. */
export interface CommitDetailsFailedEvent {
  readonly type: 'commit-details/failed'
  readonly repoKey: string | null
  readonly epoch: number
  readonly selectionId: number
  readonly requestId: number
  readonly failure: Failure
}

/** Retry the failed details read for one still-current selection. */
export interface CommitDetailsRetryRequestedEvent {
  readonly type: 'commit-details/retry-requested'
  readonly selectionId: number
}

/** Collapse or expand one folder of the current selection's tree. */
export interface CommitDetailsFolderToggledEvent {
  readonly type: 'commit-details/folder-toggled'
  readonly selectionId: number
  readonly path: string
}

/** Report whether the panel tab is visible to output polling. */
export interface OutputVisibilitySetEvent {
  readonly type: 'output/visibility-set'
  readonly visible: boolean
}

/** Read entries newer than one channel's cursor again. */
export interface OutputRefreshRequestedEvent {
  readonly type: 'output/refresh-requested'
  readonly channel: OutputChannel
}

/** Clear one channel's Session log. */
export interface OutputClearRequestedEvent {
  readonly type: 'output/clear-requested'
  readonly channel: OutputChannel
}

/** One poll tick of the visibly active output channel. */
export interface OutputPollTickEvent {
  readonly type: 'output/poll-tick'
  readonly channel: OutputChannel
  readonly pollId: number
}

/** Accept one output read answer for its channel and request. */
export interface OutputLoadedEvent {
  readonly type: 'output/loaded'
  readonly channel: OutputChannel
  readonly requestId: number
  readonly entries: readonly OutputEntry[]
  readonly cursor?: number
  readonly truncated: boolean
}

/** Record one failed output read. */
export interface OutputLoadFailedEvent {
  readonly type: 'output/load-failed'
  readonly channel: OutputChannel
  readonly requestId: number
  readonly failure: Failure
}

/** Finish one cancelled output read without reporting a failure. */
export interface OutputLoadCancelledEvent {
  readonly type: 'output/load-cancelled'
  readonly channel: OutputChannel
  readonly requestId: number
}

/** Accept the current clear of one output channel. */
export interface OutputClearedEvent {
  readonly type: 'output/cleared'
  readonly channel: OutputChannel
  readonly clearId: number
}

/** Record one failed output clear. */
export interface OutputClearFailedEvent {
  readonly type: 'output/clear-failed'
  readonly channel: OutputChannel
  readonly clearId: number
  readonly failure: Failure
}

/** One Source Control menu command the pure model decides and runs. */
export type ScmMenuCommand =
  | { readonly kind: 'merge'; readonly ref: string }
  | { readonly kind: 'rebase'; readonly ref: string }
  | { readonly kind: 'abort-rebase' }
  | { readonly kind: 'abort-merge' }
  | { readonly kind: 'stash' }
  | { readonly kind: 'stash-untracked' }
  | { readonly kind: 'stash-staged' }
  | { readonly kind: 'apply-latest-stash' }
  | { readonly kind: 'apply-stash'; readonly ref: string }
  | { readonly kind: 'pop-latest-stash' }
  | { readonly kind: 'pop-stash'; readonly ref: string }
  | { readonly kind: 'checkout'; readonly branch: string }
  | {
      readonly kind: 'checkout-remote'
      readonly remote: string
      readonly branch: string
      readonly name: string
    }
  | { readonly kind: 'checkout-ref'; readonly ref: string }
  | { readonly kind: 'stage-all' }
  | { readonly kind: 'unstage-all' }
  | { readonly kind: 'discard-all' }
  | {
      readonly kind: 'delete-remote-branch'
      readonly remote: string
      readonly branch: string
    }
  | { readonly kind: 'undo-commit' }
  | { readonly kind: 'drop-stash'; readonly ref: string }
  | { readonly kind: 'drop-all-stashes'; readonly count: number }
  | { readonly kind: 'delete-tag'; readonly tag: string }
  | { readonly kind: 'clone' }
  | { readonly kind: 'init' }
  | { readonly kind: 'checkout-commit' }
  | { readonly kind: 'create-branch-from'; readonly source: string }
  | { readonly kind: 'rename-branch' }
  | { readonly kind: 'delete-remote-tag'; readonly remote: string }
  | { readonly kind: 'create-branch'; readonly invoker: CommitMenuInvoker | null }
  | { readonly kind: 'create-tag'; readonly invoker: CommitMenuInvoker | null }
  | {
      readonly kind: 'delete-branch'
      readonly branch: string
      readonly invoker: CommitMenuInvoker | null
    }

/** Ask the model to decide and run one Source Control menu command. */
export interface ScmCommandRequestedEvent {
  readonly type: 'scm/command-requested'
  readonly command: ScmMenuCommand
}

/** Every event the panel model accepts. */
export type PanelEvent =
  | RepositoryChangedEvent
  | SurfacesEvent
  | MessageSetEvent
  | FailureSetEvent
  | ConfirmRequestedEvent
  | ReferenceRequestedEvent
  | ReferenceFieldSetEvent
  | ReferenceCloseRequestedEvent
  | ReferenceSubmitRequestedEvent
  | CheckoutDetachedRequestedEvent
  | ShowOutputRequestedEvent
  | ScmCloneUrlSetEvent
  | ScmClonePathSetEvent
  | ScmInitSetEvent
  | ScmNameSetEvent
  | ScmTagSetEvent
  | ScmRefSetEvent
  | ScmCloseRequestedEvent
  | ScmSubmitRequestedEvent
  | OperationStartEvent
  | WriteFailedEvent
  | OperationFinishedEvent
  | StageRequestedEvent
  | UnstageRequestedEvent
  | ResolveConflictRequestedEvent
  | IgnoreRequestedEvent
  | CommitRequestedEvent
  | ConfirmAcceptedEvent
  | WriteSucceededEvent
  | WriteFollowUpSucceededEvent
  | WriteFollowUpFailedEvent
  | SuggestionRequestedEvent
  | SuggestionInvalidatedEvent
  | SuggestionSucceededEvent
  | SuggestionFailedEvent
  | MessageUndoRequestedEvent
  | ExpansionOpenEvent
  | ExpansionCloseEvent
  | ExpansionRetryEvent
  | ExpansionClearEvent
  | ExpansionLoadedEvent
  | ExpansionFailedEvent
  | BranchesLoadStartedEvent
  | BranchesLoadedEvent
  | BranchesFailedEvent
  | BranchesFinishedEvent
  | BranchesResetEvent
  | ScmListsLoadStartedEvent
  | ScmListsReloadRequestedEvent
  | ScmListsBranchesLoadedEvent
  | ScmListsBranchesFailedEvent
  | ScmListsBranchesFinishedEvent
  | ScmListsLoadedEvent
  | ScmListsFailedEvent
  | ScmListsFinishedEvent
  | BranchCheckoutRequestedEvent
  | PickerCheckoutRequestedEvent
  | FolderToggledEvent
  | FoldersResetEvent
  | DiscoveryLoadStartedEvent
  | DiscoveryLoadSucceededEvent
  | DiscoveryLoadFailedEvent
  | DiscoveryLoadCancelledEvent
  | DiscoverySelectRequestedEvent
  | DiscoverySelectionRequestedEvent
  | WorkspaceStatusLoadStartedEvent
  | WorkspaceStatusQueuedEvent
  | WorkspaceStatusLoadedEvent
  | WorkspaceStatusLoadFailedEvent
  | WorkspaceStatusFinishedEvent
  | WorkspaceCommitMenuToggledEvent
  | StatusLoadStartedEvent
  | StatusQueuedEvent
  | StatusLoadedEvent
  | StatusLoadFailedEvent
  | StatusFinishedEvent
  | StatusFailureSetEvent
  | HistoryGraphStartedEvent
  | HistoryGraphLoadedEvent
  | HistoryGraphFailedEvent
  | HistoryReferencesStartedEvent
  | HistoryReferencesLoadedEvent
  | HistoryMoreRequestedEvent
  | HistoryMoreLoadedEvent
  | HistoryMoreFailedEvent
  | HistoryClearedEvent
  | LiveSubscribeStartedEvent
  | LiveSubscribeSucceededEvent
  | LiveSubscribeFailedEvent
  | LivePollStartedEvent
  | LivePollSucceededEvent
  | LivePollFailedEvent
  | LivePollFinishedEvent
  | LiveSuspendedEvent
  | RemoteReadRequestedEvent
  | RemoteLoadStartedEvent
  | RemoteLoadedEvent
  | RemoteLoadFailedEvent
  | RemoteLoadFinishedEvent
  | RemoteFieldSetEvent
  | RemoteAddRequestedEvent
  | RemoteRemoveRequestedEvent
  | RemotePublishRequestedEvent
  | RemoteCloseRequestedEvent
  | RemoteSubmitRequestedEvent
  | RemoteCommandRequestedEvent
  | ScmCommandRequestedEvent
  | RepositorySyncVisibilitySetEvent
  | RepositorySyncLoadedEvent
  | RepositorySyncLoadFailedEvent
  | RepositorySyncLoadFinishedEvent
  | CommitDetailsLoadedEvent
  | CommitDetailsFailedEvent
  | CommitDetailsRetryRequestedEvent
  | CommitDetailsFolderToggledEvent
  | OutputVisibilitySetEvent
  | OutputRefreshRequestedEvent
  | OutputClearRequestedEvent
  | OutputPollTickEvent
  | OutputLoadedEvent
  | OutputLoadFailedEvent
  | OutputLoadCancelledEvent
  | OutputClearedEvent
  | OutputClearFailedEvent
