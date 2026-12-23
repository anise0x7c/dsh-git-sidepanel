/**
 * Pure panel model: state tree, events, effects and transitions.
 *
 * No React, no request layer, no locale and no timers. Async work and DOM
 * lifecycles stay in hooks and the effect runtime; this module only decides
 * what state means and what effect (if any) a transition asks for.
 */

import { MAX_LOADED_HISTORY_COMMITS, MAX_OUTPUT_LINES } from '../constants.ts'
import { isStaged, isUnstaged } from '../git/format.ts'
import type {
  BranchInfo,
  ChangedFile,
  ChangeEntry,
  CommitDetailsCommit,
  CommitFileRow,
  CommitSummary,
  DiscardEntry,
  Failure,
  FileActionEntry,
  GraphReferences,
  HistoryResult,
  InitObjectFormat,
  OutputChannel,
  OutputEntry,
  RemoteBranchInfo,
  RemoteInfo,
  RepositoriesResult,
  RepositoryEntry,
  RepositoryStatus,
  RepositorySyncActionEntry,
  StatusResult,
  WatchState,
} from '../types/domain.ts'
import { discardEntries, fileActionEntries } from './change-confirm.ts'
import type { ChangeGroupMode } from './change-groups.ts'
import type { CollapsedFolders } from './change-view.ts'
import { NO_COLLAPSED_FOLDERS, toggleCollapsedFolder } from './change-view.ts'
import { REMOTE_NOTICE_KEYS } from './commands/remote.ts'
import type { CommitMode } from './commit-mode.ts'
import { commitAmends, commitSignsOff, commitStagesAll } from './commit-mode.ts'
import type { ConfirmState } from './confirm.ts'
import { checkoutChoice, type PickerBranchChoice } from './picker-branches.ts'
import type { RemoteDialogState } from './remote-dialog.ts'
import {
  normalizeRepositorySyncStates,
  type RepositoryRowSyncState,
  rememberRepositorySyncState,
  repositorySyncState,
  retainRepositorySyncStates,
  sameRepositorySyncState,
} from './repository-sync.ts'
import { cloneFolderName, type InitDialogValues, type ScmDialogState } from './scm-dialog.ts'
import {
  cancelScmListsLoading,
  EMPTY_SCM_MENU_DATA,
  type ScmListItems,
  type ScmMenuData,
  scmListsReducer,
} from './scm-lists.ts'
import type { PanelSurfaces, SurfaceEvent } from './surfaces.ts'
import { transitionSurfaces } from './surfaces.ts'

/** Open dialog for a graph operation, with editable fields where applicable. */
export type CommitMenuDialog =
  | { readonly kind: 'createBranch'; readonly oid: string; readonly name: string }
  | {
      readonly kind: 'createTag'
      readonly oid: string
      readonly name: string
      readonly message: string
    }
  | { readonly kind: 'deleteBranch'; readonly branch: string }

/** A commit row that can regain focus after its dialog closes. */
export interface CommitMenuInvoker {
  /** Bring the originating row back into the keyboard order. */
  focus(): void
  /** Detached rows cannot be focused after a graph refresh. */
  readonly isConnected?: boolean
}

/** One reference form together with the row that opened it and its identity. */
export interface ReferencePrompt {
  /** Editable fields of the running operation. */
  readonly dialog: CommitMenuDialog
  /** Row that opened the form, or null when no row can take focus back. */
  readonly invoker: CommitMenuInvoker | null
  /** Stable identity; editing a field keeps it, a new form replaces it. */
  readonly id: symbol
}

/** The active operation prompt, or null. */
export type PanelPrompt =
  | { readonly kind: 'confirm'; readonly value: ConfirmState }
  | { readonly kind: 'reference'; readonly value: ReferencePrompt }
  | { readonly kind: 'remote'; readonly value: RemoteDialogState; readonly id: symbol }
  | { readonly kind: 'scm'; readonly value: ScmDialogState; readonly id: symbol }
  | { readonly kind: 'picker' }

/** One panel surface state. */
export type PanelSurfaceState = PanelSurfaces<PanelPrompt, CommitSummary, OutputChannel>

/** One event the panel surfaces transition on. */
export type PanelSurfaceEvent = SurfaceEvent<PanelPrompt, CommitSummary, OutputChannel>

/** Repository identity of the selected repository and its logical generation. */
export interface RepositoryIdentitySlice {
  /** Stable canonical root, or null outside a repository. */
  readonly key: string | null
  /** Current Host-assigned identity, or null outside a repository. */
  readonly repoId: string | null
  /** Generation of the logical repository; only a key change advances it. */
  readonly epoch: number
}

/** One running write that holds the panel's single busy lock. */
export interface ActiveOperation {
  /** Monotonic operation id; stale results never clear a newer lock. */
  readonly id: number
  /** Operation name shown while it runs. */
  readonly name: string
  /** Repository generation the operation started in. */
  readonly epoch: number
}

/** Change-action state, draft text and failures. */
export interface ChangesSlice {
  /** Active write, or null while idle. */
  readonly busy: ActiveOperation | null
  /** Last allocated operation id; it only ever increases. */
  readonly lastOperationId: number
  /** Commit-message drafts keyed by canonical repository root. */
  readonly drafts: Readonly<Record<string, string>>
  /** Failed action, or null. */
  readonly actionFailure: Failure | null
}

/** Localized notice descriptor an effect asks the runtime to resolve. */
export interface NoticeSpec {
  /** Locale key of the notice. */
  readonly key: string
  /** Interpolation values for the notice. */
  readonly params?: Readonly<Record<string, string | number>>
}

/** Identity and scope of one accepted write operation. */
export interface WriteScope {
  /** Canonical repository root at issue time. */
  readonly repoKey: string | null
  /** Host-assigned identity at issue time. */
  readonly repoId: string | null
  /** Logical repository generation at issue time. */
  readonly epoch: number
  /** Busy lock id the write owns. */
  readonly operationId: number
}

/** One Host write the write runtime executes behind the busy lock. */
export type WriteCommand =
  | { readonly kind: 'stage'; readonly entries: readonly FileActionEntry[] }
  | { readonly kind: 'unstage'; readonly entries: readonly FileActionEntry[] }
  | { readonly kind: 'ignore'; readonly path: string }
  | {
      readonly kind: 'discard'
      readonly side: 'worktree'
      readonly entries: readonly DiscardEntry[]
    }
  | {
      readonly kind: 'commit'
      readonly mode: CommitMode
      readonly message: string
      readonly stageAll: boolean
      readonly amend: boolean
      readonly signoff: boolean
    }
  | { readonly kind: 'undo-commit' }
  | { readonly kind: 'stash-drop'; readonly ref: string }
  | { readonly kind: 'stash-drop-all' }
  | { readonly kind: 'stash'; readonly includeUntracked: boolean; readonly staged: boolean }
  | { readonly kind: 'stash-apply'; readonly ref: string | null }
  | { readonly kind: 'stash-pop'; readonly ref: string | null }
  | { readonly kind: 'merge'; readonly ref: string }
  | { readonly kind: 'rebase'; readonly ref: string }
  | { readonly kind: 'rebase-abort' }
  | { readonly kind: 'fetch-prune' }
  | { readonly kind: 'fetch-all' }
  | { readonly kind: 'pull-from'; readonly remote: string; readonly branch: string }
  | { readonly kind: 'push-to'; readonly remote: string }
  | { readonly kind: 'push-tags' }
  | { readonly kind: 'delete-tag'; readonly tag: string }
  | {
      readonly kind: 'delete-remote-branch'
      readonly remote: string
      readonly branch: string
    }
  | { readonly kind: 'checkout'; readonly branch: string }
  | {
      readonly kind: 'checkout-remote'
      readonly remote: string
      readonly branch: string
    }
  | { readonly kind: 'checkout-detached'; readonly oid: string }
  | {
      readonly kind: 'create-branch'
      readonly oid: string
      readonly name: string
    }
  | { readonly kind: 'delete-branch'; readonly branch: string }
  | {
      readonly kind: 'create-tag'
      readonly oid: string
      readonly name: string
      readonly message: string
    }
  | { readonly kind: 'fetch-all-prune' }
  | { readonly kind: 'pull'; readonly rebase: boolean }
  | { readonly kind: 'push' }
  | { readonly kind: 'sync' }
  | { readonly kind: 'publish'; readonly remote: string }
  | { readonly kind: 'add-remote'; readonly name: string; readonly url: string }
  | { readonly kind: 'remove-remote'; readonly name: string }
  | { readonly kind: 'clone'; readonly url: string; readonly path: string }
  | {
      readonly kind: 'init'
      readonly branch: string
      readonly objectFormat: InitObjectFormat
    }
  | { readonly kind: 'checkout-ref'; readonly ref: string }
  | {
      readonly kind: 'create-branch-from'
      readonly source: string
      readonly name: string
    }
  | { readonly kind: 'rename-branch'; readonly name: string }
  | {
      readonly kind: 'delete-remote-tag'
      readonly remote: string
      readonly tag: string
    }

/** Plan of the one write holding the busy lock, kept for result transitions. */
export interface ActiveWrite {
  /** Busy lock id of the write. */
  readonly operationId: number
  /** Canonical repository root at issue time. */
  readonly repoKey: string | null
  /** Host-assigned identity at issue time. */
  readonly repoId: string | null
  /** Logical repository generation at issue time. */
  readonly epoch: number
  /** The abstract command the runtime executes. */
  readonly command: WriteCommand
  /** Success notice shown after the write, or null. */
  readonly notice: NoticeSpec | null
  /** Whether a success also refreshes history. */
  readonly graph: boolean
  /** Whether a failure refreshes status silently. */
  readonly refreshOnFailure: boolean
  /** Reference prompt that owns this write, or null for other writes. */
  readonly referencePromptId: symbol | null
  /** Remote form prompt that owns this write, or null for other writes. */
  readonly remotePromptId: symbol | null
  /** Source Control form prompt that owns this write, or null for other writes. */
  readonly scmPromptId: symbol | null
  /** Branch cache action after success, or null. */
  readonly branchRefresh: 'reset' | 'reload' | null
}

/** State of the current write plan. */
export interface WriteSlice {
  /** Accepted write plan, or null while idle. */
  readonly active: ActiveWrite | null
}

/** One in-flight commit-message suggestion request. */
export interface PendingSuggestion {
  /** Identity of the suggestion request. */
  readonly requestId: number
  /** Canonical repository root the request was issued for. */
  readonly repoKey: string
  /** Repository generation the request was issued for. */
  readonly epoch: number
  /** Draft text present when generation started. */
  readonly originDraft: string
}

/** Commit-message suggestion state. */
export interface SuggestionSlice {
  /** Last allocated suggestion request id; it only ever increases. */
  readonly lastRequestId: number
  /** Running suggestion request, or null while idle. */
  readonly active: PendingSuggestion | null
}

/** Read state of one expanded commit's file list. */
export interface CommitExpansion {
  /** Whether the file list is being read. */
  readonly loading: boolean
  /** Failed read, or null. */
  readonly failure: Failure | null
  /** Changed files sorted by path, empty until the read answers. */
  readonly files: readonly CommitFileRow[]
  /** Whether the Host capped the file list. */
  readonly truncated: boolean
}

/** One expanded commit together with the id of its newest read. */
export interface ExpansionEntry extends CommitExpansion {
  /** Id of the read whose answer this entry accepts. */
  readonly requestId: number
}

/** Expanded commits and their request ids. */
export interface ExpansionSlice {
  /** Expanded commits by full id, in expansion order. */
  readonly expanded: ReadonlyMap<string, ExpansionEntry>
  /** Last allocated commit-file read id. */
  readonly nextRequestId: number
}

/** Cached branch list of the selected repository. */
export interface BranchCacheSlice {
  /** Local branch list, or null before it has loaded. */
  readonly branches: readonly BranchInfo[] | null
  /** Remote-tracking branch list, or null before it has loaded. */
  readonly remoteBranches: readonly RemoteBranchInfo[] | null
  /** Whether the list is loading. */
  readonly loading: boolean
  /** Failed branch-list read, or null. */
  readonly failure: Failure | null
  /** Id of the newest branch-list read. */
  readonly requestId: number
}

/** Cached Source Control menu lists and the id of their newest read round. */
export interface ScmListsSlice {
  /** The five lazy lists behind the menu's disclosures. */
  readonly lists: ScmMenuData
  /** Id of the newest load round; stale answers and cancellations never apply. */
  readonly requestId: number
}

/** Branch fields a publish intent must not cross between click and write. */
export interface RemoteBranchSnapshot {
  /** Current branch at click time. */
  readonly branch: string | null
  /** HEAD commit at click time. */
  readonly headOid: string | null
  /** Upstream at click time. */
  readonly upstream: string | null
}

/** Read-then-act remote request waiting for the newest remote-list read. */
export interface PendingRemoteRequest {
  /** Intent identity stored in `surfaces.remoteIntent`. */
  readonly token: symbol
  /** Which remote prompt the read may open or write for. */
  readonly kind: 'publish' | 'remove'
  /** Branch fields captured by a publish request. */
  readonly branch: RemoteBranchSnapshot | null
}

/** Cached configured remote list of the selected repository. */
export interface RemoteSlice {
  /** Configured remotes, or null before the current generation has one. */
  readonly remotes: readonly RemoteInfo[] | null
  /** Whether a remote-list read is running. */
  readonly loading: boolean
  /** Failed remote-list read, or null. */
  readonly failure: Failure | null
  /** Id of the newest remote-list read; stale answers never apply. */
  readonly requestId: number
  /** Repository generation the cached state belongs to. */
  readonly generation: number
  /** Read-then-act request waiting for the read it started. */
  readonly pending: PendingRemoteRequest | null
}

/** Adaptive sync actions of the repository rows. */
export interface RepositorySyncSlice {
  /** Row actions keyed by repository identity, including the selected live override. */
  readonly actions: ReadonlyMap<string, RepositoryRowSyncState>
  /** Whether the Repositories partition is shown. */
  readonly visible: boolean
  /** Id of the newest sync-state read; stale answers and cancellations never apply. */
  readonly requestId: number
  /** Identities the newest read asked for, used to filter its answer and failure. */
  readonly requestedIds: readonly string[]
  /** Whether the newest read is still in flight. */
  readonly loading: boolean
}

/** The commit metadata and files the Host answered for the selected commit. */
export interface LoadedCommitDetails {
  /** Commit metadata, or null when a malformed answer omitted it. */
  readonly commit: CommitDetailsCommit | null
  /** Changed files in Git's order. */
  readonly files: readonly ChangedFile[]
  /** Whether the Host capped the file list. */
  readonly truncated: boolean
}

/** Commit-details state of the one open details selection. */
export interface CommitDetailsSlice {
  /** Identity of the active selection, or zero while no details card is open. */
  readonly selectionId: number
  /** Last allocated selection id; it only ever increases. */
  readonly lastSelectionId: number
  /** Id of the newest details read; stale answers never apply. */
  readonly requestId: number
  /** Fetched details, or null while loading, before a selection, or on failure. */
  readonly details: LoadedCommitDetails | null
  /** Whether the read for the current selection is running. */
  readonly loading: boolean
  /** Failed details read for the current selection, or null. */
  readonly failure: Failure | null
  /** Folder paths the open details tree hides. */
  readonly collapsedFolders: ReadonlySet<string>
}

/** Cached lines and read lifecycle of one output channel. */
export interface OutputChannelState {
  /** Entries read from the Host, oldest first. */
  readonly lines: readonly OutputEntry[]
  /** Whether a visible read is running. */
  readonly loading: boolean
  /** Failed read or clear. */
  readonly failure: Failure | null
  /** Whether the Host dropped entries the card had not read. */
  readonly truncated: boolean
  /** Cursor for the next read of this channel. */
  readonly cursor: number
  /** Whether a read request of this channel is running. */
  readonly inFlight: boolean
  /** Whether a clear request of this channel is running. */
  readonly clearing: boolean
  /** Whether the channel has any lines cached. */
  readonly hasLines: boolean
  /** Id of the newest read; stale answers never apply. */
  readonly requestId: number
  /** Id of the newest clear; stale clear answers never apply. */
  readonly clearId: number
}

/** All three output channels plus the card's polling lifecycle. */
export interface OutputSlice {
  /** The Git channel. */
  readonly git: OutputChannelState
  /** The AI commit channel. */
  readonly commit: OutputChannelState
  /** The Plugin channel. */
  readonly plugin: OutputChannelState
  /** Whether the panel tab is visible. */
  readonly visible: boolean
  /** Channel currently polling, or null while the card is closed or hidden. */
  readonly pollChannel: OutputChannel | null
  /** Id of the newest poll lifecycle; stale ticks never apply. */
  readonly pollId: number
}

/** Collapsed folders of the three change groups. */
export interface ChangeViewSlice {
  /** Folders each group's tree hides. */
  readonly collapsedFolders: CollapsedFolders
}

/** Selection one discovery answer produced. */
export interface DiscoverySelection {
  /** Host-assigned identity now selected, or null. */
  readonly repoId: string | null
  /** Stable canonical root now selected, or null. */
  readonly key: string | null
}

/** Repository list, selection fallback and discovery lifecycle. */
export interface DiscoverySlice {
  /** Absolute Session working directory, or null before the first answer. */
  readonly sessionDirectory: string | null
  /** Discovered repositories sorted by relative path. */
  readonly repositories: readonly RepositoryEntry[]
  /** Whether a discovery request is running. */
  readonly loading: boolean
  /** Failed discovery read; the previous list and selection stay. */
  readonly failure: Failure | null
  /** Whether a discovery limit left the list incomplete. */
  readonly truncated: boolean
  /** Id of the newest discovery request. */
  readonly requestId: number
  /** Selection waiting for a running write to release the busy lock. */
  readonly pendingSelection: DiscoverySelection | null
  /** Whether the current selection already reported its repository missing. */
  readonly missingReported: boolean
}

/** Status state of the selected repository. */
export interface StatusSlice {
  /** Latest status answer, or null before the first answer. */
  readonly status: StatusResult | null
  /** Whether the visible status load is running. */
  readonly loading: boolean
  /** Failed status read, or null. */
  readonly failure: Failure | null
  /** Id of the newest status request. */
  readonly requestId: number
  /** Whether any status read, including a silent one, is running. */
  readonly inFlight: boolean
  /** Whether a follow-up read is queued behind the active one. */
  readonly queued: boolean
}

/** Commit-history state of the selected repository. */
export interface HistorySlice {
  /** Loaded commits of the current generation, or null before the first answer. */
  readonly graph: readonly CommitSummary[] | null
  /** Checked-out, upstream and base references of the last answer. */
  readonly references: GraphReferences | null
  /** Whether the newest-page load is running. */
  readonly graphLoading: boolean
  /** Failed newest-page load, or null. */
  readonly graphFailure: Failure | null
  /** Whether commits older than the loaded ones remain. */
  readonly hasMore: boolean
  /** Whether older commits exist beyond the Host's total history bound. */
  readonly truncated: boolean
  /** Maximum commits this history allows across all pages. */
  readonly limit: number
  /** Whether an earlier page is loading. */
  readonly moreLoading: boolean
  /** Failed earlier page; loaded rows stay visible. */
  readonly moreFailure: Failure | null
  /** Number of commits the Host returned in the current graph generation. */
  readonly offset: number
  /** Generation of the loaded graph; advances on reloads and repository switches. */
  readonly generation: number
  /** Id of the newest reference refresh. */
  readonly referencesRequestId: number
  /** Id of the newest earlier-page request. */
  readonly moreRequestId: number
}

/** Watch counter baseline of the selected repository. */
export interface SignalBaseline {
  /** Working-tree or index change counter. */
  readonly worktree: number
  /** `HEAD` or reference change counter. */
  readonly references: number
}

/** Live watch subscription and polling state. */
export interface LiveSlice {
  /** Whether the Host is watching this panel's repository. */
  readonly watching: boolean
  /** Counter baseline of the last accepted watch answer, or null. */
  readonly baseline: SignalBaseline | null
  /** Whether the fallback warning was already shown in this episode. */
  readonly fallbackWarned: boolean
  /** Id of the newest subscription watch request. */
  readonly subscribeRequestId: number
  /** Id of the newest poll watch request. */
  readonly pollRequestId: number
  /** Whether a poll and its resulting refresh are running. */
  readonly pollInFlight: boolean
}

/** The panel's single source of truth for the migrated slices. */
export interface PanelState {
  readonly repository: RepositoryIdentitySlice
  readonly surfaces: PanelSurfaceState
  readonly changes: ChangesSlice
  readonly suggestion: SuggestionSlice
  readonly write: WriteSlice
  readonly expansion: ExpansionSlice
  readonly branches: BranchCacheSlice
  readonly scmLists: ScmListsSlice
  readonly remote: RemoteSlice
  readonly repositorySync: RepositorySyncSlice
  readonly details: CommitDetailsSlice
  readonly output: OutputSlice
  readonly changeView: ChangeViewSlice
  readonly discovery: DiscoverySlice
  readonly status: StatusSlice
  readonly history: HistorySlice
  readonly live: LiveSlice
}

/** Initial surface state. */
export const INITIAL_SURFACES: PanelSurfaceState = {
  menu: null,
  prompt: null,
  card: null,
  channel: 'git',
  remoteIntent: null,
}

const INITIAL_CHANGES: ChangesSlice = {
  busy: null,
  lastOperationId: 0,
  drafts: {},
  actionFailure: null,
}

const INITIAL_SUGGESTION: SuggestionSlice = {
  lastRequestId: 0,
  active: null,
}

const INITIAL_WRITE: WriteSlice = {
  active: null,
}

const INITIAL_BRANCHES: BranchCacheSlice = {
  branches: null,
  remoteBranches: null,
  loading: false,
  failure: null,
  requestId: 0,
}

const INITIAL_SCM_LISTS: ScmListsSlice = {
  lists: EMPTY_SCM_MENU_DATA,
  requestId: 0,
}

const INITIAL_REMOTE: RemoteSlice = {
  remotes: null,
  loading: false,
  failure: null,
  requestId: 0,
  generation: 0,
  pending: null,
}

const INITIAL_REPOSITORY_SYNC: RepositorySyncSlice = {
  actions: new Map(),
  visible: false,
  requestId: 0,
  requestedIds: [],
  loading: false,
}

/** No folder is collapsed when a details tree opens. */
export const NO_DETAIL_FOLDERS: ReadonlySet<string> = new Set()

const INITIAL_DETAILS: CommitDetailsSlice = {
  selectionId: 0,
  lastSelectionId: 0,
  requestId: 0,
  details: null,
  loading: false,
  failure: null,
  collapsedFolders: NO_DETAIL_FOLDERS,
}

/** Empty read state of one output channel. */
function initialOutputChannel(): OutputChannelState {
  return {
    lines: [],
    loading: false,
    failure: null,
    truncated: false,
    cursor: 0,
    inFlight: false,
    clearing: false,
    hasLines: false,
    requestId: 0,
    clearId: 0,
  }
}

const INITIAL_OUTPUT: OutputSlice = {
  git: initialOutputChannel(),
  commit: initialOutputChannel(),
  plugin: initialOutputChannel(),
  visible: false,
  pollChannel: null,
  pollId: 0,
}

const INITIAL_DISCOVERY: DiscoverySlice = {
  sessionDirectory: null,
  repositories: [],
  loading: true,
  failure: null,
  truncated: false,
  requestId: 0,
  pendingSelection: null,
  missingReported: false,
}

const INITIAL_STATUS: StatusSlice = {
  status: null,
  loading: false,
  failure: null,
  requestId: 0,
  inFlight: false,
  queued: false,
}

const INITIAL_HISTORY: HistorySlice = {
  graph: null,
  references: null,
  graphLoading: false,
  graphFailure: null,
  hasMore: false,
  truncated: false,
  limit: MAX_LOADED_HISTORY_COMMITS,
  moreLoading: false,
  moreFailure: null,
  offset: 0,
  generation: 0,
  referencesRequestId: 0,
  moreRequestId: 0,
}

const INITIAL_LIVE: LiveSlice = {
  watching: false,
  baseline: null,
  fallbackWarned: false,
  subscribeRequestId: 0,
  pollRequestId: 0,
  pollInFlight: false,
}

/** Initial state of one mounted panel. */
export const INITIAL_PANEL_STATE: PanelState = {
  repository: { key: null, repoId: null, epoch: 0 },
  surfaces: INITIAL_SURFACES,
  changes: INITIAL_CHANGES,
  suggestion: INITIAL_SUGGESTION,
  write: INITIAL_WRITE,
  expansion: { expanded: new Map(), nextRequestId: 0 },
  branches: INITIAL_BRANCHES,
  scmLists: INITIAL_SCM_LISTS,
  remote: INITIAL_REMOTE,
  repositorySync: INITIAL_REPOSITORY_SYNC,
  details: INITIAL_DETAILS,
  output: INITIAL_OUTPUT,
  changeView: { collapsedFolders: NO_COLLAPSED_FOLDERS },
  discovery: INITIAL_DISCOVERY,
  status: INITIAL_STATUS,
  history: INITIAL_HISTORY,
  live: INITIAL_LIVE,
}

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
}

/** Ask to unstage changed-file rows through the busy-locked write path. */
export interface UnstageRequestedEvent {
  readonly type: 'changes/unstage-requested'
  readonly entries: readonly ChangeEntry[]
}

/** Ask to add one path to `.gitignore` through the busy-locked write path. */
export interface IgnoreRequestedEvent {
  readonly type: 'changes/ignore-requested'
  readonly path: string
  readonly untracked?: boolean
}

/** Ask to commit the current draft in one commit mode. */
export interface CommitRequestedEvent {
  readonly type: 'changes/commit-requested'
  readonly mode: CommitMode
  /** Localized message for the nothing-to-commit refusal. */
  readonly nothingMessage?: string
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
}

/** Invalidate the current suggestion request, as a commit does. */
export interface SuggestionInvalidatedEvent {
  readonly type: 'changes/suggestion-invalidated'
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

/**
 * Start one sync-state read for the current list and invalidate older answers.
 * @param state - panel state after the trigger.
 * @param repoIds - shown repository identities in display order.
 * @returns next state and its read effect.
 */
function startRepositorySync(state: PanelState, repoIds: readonly string[]): TransitionResult {
  const requestId = state.repositorySync.requestId + 1
  const requested = [...repoIds]
  return {
    state: {
      ...state,
      repositorySync: {
        ...state.repositorySync,
        requestId,
        requestedIds: requested,
        loading: true,
      },
    },
    effects: [{ type: 'read-repository-sync-states', requestId, repoIds: requested }],
  }
}

/**
 * Invalidate and abort one in-flight sync-state read.
 * @param state - panel state whose read should be cancelled.
 * @returns next state and abort effect, or null when no read is in flight.
 */
function cancelRepositorySync(
  state: PanelState,
): { readonly state: PanelState; readonly effect: CancelRepositorySyncStatesEffect } | null {
  if (!state.repositorySync.loading) return null
  const requestId = state.repositorySync.requestId
  return {
    state: {
      ...state,
      repositorySync: {
        ...state.repositorySync,
        requestId: requestId + 1,
        requestedIds: [],
        loading: false,
      },
    },
    effect: { type: 'cancel-repository-sync-states', requestId },
  }
}

/**
 * Remember the selected repository's live sync state, so switching away keeps
 * the newest sync or publish action instead of the last Host answer.
 * @param state - panel state after a transition.
 * @returns the state with the selected identity's remembered action updated.
 */
function reconcileSelectedRepositorySync(state: PanelState): PanelState {
  const repoId = state.repository.repoId
  if (repoId === null) return state
  const repo = selectCurrentRepo(state)
  if (repo === null) return state
  const current = state.repositorySync.actions.get(repoId)
  const selected = repositorySyncState(repo, state.remote.remotes, current)
  if (sameRepositorySyncState(current, selected)) return state
  return {
    ...state,
    repositorySync: {
      ...state.repositorySync,
      actions: rememberRepositorySyncState(state.repositorySync.actions, repoId, selected),
    },
  }
}

/**
 * Start, replace or cancel the sync-state read when the partition visibility or
 * the repository list changes. Hidden or empty list states read nothing.
 * @param before - state before the transition.
 * @param result - transition result after the core transition.
 * @returns the result with its sync read effect reconciled.
 */
function reconcileRepositorySyncTriggers(
  before: PanelState,
  result: TransitionResult,
): TransitionResult {
  const after = result.state
  const visibilityChanged = before.repositorySync.visible !== after.repositorySync.visible
  const listChanged = before.discovery.repositories !== after.discovery.repositories
  if (!visibilityChanged && !listChanged) return result
  if (!after.repositorySync.visible || after.discovery.repositories.length === 0) {
    const cancelled = cancelRepositorySync(after)
    if (cancelled === null) return result
    return { state: cancelled.state, effects: [...result.effects, cancelled.effect] }
  }
  const started = startRepositorySync(
    after,
    after.discovery.repositories.map((entry) => entry.repoId),
  )
  return {
    state: started.state,
    effects: [...result.effects, ...started.effects],
  }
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

/**
 * Whether a write may start now.
 * @param state - current panel state.
 * @returns true while no write is running.
 */
export function canStartWrite(state: PanelState): boolean {
  return state.changes.busy === null
}

/**
 * Whether the selected repository may switch now.
 * @param state - current panel state.
 * @returns true while no write is running.
 */
export function canSwitchRepository(state: PanelState): boolean {
  return canStartWrite(state)
}

/**
 * Whether the open confirmation may be accepted now.
 * @param state - current panel state.
 * @returns true for an idle panel showing a confirmation.
 */
export function canAcceptConfirm(state: PanelState): boolean {
  return canStartWrite(state) && state.surfaces.prompt?.kind === 'confirm'
}

/**
 * Current commit-message draft of the selected repository.
 * @param state - current panel state.
 * @returns the draft text, or empty outside a repository.
 */
export function selectMessage(state: PanelState): string {
  const key = state.repository.key
  return key === null ? '' : (state.changes.drafts[key] ?? '')
}

/** Select the repository identity slice. */
export const selectRepository = (state: PanelState): RepositoryIdentitySlice => state.repository

/** Select the surfaces slice. */
export const selectSurfaces = (state: PanelState): PanelSurfaceState => state.surfaces

/** Select the changes slice. */
export const selectChanges = (state: PanelState): ChangesSlice => state.changes

/** Select the current busy operation name. */
export const selectBusyName = (state: PanelState): string | null => state.changes.busy?.name ?? null

/** Select the failed action. */
export const selectActionFailure = (state: PanelState): Failure | null =>
  state.changes.actionFailure

/** Select whether the model is writing the current commit message. */
export const selectSuggestionBusy = (state: PanelState): boolean => state.suggestion.active !== null

/** Select the active write plan. */
export const selectWritePlan = (state: PanelState): ActiveWrite | null => state.write.active

/** Select the current repository key. */
export const selectRepositoryKey = (state: PanelState): string | null => state.repository.key

/** Select the current repository generation. */
export const selectRepositoryEpoch = (state: PanelState): number => state.repository.epoch

/** Select the expanded commits map. */
export const selectExpanded = (state: PanelState): ReadonlyMap<string, ExpansionEntry> =>
  state.expansion.expanded

/** Select the branch cache slice. */
export const selectBranches = (state: PanelState): BranchCacheSlice => state.branches

/** Select the Source Control menu lazy-list slice. */
export const selectScmLists = (state: PanelState): ScmListsSlice => state.scmLists

/** Select the configured remote-list slice. */
export const selectRemote = (state: PanelState): RemoteSlice => state.remote

/** Select the repository-row sync-state slice. */
export const selectRepositorySync = (state: PanelState): RepositorySyncSlice => state.repositorySync

/** Select the commit-details slice. */
export const selectCommitDetails = (state: PanelState): CommitDetailsSlice => state.details

/** Select the output channels slice. */
export const selectOutput = (state: PanelState): OutputSlice => state.output

/** Select the Git output channel. */
export const selectOutputGit = (state: PanelState): OutputChannelState => state.output.git

/** Select the AI commit output channel. */
export const selectOutputCommit = (state: PanelState): OutputChannelState => state.output.commit

/** Select the Plugin output channel. */
export const selectOutputPlugin = (state: PanelState): OutputChannelState => state.output.plugin

/** Select the adaptive sync actions keyed by repository identity. */
export const selectRepositorySyncActions = (
  state: PanelState,
): ReadonlyMap<string, RepositoryRowSyncState> => state.repositorySync.actions

/** Select the collapsed change-group folders. */
export const selectCollapsedFolders = (state: PanelState): CollapsedFolders =>
  state.changeView.collapsedFolders

/** Select the repository discovery slice. */
export const selectDiscovery = (state: PanelState): DiscoverySlice => state.discovery

/** Select the repository status slice. */
export const selectStatus = (state: PanelState): StatusSlice => state.status

/** Select the commit-history slice. */
export const selectHistory = (state: PanelState): HistorySlice => state.history

/** Select the live watch slice. */
export const selectLive = (state: PanelState): LiveSlice => state.live

/** Select whether the Host is watching the selected repository. */
export const selectWatching = (state: PanelState): boolean => state.live.watching

/** Select whether a repository is selected. */
export const selectHasRepository = (state: PanelState): boolean => state.repository.key !== null

/** Select the current repository's status answer, or null outside a repository. */
export const selectCurrentStatus = (state: PanelState): StatusResult | null =>
  selectHasRepository(state) ? state.status.status : null

/** Select the selected repository's summary, or null when no status names one. */
export const selectCurrentRepo = (state: PanelState): RepositoryStatus | null =>
  selectCurrentStatus(state)?.repo ?? null

/** Select whether the selected repository's status read is running. */
export const selectStatusLoading = (state: PanelState): boolean =>
  selectHasRepository(state) && state.status.loading

/** Select the selected repository's status failure, or null outside a repository. */
export const selectLoadFailure = (state: PanelState): Failure | null =>
  selectHasRepository(state) ? state.status.failure : null

/** Select the selected Host-assigned repository identity, or null. */
export const selectRepoId = (state: PanelState): string | null => state.repository.repoId

/** Select the repository root used as the panel's display-only work directory. */
export const selectRepoRoot = (state: PanelState): string | undefined =>
  selectCurrentRepo(state)?.root ?? state.discovery.sessionDirectory ?? undefined

/**
 * Compare two repository entries by relative path, then identity.
 * @param left - one entry.
 * @param right - the other.
 * @returns ordering for `sort`.
 */
function byRelativePath(left: RepositoryEntry, right: RepositoryEntry): number {
  return left.relativePath < right.relativePath
    ? -1
    : left.relativePath > right.relativePath
      ? 1
      : left.repoId < right.repoId
        ? -1
        : left.repoId > right.repoId
          ? 1
          : 0
}

/**
 * Whether an event scope still names the selected repository generation.
 * @param state - current panel state.
 * @param scope - repository key and generation the request started in.
 * @returns true while the scope is current.
 */
function matchesScope(
  state: PanelState,
  scope: { readonly repoKey: string; readonly epoch: number },
): boolean {
  return (
    state.repository.key !== null &&
    state.repository.key === scope.repoKey &&
    state.repository.epoch === scope.epoch
  )
}

/**
 * Read the selected repository's branch list when the open picker has no
 * cached answer, failure or in-flight read.
 * @param state - panel state after the transition.
 * @returns one lazy read effect, or an empty list.
 */
function lazyBranchRead(state: PanelState): PanelEffect[] {
  if (state.surfaces.prompt?.kind !== 'picker') return []
  if (
    state.branches.branches !== null ||
    state.branches.failure !== null ||
    state.branches.loading
  ) {
    return []
  }
  const key = state.repository.key
  const repoId = state.repository.repoId
  if (key === null) return []
  return [
    {
      type: 'read-branches',
      scope: { repoKey: key, repoId, epoch: state.repository.epoch, operationId: null },
    },
  ]
}

/**
 * Whether one menu kind shows the Source Control lazy lists.
 * @param menu - current menu kind.
 * @returns true for the Workspace and repository menus.
 */
function isScmMenuOpen(menu: PanelSurfaceState['menu']): boolean {
  return menu === 'workspace' || menu === 'repository'
}

/**
 * Whether any Source Control menu list still has a read in flight.
 * @param lists - current menu lists.
 * @returns true while at least one list is loading.
 */
function scmListsLoading(lists: ScmMenuData): boolean {
  return (
    lists.branches.loading ||
    lists.remoteBranches.loading ||
    lists.tags.loading ||
    lists.stashes.loading ||
    lists.remotes.loading
  )
}

/**
 * Whether the repository identity the lazy lists belong to changed.
 * @param previous - state before the transition.
 * @param next - state after it.
 * @returns true when the root, identity, epoch or first summary root changed.
 */
function scmListsIdentityChanged(previous: PanelState, next: PanelState): boolean {
  return (
    previous.repository.key !== next.repository.key ||
    previous.repository.repoId !== next.repository.repoId ||
    previous.repository.epoch !== next.repository.epoch ||
    (selectCurrentRepo(previous)?.root ?? null) !== (selectCurrentRepo(next)?.root ?? null)
  )
}

/**
 * Build the effect that reads every Source Control menu list.
 * @param state - state whose repository identity the read belongs to.
 * @param mode - whether the read may join an active round or must replace it.
 * @returns the read effect.
 */
function readScmListsEffect(
  state: PanelState,
  mode: ReadScmListsEffect['mode'],
): ReadScmListsEffect {
  return {
    type: 'read-scm-lists',
    scope: {
      repoKey: state.repository.key,
      repoId: state.repository.repoId,
      epoch: state.repository.epoch,
      operationId: null,
    },
    mode,
  }
}

/**
 * Whether a list answer belongs to the current repository round.
 * @param state - current panel state.
 * @param round - scope and request id the answer carries.
 * @returns true while that round is still the newest.
 */
function matchesScmListsRound(state: PanelState, round: ScmListsRoundScope): boolean {
  return (
    round.requestId > 0 &&
    state.scmLists.requestId === round.requestId &&
    state.repository.key === round.repoKey &&
    state.repository.repoId === round.repoId &&
    state.repository.epoch === round.epoch
  )
}

/**
 * Cancel one in-flight Source Control menu round while keeping its cached rows.
 * @param state - state after the menu closed or the repository switched.
 * @returns the cancelled state and abort effect, or null when no list loads.
 */
function cancelScmListsRound(
  state: PanelState,
): { readonly state: PanelState; readonly effect: CancelScmListsEffect } | null {
  if (!scmListsLoading(state.scmLists.lists)) return null
  const requestId = state.scmLists.requestId
  return {
    state: {
      ...state,
      scmLists: {
        lists: cancelScmListsLoading(state.scmLists.lists),
        requestId: requestId + 1,
      },
    },
    effect: { type: 'cancel-scm-lists', requestId },
  }
}

/**
 * Read one Host history limit, bounded to the panel's maximum.
 * @param value - limit reported by the Host.
 * @returns a positive integer limit.
 */
function historyLimit(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : MAX_LOADED_HISTORY_COMMITS
}

/**
 * Whether an answer carries a graph references object.
 * @param value - candidate.
 * @returns true for an object with a `current` slot.
 */
function isGraphReferences(value: unknown): value is GraphReferences {
  return typeof value === 'object' && value !== null && 'current' in value
}

/** Empty history reset fields for a fresh generation. */
function resetHistory(
  generation: number,
  referencesRequestId: number,
  moreRequestId: number,
): HistorySlice {
  return {
    graph: null,
    references: null,
    graphLoading: false,
    graphFailure: null,
    hasMore: false,
    truncated: false,
    limit: MAX_LOADED_HISTORY_COMMITS,
    moreLoading: false,
    moreFailure: null,
    offset: 0,
    generation,
    referencesRequestId,
    moreRequestId,
  }
}

/**
 * Append one earlier history page within the total limit, dropping duplicates.
 * @param state - current panel state.
 * @param value - Host page answer.
 * @returns next history slice.
 */
function appendHistoryPage(state: PanelState, value: HistoryResult): HistorySlice {
  const base = state.history
  const page = Array.isArray(value.commits) ? value.commits : []
  const limit = Math.min(base.limit, historyLimit(value.limit))
  const loaded = base.graph ?? []
  const known = new Set(loaded.map((commit) => commit.oid))
  const remaining = Math.max(0, limit - loaded.length)
  const unique = page.filter((commit) => !known.has(commit.oid))
  const appended = unique.slice(0, remaining)
  const graph = [...loaded, ...appended]
  const pageTruncated = value.truncated === true
  const reachedLimit =
    pageTruncated ||
    unique.length > appended.length ||
    (graph.length >= limit && value.hasMore === true)
  const truncated = base.truncated || reachedLimit
  const hasMore = page.length > 0 && value.hasMore === true && !truncated && graph.length < limit
  return {
    ...base,
    graph,
    references: isGraphReferences(value.references) ? value.references : base.references,
    hasMore,
    truncated,
    limit,
    moreFailure: null,
    moreLoading: false,
    offset: base.offset + page.length,
  }
}

/** Scope of one active write plan. */
function planScope(plan: ActiveWrite): WriteScope {
  return {
    repoKey: plan.repoKey,
    repoId: plan.repoId,
    epoch: plan.epoch,
    operationId: plan.operationId,
  }
}

/** Whether one event names the currently running write plan. */
function matchesActiveWrite(
  state: PanelState,
  operationId: number,
  epoch: number,
): ActiveWrite | null {
  const busy = state.changes.busy
  if (
    busy === null ||
    busy.id !== operationId ||
    busy.epoch !== epoch ||
    state.repository.epoch !== epoch
  ) {
    return null
  }
  const plan = state.write.active
  if (
    plan === null ||
    plan.operationId !== operationId ||
    plan.epoch !== epoch ||
    plan.repoKey !== state.repository.key
  ) {
    return null
  }
  return plan
}

/** Build the notification effect for one localized notice descriptor. */
function noticeEffect(notice: NoticeSpec, success = true): NotifyEffect {
  return {
    type: 'notify',
    notice: notice.key,
    ...(notice.params === undefined ? {} : { params: notice.params }),
    success,
  }
}

/** Set the selected repository's draft text. */
function setDraftText(state: PanelState, text: string): PanelState {
  const key = state.repository.key
  if (key === null) return state
  if ((state.changes.drafts[key] ?? '') === text) return state
  return {
    ...state,
    changes: {
      ...state.changes,
      drafts: { ...state.changes.drafts, [key]: text },
    },
  }
}

/** Read the short commit id from one commit result, or the empty fallback. */
function commitHash(result: unknown): string {
  if (result === null || typeof result !== 'object' || !('commit' in result)) return ''
  const commit = (result as { readonly commit?: unknown }).commit
  return typeof commit === 'string' ? commit : ''
}

/** Read the created repository identity from an init result, or null. */
function initResultRepoId(result: unknown): string | null {
  if (result === null || typeof result !== 'object' || !('repoId' in result)) return null
  const repoId = (result as { readonly repoId?: unknown }).repoId
  return typeof repoId === 'string' ? repoId : null
}

/** Values accepted by {@link beginWrite}. */
interface BeginWriteOptions {
  readonly notice?: NoticeSpec | null
  readonly graph?: boolean
  readonly refreshOnFailure?: boolean
  readonly branchRefresh?: 'reset' | 'reload' | null
  readonly referencePromptId?: symbol | null
  readonly remotePromptId?: symbol | null
  readonly scmPromptId?: symbol | null
}

/**
 * Atomically acquire the busy lock and return the write effect it owns.
 * @param state - current panel state.
 * @param name - operation name shown while it runs.
 * @param command - abstract Host write the runtime executes.
 * @param options - success notice and refresh policy for this write.
 * @returns next state and the write effect.
 */
function beginWrite(
  state: PanelState,
  name: string,
  command: WriteCommand,
  options: BeginWriteOptions = {},
): TransitionResult {
  if (!canStartWrite(state)) return { state, effects: [] }
  const operationId = state.changes.lastOperationId + 1
  const epoch = state.repository.epoch
  const busy: ActiveOperation = { id: operationId, name, epoch }
  const plan: ActiveWrite = {
    operationId,
    repoKey: state.repository.key,
    repoId: state.repository.repoId,
    epoch,
    command,
    notice: options.notice ?? null,
    graph: options.graph === true,
    refreshOnFailure: options.refreshOnFailure === true,
    referencePromptId: options.referencePromptId ?? null,
    remotePromptId: options.remotePromptId ?? null,
    scmPromptId: options.scmPromptId ?? null,
    branchRefresh: options.branchRefresh ?? null,
  }
  const scope = planScope(plan)
  return {
    state: {
      ...state,
      changes: {
        ...state.changes,
        busy,
        lastOperationId: operationId,
        actionFailure: null,
      },
      write: { active: plan },
    },
    effects: [{ type: 'write-command', scope, command }],
  }
}

/** Close the picker prompt and any panel menu before a menu checkout starts. */
function closePickerAndMenu(surfaces: PanelSurfaceState): PanelSurfaceState {
  let next = surfaces
  if (next.prompt?.kind === 'picker') {
    next = transitionSurfaces(next, { type: 'close-prompt', kind: 'picker' })
  }
  if (next.menu !== null) {
    next = transitionSurfaces(next, { type: 'close-menu', menu: next.menu })
  }
  return next
}

/**
 * Close the reference prompt a completed write targets and consume its id.
 * A newer or already closed prompt is left alone.
 */
function completeReferencePrompt(state: PanelState, plan: ActiveWrite): PanelState {
  if (plan.referencePromptId === null) return state
  let next = state
  const prompt = next.surfaces.prompt
  if (prompt?.kind === 'reference' && prompt.value.id === plan.referencePromptId) {
    const surfaces = transitionSurfaces(next.surfaces, {
      type: 'close-prompt',
      kind: 'reference',
    })
    next = { ...next, surfaces }
  }
  const active = next.write.active
  if (
    active !== null &&
    active.operationId === plan.operationId &&
    active.epoch === plan.epoch &&
    active.referencePromptId !== null
  ) {
    next = { ...next, write: { active: { ...active, referencePromptId: null } } }
  }
  return next
}

/**
 * Close the remote form a completed write targets and consume its id. A newer
 * or already closed form is left alone so its own focus contract survives.
 */
function completeRemotePrompt(state: PanelState, plan: ActiveWrite): PanelState {
  if (plan.remotePromptId === null) return state
  let next = state
  const prompt = next.surfaces.prompt
  if (prompt?.kind === 'remote' && prompt.id === plan.remotePromptId) {
    const surfaces = transitionSurfaces(next.surfaces, {
      type: 'close-prompt',
      kind: 'remote',
    })
    next = { ...next, surfaces }
  }
  const active = next.write.active
  if (
    active !== null &&
    active.operationId === plan.operationId &&
    active.epoch === plan.epoch &&
    active.remotePromptId !== null
  ) {
    next = { ...next, write: { active: { ...active, remotePromptId: null } } }
  }
  return next
}

/**
 * Close the Source Control form a completed write targets and consume its id.
 * A newer or already closed form is left alone so its own focus contract survives.
 */
function completeScmPrompt(state: PanelState, plan: ActiveWrite): PanelState {
  if (plan.scmPromptId === null) return state
  let next = state
  const prompt = next.surfaces.prompt
  if (prompt?.kind === 'scm' && prompt.id === plan.scmPromptId) {
    const surfaces = transitionSurfaces(next.surfaces, {
      type: 'close-prompt',
      kind: 'scm',
    })
    next = { ...next, surfaces }
  }
  const active = next.write.active
  if (
    active !== null &&
    active.operationId === plan.operationId &&
    active.epoch === plan.epoch &&
    active.scmPromptId !== null
  ) {
    next = { ...next, write: { active: { ...active, scmPromptId: null } } }
  }
  return next
}

/** Branch snapshot of the latest repository summary. */
function remoteBranchSnapshot(state: PanelState): RemoteBranchSnapshot {
  const repo = selectCurrentRepo(state)
  return {
    branch: repo === null ? null : repo.branch,
    headOid: repo === null ? null : repo.headOid,
    upstream: repo === null ? null : repo.upstream,
  }
}

/** Whether a publish selection still names the same branch and HEAD. */
function sameRemoteBranch(left: RemoteBranchSnapshot, right: RemoteBranchSnapshot): boolean {
  return (
    left.branch === right.branch &&
    left.headOid === right.headOid &&
    left.upstream === right.upstream
  )
}

/** Open one remote form over the current surfaces. */
function openRemotePrompt(
  surfaces: PanelSurfaceState,
  dialog: RemoteDialogState,
  id: symbol,
): PanelSurfaceState {
  return transitionSurfaces(surfaces, {
    type: 'open-prompt',
    prompt: { kind: 'remote', value: dialog, id },
  })
}

/** Whether the current branch can run a remote branch command. */
function remoteCommandGuard(state: PanelState, event: RemoteCommandRequestedEvent): boolean {
  const repo = selectCurrentRepo(state)
  if (repo === null) return false
  const command = event.command
  if (command === 'fetch' || command === 'fetch-prune' || command === 'fetch-all') return true
  if (command === 'push-tags') return true
  if (repo.detached === true || repo.unborn === true) return false
  if (command === 'pull-from' || command === 'push-to') {
    if (event.remote === undefined || event.remote === '') return false
    if (command === 'pull-from' && (event.branch === undefined || event.branch === '')) {
      return false
    }
    return true
  }
  return repo.upstream !== null && repo.upstream !== undefined
}

/** Whether the panel may start a remote write or prompt request. */
function remoteRepositoryReady(state: PanelState): boolean {
  return (
    state.repository.key !== null &&
    state.repository.repoId !== null &&
    selectCurrentRepo(state) !== null
  )
}

/** The command and notice one remote branch command runs. */
function remoteCommandSpec(event: RemoteCommandRequestedEvent): {
  readonly name: string
  readonly command: WriteCommand
  readonly notice: NoticeSpec
} {
  const command = event.command
  if (command === 'fetch') {
    return {
      name: 'fetch',
      command: { kind: 'fetch-all-prune' },
      notice: { key: REMOTE_NOTICE_KEYS.fetch },
    }
  }
  if (command === 'fetch-prune') {
    return {
      name: 'fetch-prune',
      command: { kind: 'fetch-prune' },
      notice: { key: REMOTE_NOTICE_KEYS.fetchPrune },
    }
  }
  if (command === 'fetch-all') {
    return {
      name: 'fetch-all',
      command: { kind: 'fetch-all' },
      notice: { key: REMOTE_NOTICE_KEYS.fetchAll },
    }
  }
  if (command === 'pull') {
    return {
      name: 'pull',
      command: { kind: 'pull', rebase: false },
      notice: { key: REMOTE_NOTICE_KEYS.pull },
    }
  }
  if (command === 'pull-rebase') {
    return {
      name: 'pull',
      command: { kind: 'pull', rebase: true },
      notice: { key: REMOTE_NOTICE_KEYS.pullRebase },
    }
  }
  if (command === 'push') {
    return {
      name: 'push',
      command: { kind: 'push' },
      notice: { key: REMOTE_NOTICE_KEYS.push },
    }
  }
  if (command === 'sync') {
    return {
      name: 'sync',
      command: { kind: 'sync' },
      notice: { key: REMOTE_NOTICE_KEYS.sync },
    }
  }
  if (command === 'pull-from') {
    const remote = event.remote ?? ''
    const branch = event.branch ?? ''
    const name = event.name ?? `${remote}/${branch}`
    return {
      name: 'pull-from',
      command: { kind: 'pull-from', remote, branch },
      notice: { key: REMOTE_NOTICE_KEYS.pullFrom, params: { ref: name } },
    }
  }
  if (command === 'push-to') {
    const remote = event.remote ?? ''
    return {
      name: 'push-to',
      command: { kind: 'push-to', remote },
      notice: { key: REMOTE_NOTICE_KEYS.pushTo, params: { remote } },
    }
  }
  return {
    name: 'push-tags',
    command: { kind: 'push-tags' },
    notice: { key: REMOTE_NOTICE_KEYS.pushTags },
  }
}

/** Availability rule of one Source Control menu command. */
type ScmCommandGuard =
  | 'idle'
  | 'no-repository'
  | 'repository'
  | 'commit'
  | 'rebase'
  | 'named'
  | 'head'
  | 'branch'

/** Whether the repository satisfies one Source Control command guard. */
function scmGuard(state: PanelState, guard: ScmCommandGuard): boolean {
  const repo = selectCurrentRepo(state)
  if (guard === 'idle') return true
  if (guard === 'no-repository') return repo === null
  if (repo === null) return false
  if (guard === 'commit') return repo.headOid !== null
  if (guard === 'rebase') return repo.state === 'rebase'
  if (guard === 'repository') return true
  if (guard === 'named') return repo.branch !== null
  if (guard === 'head') return repo.unborn !== true && repo.headOid !== null
  if (repo.detached === true || repo.unborn === true) return false
  return guard === 'branch'
}

/** Retire the menu and prompt the invoking Source Control row belonged to. */
function prepareScmCommand(state: PanelState): PanelState {
  const surfaces = transitionSurfaces(state.surfaces, { type: 'prepare-command' })
  return surfaces === state.surfaces ? state : { ...state, surfaces }
}

/** Open one Source Control form and clear the previous action failure. */
function openScmForm(state: PanelState, value: ScmDialogState): PanelState {
  const surfaces = transitionSurfaces(state.surfaces, {
    type: 'open-prompt',
    prompt: { kind: 'scm', value, id: Symbol('scm prompt') },
  })
  return { ...state, surfaces }
}

/** Open one reference form over the current surfaces and clear the failure. */
function openReferenceForm(
  state: PanelState,
  dialog: CommitMenuDialog,
  invoker: CommitMenuInvoker | null,
): PanelState {
  const surfaces = transitionSurfaces(state.surfaces, {
    type: 'open-prompt',
    prompt: { kind: 'reference', value: { dialog, invoker, id: Symbol('reference prompt') } },
  })
  const changes =
    state.changes.actionFailure === null ? state.changes : { ...state.changes, actionFailure: null }
  return { ...state, surfaces, changes }
}

/** Open one confirmation over the current surfaces and clear the failure. */
function openScmConfirm(state: PanelState, confirm: ConfirmState): PanelState {
  const surfaces = transitionSurfaces(state.surfaces, {
    type: 'open-prompt',
    prompt: { kind: 'confirm', value: confirm },
  })
  const changes =
    state.changes.actionFailure === null ? state.changes : { ...state.changes, actionFailure: null }
  return { ...state, surfaces, changes }
}

/** Begin one Source Control write after accepting its guard. */
function beginScmWrite(
  state: PanelState,
  name: string,
  command: WriteCommand,
  options: {
    readonly notice: NoticeSpec
    readonly graph?: boolean
    readonly refreshOnFailure?: boolean
  },
): TransitionResult {
  return beginWrite(prepareScmCommand(state), name, command, {
    notice: options.notice,
    ...(options.graph === true ? { graph: true } : {}),
    ...(options.refreshOnFailure === true ? { refreshOnFailure: true } : {}),
    branchRefresh: 'reset',
  })
}

/** Files of the selected repository's status in one change group. */
function scmEntries(state: PanelState, predicate: (entry: ChangeEntry) => boolean): ChangeEntry[] {
  const files = state.status.status?.files ?? []
  return files.filter(predicate)
}

/**
 * Decide and apply one Source Control menu command.
 * @param state - current panel state.
 * @param command - command the menu row asked for.
 * @returns next state and any write effect.
 */
function transitionScmCommand(state: PanelState, command: ScmMenuCommand): TransitionResult {
  if (!canStartWrite(state)) return { state, effects: [] }
  const reject: TransitionResult = { state, effects: [] }
  const repo = selectCurrentRepo(state)
  switch (command.kind) {
    case 'merge':
    case 'rebase': {
      if (!scmGuard(state, 'branch') || command.ref === '') return reject
      const merge = command.kind === 'merge'
      const commandKind: 'merge' | 'rebase' = merge ? 'merge' : 'rebase'
      return beginScmWrite(
        state,
        commandKind,
        merge ? { kind: 'merge', ref: command.ref } : { kind: 'rebase', ref: command.ref },
        {
          notice: {
            key: merge ? 'scm.merged' : 'scm.rebased',
            params: { ref: command.ref },
          },
          graph: true,
          refreshOnFailure: true,
        },
      )
    }
    case 'abort-rebase': {
      if (!scmGuard(state, 'rebase')) return reject
      return beginScmWrite(
        state,
        'rebase-abort',
        { kind: 'rebase-abort' },
        { notice: { key: 'commit.abortRebaseDone' }, graph: true },
      )
    }
    case 'stash':
    case 'stash-untracked':
    case 'stash-staged': {
      if (!scmGuard(state, 'repository')) return reject
      const includeUntracked = command.kind === 'stash-untracked'
      const staged = command.kind === 'stash-staged'
      const noticeKey =
        command.kind === 'stash-untracked'
          ? 'stash.doneUntracked'
          : command.kind === 'stash-staged'
            ? 'stash.doneStaged'
            : 'stash.done'
      return beginScmWrite(
        state,
        'stash',
        { kind: 'stash', includeUntracked, staged },
        { notice: { key: noticeKey }, graph: true },
      )
    }
    case 'apply-latest-stash':
    case 'apply-stash': {
      if (!scmGuard(state, 'repository')) return reject
      if (command.kind === 'apply-stash' && command.ref === '') return reject
      const ref = command.kind === 'apply-stash' ? command.ref : null
      return beginScmWrite(
        state,
        'stash-apply',
        { kind: 'stash-apply', ref },
        {
          notice: { key: 'stash.applied', params: { ref: ref ?? 'stash@{0}' } },
          graph: true,
        },
      )
    }
    case 'pop-latest-stash':
    case 'pop-stash': {
      if (!scmGuard(state, 'repository')) return reject
      if (command.kind === 'pop-stash' && command.ref === '') return reject
      const ref = command.kind === 'pop-stash' ? command.ref : null
      return beginScmWrite(
        state,
        'stash-pop',
        { kind: 'stash-pop', ref },
        {
          notice: { key: 'stash.popped', params: { ref: ref ?? 'stash@{0}' } },
          graph: true,
        },
      )
    }
    case 'checkout': {
      if (!scmGuard(state, 'repository') || command.branch === '') return reject
      return beginScmWrite(
        state,
        'checkout',
        { kind: 'checkout', branch: command.branch },
        {
          notice: { key: 'scm.checkoutDone', params: { name: command.branch } },
          graph: true,
        },
      )
    }
    case 'checkout-remote': {
      if (!scmGuard(state, 'repository') || command.remote === '' || command.branch === '') {
        return reject
      }
      const name = command.name === '' ? `${command.remote}/${command.branch}` : command.name
      return beginScmWrite(
        state,
        'checkout-remote',
        { kind: 'checkout-remote', remote: command.remote, branch: command.branch },
        {
          notice: { key: 'scm.checkoutDone', params: { name } },
          graph: true,
        },
      )
    }
    case 'checkout-ref': {
      if (!scmGuard(state, 'repository') || command.ref === '') return reject
      return beginScmWrite(
        state,
        'checkout-ref',
        { kind: 'checkout-ref', ref: command.ref },
        {
          notice: { key: 'scm.checkoutDetachedDone', params: { ref: command.ref } },
          graph: true,
        },
      )
    }
    case 'stage-all': {
      if (!scmGuard(state, 'repository')) return reject
      const entries = scmEntries(state, isUnstaged)
      if (entries.length === 0) return reject
      return transitionCore(prepareScmCommand(state), {
        type: 'changes/stage-requested',
        entries,
      })
    }
    case 'unstage-all': {
      if (!scmGuard(state, 'repository')) return reject
      const entries = scmEntries(state, isStaged)
      if (entries.length === 0) return reject
      return transitionCore(prepareScmCommand(state), {
        type: 'changes/unstage-requested',
        entries,
      })
    }
    case 'discard-all': {
      if (!scmGuard(state, 'repository')) return reject
      const entries = scmEntries(state, isUnstaged)
      if (entries.length === 0) return reject
      return {
        state: openScmConfirm(prepareScmCommand(state), { kind: 'discardAll', entries }),
        effects: [],
      }
    }
    case 'delete-remote-branch': {
      if (!scmGuard(state, 'repository')) return reject
      return {
        state: openScmConfirm(state, {
          kind: 'deleteRemoteBranch',
          remote: command.remote,
          branch: command.branch,
        }),
        effects: [],
      }
    }
    case 'undo-commit': {
      if (!scmGuard(state, 'commit')) return reject
      return { state: openScmConfirm(state, { kind: 'undoCommit' }), effects: [] }
    }
    case 'drop-stash': {
      if (!scmGuard(state, 'repository')) return reject
      return { state: openScmConfirm(state, { kind: 'dropStash', ref: command.ref }), effects: [] }
    }
    case 'drop-all-stashes': {
      if (!scmGuard(state, 'repository') || command.count <= 0) return reject
      return {
        state: openScmConfirm(state, { kind: 'dropAllStashes', count: command.count }),
        effects: [],
      }
    }
    case 'delete-tag': {
      if (!scmGuard(state, 'repository')) return reject
      return { state: openScmConfirm(state, { kind: 'deleteTag', tag: command.tag }), effects: [] }
    }
    case 'clone': {
      if (!scmGuard(state, 'idle')) return reject
      return {
        state: openScmForm(state, { kind: 'clone', url: '', path: '' }),
        effects: [],
      }
    }
    case 'init': {
      if (!scmGuard(state, 'no-repository')) return reject
      return {
        state: openScmForm(state, { kind: 'init', branch: 'main', objectFormat: 'sha1' }),
        effects: [],
      }
    }
    case 'checkout-commit': {
      if (!scmGuard(state, 'repository')) return reject
      return { state: openScmForm(state, { kind: 'checkoutRef', ref: '' }), effects: [] }
    }
    case 'create-branch-from': {
      if (!scmGuard(state, 'repository')) return reject
      return {
        state: openScmForm(state, {
          kind: 'createBranchFrom',
          source: command.source,
          name: '',
        }),
        effects: [],
      }
    }
    case 'rename-branch': {
      if (!scmGuard(state, 'named')) return reject
      return {
        state: openScmForm(state, {
          kind: 'renameBranch',
          branch: repo?.branch ?? '',
          name: '',
        }),
        effects: [],
      }
    }
    case 'delete-remote-tag': {
      if (!scmGuard(state, 'repository')) return reject
      return {
        state: openScmForm(state, {
          kind: 'deleteRemoteTag',
          remote: command.remote,
          tag: '',
        }),
        effects: [],
      }
    }
    case 'create-branch': {
      if (!scmGuard(state, 'head')) return reject
      return {
        state: openReferenceForm(
          state,
          { kind: 'createBranch', oid: repo?.headOid ?? '', name: '' },
          command.invoker,
        ),
        effects: [],
      }
    }
    case 'create-tag': {
      if (!scmGuard(state, 'head')) return reject
      return {
        state: openReferenceForm(
          state,
          { kind: 'createTag', oid: repo?.headOid ?? '', name: '', message: '' },
          command.invoker,
        ),
        effects: [],
      }
    }
    case 'delete-branch': {
      if (!scmGuard(state, 'repository')) return reject
      return {
        state: openReferenceForm(
          state,
          { kind: 'deleteBranch', branch: command.branch },
          command.invoker,
        ),
        effects: [],
      }
    }
  }
}

/** Build the null-operation scope for one repository identity. */
function repositoryEffectScope(repository: RepositoryIdentitySlice): EffectScope {
  return {
    repoKey: repository.key,
    repoId: repository.repoId,
    epoch: repository.epoch,
    operationId: null,
  }
}

/** Read one output channel's slice. */
function outputChannelState(output: OutputSlice, channel: OutputChannel): OutputChannelState {
  if (channel === 'git') return output.git
  if (channel === 'commit') return output.commit
  return output.plugin
}

/** Replace one output channel's slice, keeping the other channels' identity. */
function replaceOutputChannel(
  output: OutputSlice,
  channel: OutputChannel,
  state: OutputChannelState,
): OutputSlice {
  if (channel === 'git') return { ...output, git: state }
  if (channel === 'commit') return { ...output, commit: state }
  return { ...output, plugin: state }
}

/**
 * Begin one output read if the channel is neither clearing nor already reading.
 * @param output - current output slice.
 * @param channel - channel to read.
 * @param announce - whether an empty channel shows its loading notice.
 * @returns next output slice and the read effect, or null when deduplicated.
 */
function beginOutputRead(
  output: OutputSlice,
  channel: OutputChannel,
  announce: boolean,
): { readonly output: OutputSlice; readonly effect: ReadOutputEffect | null } {
  const slice = outputChannelState(output, channel)
  if (slice.clearing || slice.inFlight) return { output, effect: null }
  const requestId = slice.requestId + 1
  const loading = slice.loading || (announce && !slice.hasLines)
  const next = replaceOutputChannel(output, channel, {
    ...slice,
    requestId,
    inFlight: true,
    loading,
  })
  return {
    output: next,
    effect: { type: 'read-output', channel, requestId, cursor: slice.cursor },
  }
}

/**
 * Whether one details result still names the open selection and scope.
 * @param state - current panel state.
 * @param event - result event to check.
 * @returns true while the selection and request are current.
 */
function matchesDetailsResult(
  state: PanelState,
  event: {
    readonly repoKey: string | null
    readonly epoch: number
    readonly selectionId: number
    readonly requestId: number
  },
): boolean {
  return (
    state.repository.key === event.repoKey &&
    state.repository.epoch === event.epoch &&
    state.surfaces.card?.kind === 'details' &&
    state.details.selectionId !== 0 &&
    state.details.selectionId === event.selectionId &&
    state.details.requestId === event.requestId &&
    state.details.loading
  )
}

/**
 * Whether a commit-expansion result still names the current expanded entry
 * and its newest request.
 * @param state - current panel state.
 * @param event - result event to check.
 * @returns true while the entry is expanded, loading and in this scope.
 */
function matchesExpansionResult(
  state: PanelState,
  event: {
    readonly repoKey: string | null
    readonly epoch: number
    readonly oid: string
    readonly requestId: number
  },
): boolean {
  if (state.repository.key !== event.repoKey) return false
  if (state.repository.epoch !== event.epoch) return false
  const entry = state.expansion.expanded.get(event.oid)
  return entry !== undefined && entry.requestId === event.requestId && entry.loading
}

/**
 * Start a fresh details read when the surfaces transition to a details card,
 * and close/cancel the details state when that card leaves the surfaces.
 * @param before - state before the core transition.
 * @param event - event that was applied.
 * @param result - core transition result.
 * @returns the result with details triggers reconciled.
 */
function reconcileCommitDetails(
  before: PanelState,
  event: PanelEvent,
  result: TransitionResult,
): TransitionResult {
  if (event.type === 'surfaces/event' && event.event.type === 'show-details') {
    const card = result.state.surfaces.card
    if (card?.kind !== 'details') return result
    const base = result.state.details
    const selectionId = base.lastSelectionId + 1
    const requestId = base.requestId + 1
    const details: CommitDetailsSlice = {
      ...base,
      selectionId,
      lastSelectionId: selectionId,
      requestId,
      details: null,
      loading: true,
      failure: null,
      collapsedFolders: NO_DETAIL_FOLDERS,
    }
    const effect: ReadCommitDetailsEffect = {
      type: 'read-commit-details',
      scope: repositoryEffectScope(result.state.repository),
      oid: card.commit.oid,
      selectionId,
      requestId,
    }
    return {
      state: { ...result.state, details },
      effects: [...result.effects, effect],
    }
  }
  if (result.state.surfaces.card?.kind !== 'details' && before.details.selectionId !== 0) {
    const previous = result.state.details
    const details: CommitDetailsSlice = {
      selectionId: 0,
      lastSelectionId: previous.lastSelectionId,
      requestId: previous.requestId,
      details: null,
      loading: false,
      failure: null,
      collapsedFolders: NO_DETAIL_FOLDERS,
    }
    return {
      state: { ...result.state, details },
      effects: [
        ...result.effects,
        { type: 'cancel-commit-details', requestId: previous.requestId },
      ],
    }
  }
  return result
}

/**
 * Cancel one output channel's active read when its card stops polling it.
 * @param output - current output slice.
 * @param channel - channel leaving the active/visible position.
 * @param effects - effects to append the cancel request to.
 * @returns next output slice.
 */
function cancelOutputReadOnLeave(
  output: OutputSlice,
  channel: OutputChannel,
  effects: PanelEffect[],
): OutputSlice {
  const slice = outputChannelState(output, channel)
  if (!slice.inFlight && !slice.clearing) return output
  effects.push({ type: 'cancel-output-read', channel })
  if (!slice.inFlight) return output
  return replaceOutputChannel(output, channel, {
    ...slice,
    requestId: slice.requestId + 1,
    inFlight: false,
    loading: slice.clearing ? slice.loading : false,
  })
}

/**
 * Start or stop output polling when the card, channel or visibility changes.
 * @param result - core transition result.
 * @returns the result with output poll effects and state reconciled.
 */
function reconcileOutputPolling(result: TransitionResult): TransitionResult {
  const after = result.state
  const target =
    after.surfaces.card?.kind === 'output' && after.output.visible ? after.surfaces.channel : null
  const currentPoll = after.output.pollChannel
  if (target === currentPoll) return result
  let output = after.output
  const effects: PanelEffect[] = [...result.effects]
  if (currentPoll !== null) {
    output = cancelOutputReadOnLeave(output, currentPoll, effects)
    effects.push({ type: 'stop-output-poll', channel: currentPoll, pollId: output.pollId })
    output = { ...output, pollChannel: null }
  }
  if (target !== null) {
    const pollId = output.pollId + 1
    output = { ...output, pollChannel: target, pollId }
    effects.push({ type: 'start-output-poll', channel: target, pollId })
    const begun = beginOutputRead(output, target, true)
    output = begun.output
    if (begun.effect !== null) effects.push(begun.effect)
  }
  return { state: { ...after, output }, effects }
}

/**
 * Apply one event to the panel state.
 * @param state - current state.
 * @param event - event to apply.
 * @returns next state and the effects it requests.
 */
function transitionCore(state: PanelState, event: PanelEvent): TransitionResult {
  switch (event.type) {
    case 'repository/changed': {
      const current = state.repository
      const key = event.key
      const repoId = key === null ? null : event.repoId
      if (key === current.key) {
        if (repoId === current.repoId) return { state, effects: [] }
        return {
          state: { ...state, repository: { ...current, repoId } },
          effects: [],
        }
      }
      // A running write owns the panel: user or discovery selection waits.
      if (state.changes.busy !== null) return { state, effects: [] }
      const epoch = current.epoch + 1
      const surfaces = transitionSurfaces(state.surfaces, { type: 'reset' })
      const changes: ChangesSlice = {
        ...state.changes,
        busy: null,
        actionFailure: null,
      }
      const expansion: ExpansionSlice = {
        ...state.expansion,
        expanded: new Map(),
      }
      const branches: BranchCacheSlice = {
        ...INITIAL_BRANCHES,
        requestId: state.branches.requestId + 1,
      }
      const remote: RemoteSlice = {
        ...INITIAL_REMOTE,
        requestId: state.remote.requestId + 1,
        generation: epoch,
      }
      const changeView: ChangeViewSlice = {
        collapsedFolders: NO_COLLAPSED_FOLDERS,
      }
      const status: StatusSlice = {
        status: null,
        loading: key !== null,
        failure: null,
        requestId: state.status.requestId,
        inFlight: false,
        queued: false,
      }
      const history: HistorySlice = {
        ...resetHistory(
          state.history.generation + 1,
          state.history.referencesRequestId,
          state.history.moreRequestId,
        ),
        graphLoading: key !== null,
      }
      const live: LiveSlice = {
        ...state.live,
        watching: false,
        baseline: null,
        pollInFlight: false,
      }
      const next: PanelState = {
        repository: { key, repoId, epoch },
        surfaces,
        changes,
        suggestion: { lastRequestId: state.suggestion.lastRequestId, active: null },
        write: { active: null },
        expansion,
        branches,
        scmLists: state.scmLists,
        remote,
        repositorySync: state.repositorySync,
        details: state.details,
        output: state.output,
        changeView,
        discovery: state.discovery,
        status,
        history,
        live,
      }
      return {
        state: next,
        effects: [
          {
            type: 'invalidate-stale',
            scope: { repoKey: key, repoId, epoch, operationId: null },
            previousEpoch: current.epoch,
          },
          ...(state.expansion.expanded.size > 0
            ? [{ type: 'cancel-all-commit-expansions' } as const]
            : []),
          ...lazyBranchRead(next),
        ],
      }
    }
    case 'repository-sync/visibility-set': {
      if (state.repositorySync.visible === event.visible) return { state, effects: [] }
      return {
        state: {
          ...state,
          repositorySync: { ...state.repositorySync, visible: event.visible },
        },
        effects: [],
      }
    }
    case 'surfaces/event': {
      const surfaceEvent = event.event
      if (
        state.changes.busy !== null &&
        ((surfaceEvent.type === 'close-prompt' &&
          (surfaceEvent.kind === 'reference' || surfaceEvent.kind === 'scm')) ||
          (surfaceEvent.type === 'update-prompt' &&
            (surfaceEvent.prompt.kind === 'reference' || surfaceEvent.prompt.kind === 'scm')) ||
          (surfaceEvent.type === 'open-prompt' &&
            (surfaceEvent.prompt.kind === 'reference' || surfaceEvent.prompt.kind === 'scm')))
      ) {
        return { state, effects: [] }
      }
      const surfaces = transitionSurfaces(state.surfaces, surfaceEvent)
      if (surfaces === state.surfaces) return { state, effects: [] }
      const effects: PanelEffect[] = []
      const openedRemote =
        surfaceEvent.type === 'toggle-menu' &&
        surfaceEvent.menu === 'remote' &&
        state.surfaces.menu !== 'remote' &&
        surfaces.menu === 'remote'
      const key = state.repository.key
      const epoch = state.repository.epoch
      const remoteFresh =
        state.remote.generation === epoch &&
        (state.remote.remotes !== null ||
          state.remote.failure !== null ||
          state.remote.loading === true)
      if (openedRemote && key !== null && state.repository.repoId !== null && !remoteFresh) {
        effects.push({
          type: 'read-remotes',
          scope: { repoKey: key, repoId: state.repository.repoId, epoch, operationId: null },
          mode: 'ensure',
        })
      }
      const next: PanelState = { ...state, surfaces }
      if (state.surfaces.prompt?.kind !== 'picker' && surfaces.prompt?.kind === 'picker') {
        effects.push(...lazyBranchRead(next))
      }
      return { state: next, effects }
    }
    case 'changes/message-set': {
      const next = setDraftText(state, event.text)
      return next === state ? { state, effects: [] } : { state: next, effects: [] }
    }
    case 'changes/failure-set': {
      if (state.changes.actionFailure === event.failure) return { state, effects: [] }
      return {
        state: {
          ...state,
          changes: { ...state.changes, actionFailure: event.failure },
        },
        effects: [],
      }
    }
    case 'changes/confirm-requested': {
      if (state.changes.busy !== null) return { state, effects: [] }
      if (event.confirm === null) {
        const surfaces = transitionSurfaces(state.surfaces, {
          type: 'close-prompt',
          kind: 'confirm',
        })
        if (surfaces === state.surfaces) return { state, effects: [] }
        return { state: { ...state, surfaces }, effects: [] }
      }
      const surfaces = transitionSurfaces(state.surfaces, {
        type: 'open-prompt',
        prompt: { kind: 'confirm', value: event.confirm },
      })
      const changes =
        state.changes.actionFailure === null
          ? state.changes
          : { ...state.changes, actionFailure: null }
      return { state: { ...state, surfaces, changes }, effects: [] }
    }
    case 'changes/reference-requested': {
      if (state.changes.busy !== null) return { state, effects: [] }
      const surfaces = transitionSurfaces(state.surfaces, {
        type: 'open-prompt',
        prompt: { kind: 'reference', value: event.prompt },
      })
      const changes =
        state.changes.actionFailure === null
          ? state.changes
          : { ...state.changes, actionFailure: null }
      return { state: { ...state, surfaces, changes }, effects: [] }
    }
    case 'changes/reference-field-set': {
      if (state.changes.busy !== null) return { state, effects: [] }
      const prompt = state.surfaces.prompt
      if (prompt?.kind !== 'reference') return { state, effects: [] }
      const dialog = prompt.value.dialog
      let nextDialog: CommitMenuDialog
      if (event.field === 'name') {
        if (dialog.kind === 'deleteBranch' || dialog.name === event.value) {
          return { state, effects: [] }
        }
        nextDialog = { ...dialog, name: event.value }
      } else {
        if (dialog.kind !== 'createTag' || dialog.message === event.value) {
          return { state, effects: [] }
        }
        nextDialog = { ...dialog, message: event.value }
      }
      const surfaces = transitionSurfaces(state.surfaces, {
        type: 'update-prompt',
        prompt: { kind: 'reference', value: { ...prompt.value, dialog: nextDialog } },
      })
      return { state: { ...state, surfaces }, effects: [] }
    }
    case 'changes/reference-close-requested': {
      if (state.changes.busy !== null) return { state, effects: [] }
      if (state.surfaces.prompt?.kind !== 'reference') return { state, effects: [] }
      const surfaces = transitionSurfaces(state.surfaces, {
        type: 'close-prompt',
        kind: 'reference',
      })
      return { state: { ...state, surfaces }, effects: [] }
    }
    case 'changes/reference-submit-requested': {
      if (!canStartWrite(state)) return { state, effects: [] }
      const prompt = state.surfaces.prompt
      if (prompt?.kind !== 'reference') return { state, effects: [] }
      const dialog = prompt.value.dialog
      const referencePromptId = prompt.value.id
      if (dialog.kind === 'deleteBranch') {
        if (dialog.branch === '') return { state, effects: [] }
        return beginWrite(
          state,
          'deleteBranch',
          { kind: 'delete-branch', branch: dialog.branch },
          {
            notice: { key: 'menu.branchDeleted', params: { name: dialog.branch } },
            graph: true,
            branchRefresh: 'reset',
            referencePromptId,
          },
        )
      }
      const name = dialog.name.trim()
      if (name === '') return { state, effects: [] }
      if (dialog.kind === 'createBranch') {
        return beginWrite(
          state,
          'createBranch',
          { kind: 'create-branch', oid: dialog.oid, name },
          {
            notice: { key: 'menu.branchCreated', params: { name } },
            graph: true,
            branchRefresh: 'reset',
            referencePromptId,
          },
        )
      }
      const message = dialog.message.trim()
      return beginWrite(
        state,
        'createTag',
        { kind: 'create-tag', oid: dialog.oid, name, message },
        {
          notice: { key: 'menu.tagCreated', params: { name } },
          graph: true,
          branchRefresh: 'reset',
          referencePromptId,
        },
      )
    }
    case 'changes/checkout-detached-requested': {
      if (!canStartWrite(state)) return { state, effects: [] }
      if (event.oid === '') return { state, effects: [] }
      return beginWrite(
        state,
        'checkout',
        { kind: 'checkout-detached', oid: event.oid },
        {
          notice: { key: 'menu.detached' },
          graph: true,
          branchRefresh: 'reset',
        },
      )
    }
    case 'changes/show-output-requested': {
      const surfaces = transitionSurfaces(state.surfaces, { type: 'show-output' })
      const changes =
        state.changes.actionFailure === null
          ? state.changes
          : { ...state.changes, actionFailure: null }
      if (surfaces === state.surfaces && changes === state.changes) {
        return { state, effects: [] }
      }
      return { state: { ...state, surfaces, changes }, effects: [] }
    }
    case 'commit-details/loaded': {
      if (!matchesDetailsResult(state, event)) return { state, effects: [] }
      return {
        state: {
          ...state,
          details: {
            ...state.details,
            details: {
              commit: event.commit ?? null,
              files: Array.isArray(event.files) ? event.files : [],
              truncated: event.truncated === true,
            },
            loading: false,
            failure: null,
          },
        },
        effects: [],
      }
    }
    case 'commit-details/failed': {
      if (!matchesDetailsResult(state, event)) return { state, effects: [] }
      return {
        state: {
          ...state,
          details: { ...state.details, loading: false, failure: event.failure },
        },
        effects: [],
      }
    }
    case 'commit-details/retry-requested': {
      if (state.surfaces.card?.kind !== 'details') return { state, effects: [] }
      if (state.details.selectionId === 0 || state.details.selectionId !== event.selectionId) {
        return { state, effects: [] }
      }
      const requestId = state.details.requestId + 1
      return {
        state: {
          ...state,
          details: {
            ...state.details,
            requestId,
            details: null,
            loading: true,
            failure: null,
          },
        },
        effects: [
          {
            type: 'read-commit-details',
            scope: repositoryEffectScope(state.repository),
            oid: state.surfaces.card.commit.oid,
            selectionId: state.details.selectionId,
            requestId,
          },
        ],
      }
    }
    case 'commit-details/folder-toggled': {
      if (state.surfaces.card?.kind !== 'details') return { state, effects: [] }
      if (state.details.selectionId === 0 || state.details.selectionId !== event.selectionId) {
        return { state, effects: [] }
      }
      const collapsedFolders = new Set(state.details.collapsedFolders)
      if (collapsedFolders.has(event.path)) collapsedFolders.delete(event.path)
      else collapsedFolders.add(event.path)
      return {
        state: { ...state, details: { ...state.details, collapsedFolders } },
        effects: [],
      }
    }
    case 'output/visibility-set': {
      if (state.output.visible === event.visible) return { state, effects: [] }
      return {
        state: { ...state, output: { ...state.output, visible: event.visible } },
        effects: [],
      }
    }
    case 'output/refresh-requested': {
      const begun = beginOutputRead(state.output, event.channel, true)
      if (begun.effect === null) return { state, effects: [] }
      return {
        state: { ...state, output: begun.output },
        effects: [begun.effect],
      }
    }
    case 'output/poll-tick': {
      if (state.output.pollChannel !== event.channel || state.output.pollId !== event.pollId) {
        return { state, effects: [] }
      }
      const begun = beginOutputRead(state.output, event.channel, false)
      if (begun.effect === null) return { state, effects: [] }
      return {
        state: { ...state, output: begun.output },
        effects: [begun.effect],
      }
    }
    case 'output/loaded': {
      const slice = outputChannelState(state.output, event.channel)
      if (slice.requestId !== event.requestId || !slice.inFlight) {
        return { state, effects: [] }
      }
      const incoming = Array.isArray(event.entries) ? event.entries : []
      let lines = slice.lines
      let hasLines = slice.hasLines
      if (incoming.length > 0) {
        const seen = new Set(slice.lines.map((entry) => entry.seq))
        const appended = incoming.filter((entry) => !seen.has(entry.seq))
        lines = [...slice.lines, ...appended].slice(-MAX_OUTPUT_LINES)
        hasLines = lines.length > 0
      }
      const next: OutputChannelState = {
        ...slice,
        lines,
        loading: false,
        failure: null,
        truncated: slice.truncated || event.truncated === true,
        cursor: typeof event.cursor === 'number' ? event.cursor : slice.cursor,
        inFlight: false,
        hasLines,
      }
      return {
        state: { ...state, output: replaceOutputChannel(state.output, event.channel, next) },
        effects: [],
      }
    }
    case 'output/load-failed': {
      const slice = outputChannelState(state.output, event.channel)
      if (slice.requestId !== event.requestId || !slice.inFlight) {
        return { state, effects: [] }
      }
      const next: OutputChannelState = {
        ...slice,
        loading: false,
        failure: event.failure,
        inFlight: false,
      }
      return {
        state: { ...state, output: replaceOutputChannel(state.output, event.channel, next) },
        effects: [],
      }
    }
    case 'output/load-cancelled': {
      const slice = outputChannelState(state.output, event.channel)
      if (slice.requestId !== event.requestId || !slice.inFlight) {
        return { state, effects: [] }
      }
      const next: OutputChannelState = { ...slice, loading: false, inFlight: false }
      return {
        state: { ...state, output: replaceOutputChannel(state.output, event.channel, next) },
        effects: [],
      }
    }
    case 'output/clear-requested': {
      const slice = outputChannelState(state.output, event.channel)
      if (slice.clearing) return { state, effects: [] }
      const clearId = slice.clearId + 1
      const next: OutputChannelState = {
        ...slice,
        clearId,
        clearing: true,
        requestId: slice.requestId + 1,
        inFlight: false,
      }
      return {
        state: { ...state, output: replaceOutputChannel(state.output, event.channel, next) },
        effects: [{ type: 'clear-output', channel: event.channel, clearId }],
      }
    }
    case 'output/cleared': {
      const slice = outputChannelState(state.output, event.channel)
      if (!slice.clearing || slice.clearId !== event.clearId) return { state, effects: [] }
      const next: OutputChannelState = {
        ...slice,
        lines: [],
        loading: false,
        failure: null,
        truncated: false,
        cursor: 0,
        inFlight: false,
        clearing: false,
        hasLines: false,
      }
      return {
        state: { ...state, output: replaceOutputChannel(state.output, event.channel, next) },
        effects: [],
      }
    }
    case 'output/clear-failed': {
      const slice = outputChannelState(state.output, event.channel)
      if (!slice.clearing || slice.clearId !== event.clearId) return { state, effects: [] }
      const next: OutputChannelState = {
        ...slice,
        loading: false,
        failure: event.failure,
        inFlight: false,
        clearing: false,
      }
      return {
        state: { ...state, output: replaceOutputChannel(state.output, event.channel, next) },
        effects: [],
      }
    }
    case 'scm/clone-url-set': {
      if (state.changes.busy !== null) return { state, effects: [] }
      const prompt = state.surfaces.prompt
      if (prompt?.kind !== 'scm' || prompt.value.kind !== 'clone') {
        return { state, effects: [] }
      }
      const path = event.followPath ? cloneFolderName(event.url) : prompt.value.path
      if (prompt.value.url === event.url && prompt.value.path === path) {
        return { state, effects: [] }
      }
      const surfaces = transitionSurfaces(state.surfaces, {
        type: 'update-prompt',
        prompt: {
          kind: 'scm',
          value: { ...prompt.value, url: event.url, path },
          id: prompt.id,
        },
      })
      return { state: { ...state, surfaces }, effects: [] }
    }
    case 'scm/clone-path-set': {
      if (state.changes.busy !== null) return { state, effects: [] }
      const prompt = state.surfaces.prompt
      if (prompt?.kind !== 'scm' || prompt.value.kind !== 'clone') {
        return { state, effects: [] }
      }
      if (prompt.value.path === event.path) return { state, effects: [] }
      const surfaces = transitionSurfaces(state.surfaces, {
        type: 'update-prompt',
        prompt: {
          kind: 'scm',
          value: { ...prompt.value, path: event.path },
          id: prompt.id,
        },
      })
      return { state: { ...state, surfaces }, effects: [] }
    }
    case 'scm/init-set': {
      if (state.changes.busy !== null) return { state, effects: [] }
      const prompt = state.surfaces.prompt
      if (prompt?.kind !== 'scm' || prompt.value.kind !== 'init') {
        return { state, effects: [] }
      }
      const branch = event.patch.branch ?? prompt.value.branch
      const objectFormat = event.patch.objectFormat ?? prompt.value.objectFormat
      if (branch === prompt.value.branch && objectFormat === prompt.value.objectFormat) {
        return { state, effects: [] }
      }
      const surfaces = transitionSurfaces(state.surfaces, {
        type: 'update-prompt',
        prompt: {
          kind: 'scm',
          value: { ...prompt.value, branch, objectFormat },
          id: prompt.id,
        },
      })
      return { state: { ...state, surfaces }, effects: [] }
    }
    case 'scm/name-set': {
      if (state.changes.busy !== null) return { state, effects: [] }
      const prompt = state.surfaces.prompt
      if (
        prompt?.kind !== 'scm' ||
        (prompt.value.kind !== 'createBranchFrom' && prompt.value.kind !== 'renameBranch')
      ) {
        return { state, effects: [] }
      }
      if (prompt.value.name === event.name) return { state, effects: [] }
      const surfaces = transitionSurfaces(state.surfaces, {
        type: 'update-prompt',
        prompt: {
          kind: 'scm',
          value: { ...prompt.value, name: event.name },
          id: prompt.id,
        },
      })
      return { state: { ...state, surfaces }, effects: [] }
    }
    case 'scm/tag-set': {
      if (state.changes.busy !== null) return { state, effects: [] }
      const prompt = state.surfaces.prompt
      if (prompt?.kind !== 'scm' || prompt.value.kind !== 'deleteRemoteTag') {
        return { state, effects: [] }
      }
      if (prompt.value.tag === event.tag) return { state, effects: [] }
      const surfaces = transitionSurfaces(state.surfaces, {
        type: 'update-prompt',
        prompt: {
          kind: 'scm',
          value: { ...prompt.value, tag: event.tag },
          id: prompt.id,
        },
      })
      return { state: { ...state, surfaces }, effects: [] }
    }
    case 'scm/ref-set': {
      if (state.changes.busy !== null) return { state, effects: [] }
      const prompt = state.surfaces.prompt
      if (prompt?.kind !== 'scm' || prompt.value.kind !== 'checkoutRef') {
        return { state, effects: [] }
      }
      if (prompt.value.ref === event.ref) return { state, effects: [] }
      const surfaces = transitionSurfaces(state.surfaces, {
        type: 'update-prompt',
        prompt: {
          kind: 'scm',
          value: { ...prompt.value, ref: event.ref },
          id: prompt.id,
        },
      })
      return { state: { ...state, surfaces }, effects: [] }
    }
    case 'scm/close-requested': {
      if (state.changes.busy !== null) return { state, effects: [] }
      if (state.surfaces.prompt?.kind !== 'scm') return { state, effects: [] }
      const surfaces = transitionSurfaces(state.surfaces, {
        type: 'close-prompt',
        kind: 'scm',
      })
      if (surfaces === state.surfaces) return { state, effects: [] }
      return { state: { ...state, surfaces }, effects: [] }
    }
    case 'scm/submit-requested': {
      if (!canStartWrite(state)) return { state, effects: [] }
      const prompt = state.surfaces.prompt
      if (prompt?.kind !== 'scm') return { state, effects: [] }
      const dialog = prompt.value
      const scmPromptId = prompt.id
      if (dialog.kind === 'clone') {
        const url = dialog.url.trim()
        const path = dialog.path.trim()
        if (url === '' || path === '') return { state, effects: [] }
        return beginWrite(
          state,
          'clone',
          { kind: 'clone', url, path },
          {
            notice: { key: 'scm.cloneDone', params: { path } },
            branchRefresh: 'reset',
            scmPromptId,
          },
        )
      }
      if (dialog.kind === 'init') {
        const branch = dialog.branch.trim()
        if (branch === '') return { state, effects: [] }
        return beginWrite(
          state,
          'init',
          { kind: 'init', branch, objectFormat: dialog.objectFormat },
          {
            notice: { key: 'scm.initDone', params: { branch } },
            graph: true,
            refreshOnFailure: true,
            branchRefresh: 'reset',
            scmPromptId,
          },
        )
      }
      if (dialog.kind === 'checkoutRef') {
        const ref = dialog.ref.trim()
        if (ref === '') return { state, effects: [] }
        return beginWrite(
          state,
          'checkout-ref',
          { kind: 'checkout-ref', ref },
          {
            notice: { key: 'scm.checkoutDone', params: { name: ref } },
            graph: true,
            branchRefresh: 'reset',
            scmPromptId,
          },
        )
      }
      if (dialog.kind === 'createBranchFrom') {
        const name = dialog.name.trim()
        if (name === '') return { state, effects: [] }
        return beginWrite(
          state,
          'createBranchFrom',
          { kind: 'create-branch-from', source: dialog.source, name },
          {
            notice: { key: 'menu.branchCreated', params: { name } },
            graph: true,
            branchRefresh: 'reset',
            scmPromptId,
          },
        )
      }
      if (dialog.kind === 'renameBranch') {
        const name = dialog.name.trim()
        if (name === '') return { state, effects: [] }
        return beginWrite(
          state,
          'renameBranch',
          { kind: 'rename-branch', name },
          {
            notice: { key: 'scm.renamedBranch', params: { name } },
            graph: true,
            branchRefresh: 'reset',
            scmPromptId,
          },
        )
      }
      const tag = dialog.tag.trim()
      if (tag === '') return { state, effects: [] }
      return beginWrite(
        state,
        'deleteRemoteTag',
        { kind: 'delete-remote-tag', remote: dialog.remote, tag },
        {
          notice: {
            key: 'scm.deletedRemoteTag',
            params: { name: tag, remote: dialog.remote },
          },
          graph: true,
          branchRefresh: 'reset',
          scmPromptId,
        },
      )
    }
    case 'changes/operation-start': {
      if (state.changes.busy !== null) return { state, effects: [] }
      const id = state.changes.lastOperationId + 1
      const busy: ActiveOperation = { id, name: event.name, epoch: state.repository.epoch }
      return {
        state: {
          ...state,
          changes: {
            ...state.changes,
            busy,
            lastOperationId: id,
            actionFailure: null,
          },
        },
        effects: [],
      }
    }
    case 'changes/write-failed': {
      const busy = state.changes.busy
      if (
        busy === null ||
        busy.id !== event.operationId ||
        busy.epoch !== event.epoch ||
        state.repository.epoch !== event.epoch
      ) {
        return { state, effects: [] }
      }
      const failed: PanelState = {
        ...state,
        changes: { ...state.changes, actionFailure: event.failure },
      }
      const plan = state.write.active
      if (plan === null || plan.operationId !== event.operationId || plan.epoch !== event.epoch) {
        return { state: failed, effects: [] }
      }
      const scope = planScope(plan)
      const effects: PanelEffect[] = []
      if (plan.command.kind === 'remove-remote') {
        effects.push({ type: 'refresh-remotes-after-write', scope })
      }
      if (plan.refreshOnFailure) effects.push({ type: 'refresh-status-after-write', scope })
      effects.push({ type: 'finish-write', scope })
      return { state: failed, effects }
    }
    case 'changes/operation-finished': {
      const busy = state.changes.busy
      if (
        busy === null ||
        busy.id !== event.operationId ||
        busy.epoch !== event.epoch ||
        state.repository.epoch !== event.epoch
      ) {
        return { state, effects: [] }
      }
      const active = state.write.active
      const write: WriteSlice =
        active !== null && active.operationId === event.operationId && active.epoch === event.epoch
          ? { active: null }
          : state.write
      const cleared: PanelState = {
        ...state,
        changes: { ...state.changes, busy: null },
        write,
      }
      const pending = state.discovery.pendingSelection
      if (pending === null) return { state: cleared, effects: [] }
      const withPendingCleared: PanelState = {
        ...cleared,
        discovery: { ...cleared.discovery, pendingSelection: null },
      }
      return transitionCore(withPendingCleared, {
        type: 'repository/changed',
        key: pending.key,
        repoId: pending.repoId,
      })
    }
    case 'changes/stage-requested': {
      return beginWrite(state, 'stage', {
        kind: 'stage',
        entries: fileActionEntries(event.entries),
      })
    }
    case 'changes/unstage-requested': {
      return beginWrite(state, 'unstage', {
        kind: 'unstage',
        entries: fileActionEntries(event.entries),
      })
    }
    case 'changes/ignore-requested': {
      const untracked = event.untracked === true
      return beginWrite(
        state,
        'ignore',
        { kind: 'ignore', path: event.path },
        {
          notice: {
            key: untracked ? 'menu.ignored' : 'menu.ignoredTracked',
            params: { path: event.path },
          },
        },
      )
    }
    case 'changes/commit-requested': {
      if (!canStartWrite(state)) return { state, effects: [] }
      const mode = event.mode
      const message = selectMessage(state)
      if (message.trim() === '') return { state, effects: [] }
      const prepared = prepareScmCommand(state)
      const ready: PanelState =
        prepared.changes.actionFailure === null
          ? prepared
          : { ...prepared, changes: { ...prepared.changes, actionFailure: null } }
      const smart = mode === 'commit' || mode === 'commit-push' || mode === 'commit-sync'
      const files = ready.status.status?.files ?? []
      if (smart && files.filter(isStaged).length === 0) {
        if (files.length === 0) {
          return {
            state: {
              ...ready,
              changes: {
                ...ready.changes,
                actionFailure: {
                  code: 'nothing-staged',
                  message: event.nothingMessage ?? '',
                },
              },
            },
            effects: [],
          }
        }
        const surfaces = transitionSurfaces(ready.surfaces, {
          type: 'open-prompt',
          prompt: { kind: 'confirm', value: { kind: 'commitAll', mode } },
        })
        const changes =
          ready.changes.actionFailure === null
            ? ready.changes
            : { ...ready.changes, actionFailure: null }
        return { state: { ...ready, surfaces, changes }, effects: [] }
      }
      return beginWrite(
        ready,
        mode,
        {
          kind: 'commit',
          mode,
          message,
          stageAll: commitStagesAll(mode),
          amend: commitAmends(mode),
          signoff: commitSignsOff(mode),
        },
        { graph: true },
      )
    }
    case 'changes/confirm-accepted': {
      if (!canAcceptConfirm(state)) return { state, effects: [] }
      const prompt = state.surfaces.prompt
      if (prompt?.kind !== 'confirm') return { state, effects: [] }
      const current = prompt.value
      const surfaces = transitionSurfaces(state.surfaces, {
        type: 'close-prompt',
        kind: 'confirm',
      })
      const closed: PanelState = { ...state, surfaces }
      if (current.kind === 'commitAll') {
        const message = selectMessage(closed)
        if (message.trim() === '') return { state: closed, effects: [] }
        const mode = current.mode
        return beginWrite(
          closed,
          mode,
          {
            kind: 'commit',
            mode,
            message,
            stageAll: true,
            amend: commitAmends(mode),
            signoff: commitSignsOff(mode),
          },
          { graph: true },
        )
      }
      if (current.kind === 'discard') {
        return beginWrite(
          closed,
          'discard',
          {
            kind: 'discard',
            side: 'worktree',
            entries: discardEntries([current.entry]),
          },
          { refreshOnFailure: true },
        )
      }
      if (current.kind === 'discardAll') {
        return beginWrite(
          closed,
          'discard',
          {
            kind: 'discard',
            side: 'worktree',
            entries: discardEntries(current.entries),
          },
          { refreshOnFailure: true },
        )
      }
      if (current.kind === 'undoCommit') {
        return beginWrite(
          closed,
          'undo-commit',
          { kind: 'undo-commit' },
          {
            notice: { key: 'commit.undoDone' },
            graph: true,
          },
        )
      }
      if (current.kind === 'dropStash') {
        return beginWrite(
          closed,
          'stash-drop',
          { kind: 'stash-drop', ref: current.ref },
          { notice: { key: 'stash.dropped', params: { ref: current.ref } } },
        )
      }
      if (current.kind === 'dropAllStashes') {
        return beginWrite(
          closed,
          'stash-drop-all',
          { kind: 'stash-drop-all' },
          {
            notice: { key: 'stash.droppedAll' },
          },
        )
      }
      if (current.kind === 'deleteTag') {
        return beginWrite(
          closed,
          'delete-tag',
          { kind: 'delete-tag', tag: current.tag },
          { notice: { key: 'scm.deletedTag', params: { name: current.tag } }, graph: true },
        )
      }
      return beginWrite(
        closed,
        'delete-remote-branch',
        {
          kind: 'delete-remote-branch',
          remote: current.remote,
          branch: current.branch,
        },
        {
          notice: {
            key: 'scm.deletedRemoteBranch',
            params: { remote: current.remote, branch: current.branch },
          },
          graph: true,
        },
      )
    }
    case 'changes/write-succeeded': {
      const plan = matchesActiveWrite(state, event.operationId, event.epoch)
      if (plan === null) return { state, effects: [] }
      const scope = planScope(plan)
      if (plan.command.kind === 'commit') {
        const mode = plan.command.mode
        let next = state
        const key = next.repository.key
        if (key !== null && (next.changes.drafts[key] ?? '') !== '') {
          next = {
            ...next,
            changes: {
              ...next.changes,
              drafts: { ...next.changes.drafts, [key]: '' },
            },
          }
        }
        const effects: PanelEffect[] = []
        if (next.suggestion.active !== null) {
          const requestId = next.suggestion.active.requestId
          next = { ...next, suggestion: { ...next.suggestion, active: null } }
          effects.push({ type: 'abort-suggestion', requestId })
        }
        effects.push({
          type: 'notify',
          notice: 'commit.done',
          params: { hash: commitHash(event.result) },
          success: true,
        })
        if (mode === 'commit-push' || mode === 'commit-sync') {
          effects.push({
            type: 'write-followup',
            scope,
            command: mode === 'commit-push' ? 'push' : 'sync',
          })
        } else {
          effects.push({ type: 'refresh-status-after-write', scope })
          if (plan.graph) effects.push({ type: 'refresh-history-after-write', scope })
          effects.push({ type: 'finish-write', scope })
        }
        return { state: next, effects }
      }
      let next = completeReferencePrompt(state, plan)
      next = completeRemotePrompt(next, plan)
      next = completeScmPrompt(next, plan)
      const effects: PanelEffect[] = []
      if (plan.notice !== null) effects.push(noticeEffect(plan.notice))
      if (plan.command.kind === 'clone') {
        effects.push({ type: 'reload-repositories-after-write', scope, prefer: null })
      } else if (plan.command.kind === 'init') {
        effects.push({
          type: 'reload-repositories-after-write',
          scope,
          prefer: initResultRepoId(event.result),
        })
      }
      if (plan.command.kind === 'add-remote' || plan.command.kind === 'remove-remote') {
        effects.push({ type: 'refresh-remotes-after-write', scope })
      }
      if (plan.branchRefresh !== null) {
        effects.push({
          type: 'refresh-branches-after-write',
          scope,
          mode: plan.branchRefresh,
        })
      }
      effects.push({ type: 'refresh-status-after-write', scope })
      if (plan.graph) effects.push({ type: 'refresh-history-after-write', scope })
      effects.push({ type: 'finish-write', scope })
      return { state: next, effects }
    }
    case 'changes/write-followup-succeeded': {
      const plan = matchesActiveWrite(state, event.operationId, event.epoch)
      if (plan === null || plan.command.kind !== 'commit') return { state, effects: [] }
      const mode = plan.command.mode
      if (mode !== 'commit-push' && mode !== 'commit-sync') return { state, effects: [] }
      const scope = planScope(plan)
      const effects: PanelEffect[] = [
        noticeEffect({
          key: mode === 'commit-push' ? 'remote.pushDone' : 'remote.syncDone',
        }),
        { type: 'refresh-status-after-write', scope },
      ]
      if (plan.graph) effects.push({ type: 'refresh-history-after-write', scope })
      effects.push({ type: 'finish-write', scope })
      return { state, effects }
    }
    case 'changes/write-followup-failed': {
      const plan = matchesActiveWrite(state, event.operationId, event.epoch)
      if (plan === null || plan.command.kind !== 'commit') return { state, effects: [] }
      const mode = plan.command.mode
      if (mode !== 'commit-push' && mode !== 'commit-sync') return { state, effects: [] }
      const scope = planScope(plan)
      const effects: PanelEffect[] = [{ type: 'refresh-status-after-write', scope }]
      if (plan.graph) effects.push({ type: 'refresh-history-after-write', scope })
      effects.push({ type: 'finish-write', scope })
      return {
        state: {
          ...state,
          changes: { ...state.changes, actionFailure: event.failure },
        },
        effects,
      }
    }
    case 'changes/suggestion-requested': {
      if (!canStartWrite(state)) return { state, effects: [] }
      const key = state.repository.key
      if (key === null || state.suggestion.active !== null) return { state, effects: [] }
      const files = state.status.status?.files ?? []
      if (files.length === 0) return { state, effects: [] }
      const requestId = state.suggestion.lastRequestId + 1
      const active: PendingSuggestion = {
        requestId,
        repoKey: key,
        epoch: state.repository.epoch,
        originDraft: selectMessage(state),
      }
      const changes =
        state.changes.actionFailure === null
          ? state.changes
          : { ...state.changes, actionFailure: null }
      return {
        state: {
          ...state,
          changes,
          suggestion: { lastRequestId: requestId, active },
        },
        effects: [
          {
            type: 'request-commit-suggestion',
            scope: {
              repoKey: key,
              repoId: state.repository.repoId,
              epoch: state.repository.epoch,
              operationId: null,
            },
            requestId,
          },
        ],
      }
    }
    case 'changes/suggestion-invalidated': {
      const active = state.suggestion.active
      if (active === null) return { state, effects: [] }
      return {
        state: { ...state, suggestion: { ...state.suggestion, active: null } },
        effects: [{ type: 'abort-suggestion', requestId: active.requestId }],
      }
    }
    case 'changes/suggestion-succeeded': {
      const active = state.suggestion.active
      if (
        active === null ||
        active.requestId !== event.requestId ||
        active.repoKey !== event.repoKey ||
        active.epoch !== event.epoch ||
        state.repository.key !== event.repoKey ||
        state.repository.epoch !== event.epoch
      ) {
        return { state, effects: [] }
      }
      const cleared: PanelState = {
        ...state,
        suggestion: { ...state.suggestion, active: null },
      }
      if (event.message === '' || selectMessage(state) !== active.originDraft) {
        return { state: cleared, effects: [] }
      }
      const filled = setDraftText(cleared, event.message)
      return {
        state: filled,
        effects: [
          {
            type: 'notify',
            notice: 'commit.suggestDone',
            success: true,
            action: {
              labelKey: 'commit.suggestUndo',
              event: {
                type: 'changes/message-undo-requested',
                repoKey: event.repoKey,
                expectedMessage: event.message,
                restoreMessage: active.originDraft,
              },
            },
          },
        ],
      }
    }
    case 'changes/suggestion-failed': {
      const active = state.suggestion.active
      if (
        active === null ||
        active.requestId !== event.requestId ||
        active.repoKey !== event.repoKey ||
        active.epoch !== event.epoch ||
        state.repository.key !== event.repoKey ||
        state.repository.epoch !== event.epoch
      ) {
        return { state, effects: [] }
      }
      const cleared: PanelState = {
        ...state,
        suggestion: { ...state.suggestion, active: null },
      }
      if (event.failure.code === 'cancelled') return { state: cleared, effects: [] }
      const failure =
        event.failure.code === 'timeout'
          ? { ...event.failure, code: 'model-timeout' }
          : event.failure
      return {
        state: {
          ...cleared,
          changes: { ...cleared.changes, actionFailure: failure },
        },
        effects: [],
      }
    }
    case 'changes/message-undo-requested': {
      if (
        state.repository.key !== event.repoKey ||
        selectMessage(state) !== event.expectedMessage
      ) {
        return { state, effects: [] }
      }
      const next = setDraftText(state, event.restoreMessage)
      return next === state ? { state, effects: [] } : { state: next, effects: [] }
    }
    case 'expansion/open-requested': {
      if (state.expansion.expanded.has(event.oid)) return { state, effects: [] }
      const requestId = state.expansion.nextRequestId + 1
      const next = new Map(state.expansion.expanded)
      next.set(event.oid, {
        loading: true,
        failure: null,
        files: [],
        truncated: false,
        requestId,
      })
      const nextState: PanelState = {
        ...state,
        expansion: { expanded: next, nextRequestId: requestId },
      }
      return {
        state: nextState,
        effects: [
          {
            type: 'read-commit-expansion',
            scope: repositoryEffectScope(nextState.repository),
            oid: event.oid,
            requestId,
          },
        ],
      }
    }
    case 'expansion/close-requested': {
      const entry = state.expansion.expanded.get(event.oid)
      if (entry === undefined) return { state, effects: [] }
      const next = new Map(state.expansion.expanded)
      next.delete(event.oid)
      return {
        state: { ...state, expansion: { ...state.expansion, expanded: next } },
        effects: [
          {
            type: 'cancel-commit-expansion',
            oid: event.oid,
            requestId: entry.requestId,
          },
        ],
      }
    }
    case 'expansion/retry-requested': {
      if (!state.expansion.expanded.has(event.oid)) return { state, effects: [] }
      const requestId = state.expansion.nextRequestId + 1
      const next = new Map(state.expansion.expanded)
      next.set(event.oid, {
        loading: true,
        failure: null,
        files: [],
        truncated: false,
        requestId,
      })
      const nextState: PanelState = {
        ...state,
        expansion: { expanded: next, nextRequestId: requestId },
      }
      return {
        state: nextState,
        effects: [
          {
            type: 'read-commit-expansion',
            scope: repositoryEffectScope(nextState.repository),
            oid: event.oid,
            requestId,
          },
        ],
      }
    }
    case 'expansion/clear': {
      if (state.expansion.expanded.size === 0) return { state, effects: [] }
      return {
        state: {
          ...state,
          expansion: { ...state.expansion, expanded: new Map() },
        },
        effects: [{ type: 'cancel-all-commit-expansions' }],
      }
    }
    case 'expansion/load-succeeded': {
      if (!matchesExpansionResult(state, event)) return { state, effects: [] }
      const next = new Map(state.expansion.expanded)
      next.set(event.oid, {
        loading: false,
        failure: null,
        files: event.files,
        truncated: event.truncated,
        requestId: event.requestId,
      })
      return {
        state: { ...state, expansion: { ...state.expansion, expanded: next } },
        effects: [],
      }
    }
    case 'expansion/load-failed': {
      if (!matchesExpansionResult(state, event)) return { state, effects: [] }
      const next = new Map(state.expansion.expanded)
      next.set(event.oid, {
        loading: false,
        failure: event.failure,
        files: [],
        truncated: false,
        requestId: event.requestId,
      })
      return {
        state: { ...state, expansion: { ...state.expansion, expanded: next } },
        effects: [],
      }
    }
    case 'branches/load-started': {
      if (!matchesScope(state, event)) return { state, effects: [] }
      const requestId = state.branches.requestId + 1
      return {
        state: {
          ...state,
          branches: { ...state.branches, loading: true, requestId },
        },
        effects: [],
      }
    }
    case 'branches/loaded': {
      if (!matchesScope(state, event) || state.branches.requestId !== event.requestId) {
        return { state, effects: [] }
      }
      return {
        state: {
          ...state,
          branches: {
            ...state.branches,
            branches: event.branches,
            remoteBranches: event.remoteBranches,
            loading: false,
            failure: null,
          },
        },
        effects: [],
      }
    }
    case 'branches/load-failed': {
      if (!matchesScope(state, event) || state.branches.requestId !== event.requestId) {
        return { state, effects: [] }
      }
      return {
        state: {
          ...state,
          branches: { ...state.branches, loading: false, failure: event.failure },
        },
        effects: [],
      }
    }
    case 'branches/load-finished': {
      if (
        !matchesScope(state, event) ||
        state.branches.requestId !== event.requestId ||
        !state.branches.loading
      ) {
        return { state, effects: [] }
      }
      return {
        state: { ...state, branches: { ...state.branches, loading: false } },
        effects: [],
      }
    }
    case 'branches/reset': {
      const next: PanelState = {
        ...state,
        branches: {
          branches: null,
          remoteBranches: null,
          loading: false,
          failure: null,
          requestId: state.branches.requestId + 1,
        },
      }
      return {
        state: next,
        effects: lazyBranchRead(next),
      }
    }
    case 'scmLists/load-started': {
      if (
        state.repository.key !== event.repoKey ||
        state.repository.repoId !== event.repoId ||
        state.repository.epoch !== event.epoch
      ) {
        return { state, effects: [] }
      }
      return {
        state: {
          ...state,
          scmLists: {
            lists: scmListsReducer(state.scmLists.lists, { type: 'start' }),
            requestId: state.scmLists.requestId + 1,
          },
        },
        effects: [],
      }
    }
    case 'scmLists/reload-requested': {
      return { state, effects: [readScmListsEffect(state, 'reload')] }
    }
    case 'scmLists/branches-loaded': {
      if (!matchesScmListsRound(state, event)) return { state, effects: [] }
      let lists = scmListsReducer(state.scmLists.lists, {
        type: 'loaded',
        key: 'branches',
        items: event.branches,
      })
      lists = scmListsReducer(lists, {
        type: 'loaded',
        key: 'remoteBranches',
        items: event.remoteBranches,
      })
      return {
        state: { ...state, scmLists: { ...state.scmLists, lists } },
        effects: [],
      }
    }
    case 'scmLists/branches-failed': {
      if (!matchesScmListsRound(state, event)) return { state, effects: [] }
      let lists = scmListsReducer(state.scmLists.lists, {
        type: 'failed',
        key: 'branches',
        failure: event.failure,
      })
      lists = scmListsReducer(lists, {
        type: 'failed',
        key: 'remoteBranches',
        failure: event.failure,
      })
      return {
        state: { ...state, scmLists: { ...state.scmLists, lists } },
        effects: [],
      }
    }
    case 'scmLists/branches-finished': {
      if (!matchesScmListsRound(state, event)) return { state, effects: [] }
      let lists = scmListsReducer(state.scmLists.lists, {
        type: 'cancelled',
        key: 'branches',
      })
      lists = scmListsReducer(lists, {
        type: 'cancelled',
        key: 'remoteBranches',
      })
      return {
        state: { ...state, scmLists: { ...state.scmLists, lists } },
        effects: [],
      }
    }
    case 'scmLists/loaded': {
      if (!matchesScmListsRound(state, event)) return { state, effects: [] }
      let lists = state.scmLists.lists
      if (event.key === 'tags') {
        lists = scmListsReducer(lists, { type: 'loaded', key: 'tags', items: event.items })
      } else if (event.key === 'stashes') {
        lists = scmListsReducer(lists, { type: 'loaded', key: 'stashes', items: event.items })
      } else {
        lists = scmListsReducer(lists, { type: 'loaded', key: 'remotes', items: event.items })
      }
      return {
        state: { ...state, scmLists: { ...state.scmLists, lists } },
        effects: [],
      }
    }
    case 'scmLists/failed': {
      if (!matchesScmListsRound(state, event)) return { state, effects: [] }
      let lists = state.scmLists.lists
      if (event.key === 'tags') {
        lists = scmListsReducer(lists, {
          type: 'failed',
          key: 'tags',
          failure: event.failure,
        })
      } else if (event.key === 'stashes') {
        lists = scmListsReducer(lists, {
          type: 'failed',
          key: 'stashes',
          failure: event.failure,
        })
      } else {
        lists = scmListsReducer(lists, {
          type: 'failed',
          key: 'remotes',
          failure: event.failure,
        })
      }
      return {
        state: { ...state, scmLists: { ...state.scmLists, lists } },
        effects: [],
      }
    }
    case 'scmLists/finished': {
      if (!matchesScmListsRound(state, event)) return { state, effects: [] }
      let lists = state.scmLists.lists
      if (event.key === 'tags') {
        lists = scmListsReducer(lists, { type: 'cancelled', key: 'tags' })
      } else if (event.key === 'stashes') {
        lists = scmListsReducer(lists, { type: 'cancelled', key: 'stashes' })
      } else {
        lists = scmListsReducer(lists, { type: 'cancelled', key: 'remotes' })
      }
      return {
        state: { ...state, scmLists: { ...state.scmLists, lists } },
        effects: [],
      }
    }
    case 'branches/checkout-requested': {
      if (!canStartWrite(state) || selectCurrentRepo(state) === null) {
        return { state, effects: [] }
      }
      if (event.branch === '') return { state, effects: [] }
      let nextState = state
      const surfaces = closePickerAndMenu(state.surfaces)
      if (surfaces !== state.surfaces) nextState = { ...state, surfaces }
      return beginWrite(
        nextState,
        'checkout',
        { kind: 'checkout', branch: event.branch },
        { graph: true, branchRefresh: 'reset' },
      )
    }
    case 'branches/picker-checkout-requested': {
      if (!canStartWrite(state) || selectCurrentRepo(state) === null) {
        return { state, effects: [] }
      }
      const choice = checkoutChoice(event.choice, state.branches.branches)
      if (choice === null) return { state, effects: [] }
      if (choice.kind === 'local') {
        if (choice.name === '') return { state, effects: [] }
        return beginWrite(
          state,
          'checkout',
          { kind: 'checkout', branch: choice.name },
          { graph: true, branchRefresh: 'reload' },
        )
      }
      if (choice.remote === '' || choice.branch === '') return { state, effects: [] }
      return beginWrite(
        state,
        'checkout-remote',
        { kind: 'checkout-remote', remote: choice.remote, branch: choice.branch },
        {
          notice: {
            key: 'branch.checkedOutRemote',
            params: { name: `${choice.remote}/${choice.branch}` },
          },
          graph: true,
          branchRefresh: 'reload',
        },
      )
    }
    case 'changeView/folder-toggled': {
      const collapsedFolders = toggleCollapsedFolder(
        state.changeView.collapsedFolders,
        event.mode,
        event.path,
      )
      return {
        state: { ...state, changeView: { collapsedFolders } },
        effects: [],
      }
    }
    case 'changeView/folders-reset': {
      if (state.changeView.collapsedFolders === NO_COLLAPSED_FOLDERS) {
        return { state, effects: [] }
      }
      return {
        state: { ...state, changeView: { collapsedFolders: NO_COLLAPSED_FOLDERS } },
        effects: [],
      }
    }
    case 'discovery/load-started': {
      return {
        state: {
          ...state,
          discovery: {
            ...state.discovery,
            loading: true,
            failure: null,
            requestId: state.discovery.requestId + 1,
          },
        },
        effects: [],
      }
    }
    case 'discovery/load-succeeded': {
      if (event.requestId !== state.discovery.requestId) return { state, effects: [] }
      const list = Array.isArray(event.value.repositories)
        ? [...event.value.repositories].sort(byRelativePath)
        : []
      const previous = state.repository
      const previousKey = previous.key
      const hadPrevious =
        previousKey !== null &&
        state.discovery.repositories.some((entry) => entry.root === previousKey)
      let nextKey = previousKey
      let nextId = previous.repoId
      let missingKey: string | null = null
      const preferred =
        event.prefer === undefined ? undefined : list.find((entry) => entry.repoId === event.prefer)
      if (preferred !== undefined) {
        nextKey = preferred.root
        nextId = preferred.repoId
      } else if (previousKey !== null) {
        const kept = list.find((entry) => entry.root === previousKey)
        if (kept !== undefined) {
          nextKey = kept.root
          nextId = kept.repoId
        } else {
          missingKey = previousKey
          const fallback = list.find((entry) => entry.containsSession) ?? list[0]
          nextKey = fallback?.root ?? null
          nextId = fallback?.repoId ?? null
        }
      } else {
        const fallback = list.find((entry) => entry.containsSession) ?? list[0]
        nextKey = fallback?.root ?? null
        nextId = fallback?.repoId ?? null
      }
      const repoResult = transitionCore(state, {
        type: 'repository/changed',
        key: nextKey,
        repoId: nextId,
      })
      const actual = repoResult.state.repository
      let missingReported = state.discovery.missingReported
      const effects = [...repoResult.effects]
      if (actual.key !== previousKey) missingReported = false
      if (missingKey !== null && hadPrevious && !missingReported) {
        missingReported = true
        effects.push({ type: 'notify', notice: 'repositories.missing', success: false })
      }
      const pendingSelection = actual.key !== nextKey ? { key: nextKey, repoId: nextId } : null
      const sessionDirectory =
        typeof event.value.sessionDirectory === 'string' ? event.value.sessionDirectory : ''
      const nextState: PanelState = {
        ...repoResult.state,
        discovery: {
          ...repoResult.state.discovery,
          sessionDirectory,
          repositories: list,
          truncated: event.value.truncated === true,
          failure: null,
          loading: false,
          pendingSelection,
          missingReported,
        },
      }
      return { state: nextState, effects }
    }
    case 'discovery/load-failed': {
      if (event.requestId !== state.discovery.requestId) return { state, effects: [] }
      return {
        state: {
          ...state,
          discovery: { ...state.discovery, loading: false, failure: event.failure },
        },
        effects: [],
      }
    }
    case 'discovery/load-cancelled': {
      if (event.requestId !== state.discovery.requestId) return { state, effects: [] }
      if (!state.discovery.loading) return { state, effects: [] }
      return {
        state: { ...state, discovery: { ...state.discovery, loading: false } },
        effects: [],
      }
    }
    case 'discovery/select-requested': {
      if (!canStartWrite(state)) return { state, effects: [] }
      if (state.repository.repoId === event.repoId) return { state, effects: [] }
      const entry = state.discovery.repositories.find(
        (candidate) => candidate.repoId === event.repoId,
      )
      if (entry === undefined) return { state, effects: [] }
      return transitionCore(state, {
        type: 'repository/changed',
        key: entry.root,
        repoId: entry.repoId,
      })
    }
    case 'status/load-started': {
      if (!matchesScope(state, event)) return { state, effects: [] }
      return {
        state: {
          ...state,
          status: {
            ...state.status,
            requestId: state.status.requestId + 1,
            loading: event.silent ? state.status.loading : true,
            inFlight: true,
            queued: false,
          },
        },
        effects: [],
      }
    }
    case 'status/queued': {
      if (!matchesScope(state, event) || state.status.requestId !== event.requestId) {
        return { state, effects: [] }
      }
      if (state.status.queued) return { state, effects: [] }
      return {
        state: { ...state, status: { ...state.status, queued: true } },
        effects: [],
      }
    }
    case 'status/loaded': {
      if (!matchesScope(state, event) || state.status.requestId !== event.requestId) {
        return { state, effects: [] }
      }
      return {
        state: {
          ...state,
          status: {
            ...state.status,
            status: event.status,
            failure: null,
            queued: false,
            loading: event.done ? false : state.status.loading,
            inFlight: !event.done,
          },
        },
        effects: [],
      }
    }
    case 'status/load-failed': {
      if (!matchesScope(state, event) || state.status.requestId !== event.requestId) {
        return { state, effects: [] }
      }
      return {
        state: {
          ...state,
          status: {
            ...state.status,
            failure: event.failure,
            queued: false,
            loading: event.done ? false : state.status.loading,
            inFlight: !event.done,
          },
        },
        effects: [],
      }
    }
    case 'status/finished': {
      if (!matchesScope(state, event) || state.status.requestId !== event.requestId) {
        return { state, effects: [] }
      }
      if (!state.status.inFlight && !state.status.loading && !state.status.queued) {
        return { state, effects: [] }
      }
      return {
        state: {
          ...state,
          status: { ...state.status, loading: false, inFlight: false, queued: false },
        },
        effects: [],
      }
    }
    case 'status/failure-set': {
      if (state.status.failure === event.failure) return { state, effects: [] }
      return {
        state: { ...state, status: { ...state.status, failure: event.failure } },
        effects: [],
      }
    }
    case 'history/graph-started': {
      if (!matchesScope(state, event)) return { state, effects: [] }
      return {
        state: {
          ...state,
          history: {
            ...state.history,
            generation: state.history.generation + 1,
            graphLoading: true,
            graphFailure: null,
            moreLoading: false,
            moreFailure: null,
          },
        },
        effects: [],
      }
    }
    case 'history/graph-loaded': {
      if (!matchesScope(state, event) || state.history.generation !== event.generation) {
        return { state, effects: [] }
      }
      const rawCommits = Array.isArray(event.value.commits) ? event.value.commits : []
      const limit = historyLimit(event.value.limit)
      const commits = rawCommits.length > limit ? rawCommits.slice(0, limit) : rawCommits
      const truncated = event.value.truncated === true || rawCommits.length > limit
      const hasMore = event.value.hasMore === true && !truncated && commits.length < limit
      return {
        state: {
          ...state,
          history: {
            ...state.history,
            graph: commits,
            references: isGraphReferences(event.value.references) ? event.value.references : null,
            graphLoading: false,
            graphFailure: null,
            hasMore,
            truncated,
            limit,
            moreLoading: false,
            moreFailure: null,
            offset: commits.length,
          },
        },
        effects: [],
      }
    }
    case 'history/graph-failed': {
      if (!matchesScope(state, event) || state.history.generation !== event.generation) {
        return { state, effects: [] }
      }
      if (event.failure.code === 'not-a-repository') {
        return {
          state: {
            ...state,
            history: {
              ...state.history,
              graph: [],
              references: null,
              graphLoading: false,
              graphFailure: null,
              hasMore: false,
              truncated: false,
              limit: MAX_LOADED_HISTORY_COMMITS,
              moreLoading: false,
              moreFailure: null,
              offset: 0,
            },
          },
          effects: [],
        }
      }
      return {
        state: {
          ...state,
          history: { ...state.history, graphLoading: false, graphFailure: event.failure },
        },
        effects: [],
      }
    }
    case 'history/references-started': {
      if (!matchesScope(state, event)) return { state, effects: [] }
      return {
        state: {
          ...state,
          history: {
            ...state.history,
            referencesRequestId: state.history.referencesRequestId + 1,
          },
        },
        effects: [],
      }
    }
    case 'history/references-loaded': {
      if (
        !matchesScope(state, event) ||
        state.history.generation !== event.generation ||
        state.history.referencesRequestId !== event.requestId
      ) {
        return { state, effects: [] }
      }
      return {
        state: {
          ...state,
          history: { ...state.history, references: event.references },
        },
        effects: [],
      }
    }
    case 'history/more-requested': {
      if (!matchesScope(state, event)) return { state, effects: [] }
      const history = state.history
      if (
        history.moreLoading ||
        history.graphLoading ||
        !history.hasMore ||
        history.truncated ||
        (history.graph !== null && history.graph.length >= history.limit)
      ) {
        return { state, effects: [] }
      }
      return {
        state: {
          ...state,
          history: {
            ...history,
            moreRequestId: history.moreRequestId + 1,
            moreLoading: true,
            moreFailure: null,
          },
        },
        effects: [],
      }
    }
    case 'history/more-loaded': {
      if (
        !matchesScope(state, event) ||
        state.history.generation !== event.generation ||
        state.history.moreRequestId !== event.requestId ||
        !state.history.moreLoading
      ) {
        return { state, effects: [] }
      }
      return {
        state: { ...state, history: appendHistoryPage(state, event.value) },
        effects: [],
      }
    }
    case 'history/more-failed': {
      if (
        !matchesScope(state, event) ||
        state.history.generation !== event.generation ||
        state.history.moreRequestId !== event.requestId ||
        !state.history.moreLoading
      ) {
        return { state, effects: [] }
      }
      return {
        state: {
          ...state,
          history: {
            ...state.history,
            moreLoading: false,
            moreFailure: event.failure,
          },
        },
        effects: [],
      }
    }
    case 'history/cleared': {
      return {
        state: {
          ...state,
          history: resetHistory(
            state.history.generation + 1,
            state.history.referencesRequestId + 1,
            state.history.moreRequestId + 1,
          ),
        },
        effects: [],
      }
    }
    case 'repository-sync/loaded': {
      if (state.repositorySync.requestId !== event.requestId || !state.repositorySync.loading) {
        return { state, effects: [] }
      }
      const actions = normalizeRepositorySyncStates(
        Array.isArray(event.actions) ? event.actions : [],
        state.repositorySync.requestedIds,
      )
      return {
        state: {
          ...state,
          repositorySync: {
            ...state.repositorySync,
            actions,
            requestedIds: [],
            loading: false,
          },
        },
        effects: [],
      }
    }
    case 'repository-sync/load-failed': {
      if (state.repositorySync.requestId !== event.requestId || !state.repositorySync.loading) {
        return { state, effects: [] }
      }
      const actions = retainRepositorySyncStates(
        state.repositorySync.actions,
        state.repositorySync.requestedIds,
      )
      return {
        state: {
          ...state,
          repositorySync: {
            ...state.repositorySync,
            actions,
            requestedIds: [],
            loading: false,
          },
        },
        effects: [],
      }
    }
    case 'repository-sync/load-finished': {
      if (state.repositorySync.requestId !== event.requestId || !state.repositorySync.loading) {
        return { state, effects: [] }
      }
      return {
        state: {
          ...state,
          repositorySync: {
            ...state.repositorySync,
            requestedIds: [],
            loading: false,
          },
        },
        effects: [],
      }
    }
    case 'remote/read-requested': {
      const key = state.repository.key
      const repoId = state.repository.repoId
      if (key === null || repoId === null) return { state, effects: [] }
      return {
        state,
        effects: [
          {
            type: 'read-remotes',
            scope: {
              repoKey: key,
              repoId,
              epoch: state.repository.epoch,
              operationId: null,
            },
            mode: 'fresh',
          },
        ],
      }
    }
    case 'remote/load-started': {
      if (state.repository.key !== event.repoKey || state.repository.epoch !== event.epoch) {
        return { state, effects: [] }
      }
      return {
        state: {
          ...state,
          remote: {
            ...state.remote,
            requestId: state.remote.requestId + 1,
            loading: true,
            failure: null,
            generation: event.epoch,
          },
        },
        effects: [],
      }
    }
    case 'remote/loaded': {
      if (
        state.repository.key !== event.repoKey ||
        state.repository.epoch !== event.epoch ||
        state.remote.generation !== event.epoch ||
        state.remote.requestId !== event.requestId
      ) {
        return { state, effects: [] }
      }
      const remotes = Array.isArray(event.remotes) ? event.remotes : []
      const nextRemote: RemoteSlice = {
        ...state.remote,
        remotes,
        loading: false,
        failure: null,
        generation: event.epoch,
      }
      const pending = state.remote.pending
      if (pending === null) {
        return { state: { ...state, remote: nextRemote }, effects: [] }
      }
      const token = pending.token
      const clearedRemote: RemoteSlice = { ...nextRemote, pending: null }
      if (state.surfaces.remoteIntent !== token) {
        return { state: { ...state, remote: clearedRemote }, effects: [] }
      }
      const finishedSurfaces = transitionSurfaces(state.surfaces, {
        type: 'finish-remote',
        intent: token,
      })
      const atRest: PanelState = {
        ...state,
        surfaces: finishedSurfaces,
        changes:
          state.changes.actionFailure === null
            ? state.changes
            : { ...state.changes, actionFailure: null },
        remote: clearedRemote,
      }
      if (pending.kind === 'publish') {
        if (remotes.length === 0) {
          return {
            state: {
              ...atRest,
              changes: { ...atRest.changes, actionFailure: { code: 'no-remotes' } },
            },
            effects: [],
          }
        }
        const only = remotes[0]
        if (remotes.length === 1 && only !== undefined) {
          const repo = selectCurrentRepo(state)
          const safe =
            canStartWrite(state) &&
            repo !== null &&
            repo.detached !== true &&
            repo.unborn !== true &&
            sameRemoteBranch(
              pending.branch ?? remoteBranchSnapshot(state),
              remoteBranchSnapshot(state),
            )
          if (!safe) return { state: atRest, effects: [] }
          return beginWrite(
            atRest,
            'publish',
            { kind: 'publish', remote: only.name },
            {
              notice: { key: REMOTE_NOTICE_KEYS.publish },
              graph: true,
              refreshOnFailure: true,
            },
          )
        }
        const repo = selectCurrentRepo(state)
        const safe =
          canStartWrite(state) && repo !== null && repo.detached !== true && repo.unborn !== true
        if (!safe) return { state: atRest, effects: [] }
        const first = remotes[0]
        if (first === undefined) return { state: atRest, effects: [] }
        const preferred = remotes.find((remote) => remote.name === 'origin')?.name ?? first.name
        const surfaces = openRemotePrompt(
          finishedSurfaces,
          { kind: 'publish', name: preferred, url: '' },
          Symbol('remote prompt'),
        )
        return { state: { ...atRest, surfaces }, effects: [] }
      }
      const first = remotes[0]
      if (first === undefined) {
        return {
          state: {
            ...atRest,
            changes: { ...atRest.changes, actionFailure: { code: 'no-remotes' } },
          },
          effects: [],
        }
      }
      if (!canStartWrite(state)) return { state: atRest, effects: [] }
      const surfaces = openRemotePrompt(
        finishedSurfaces,
        { kind: 'remove', name: first.name, url: '' },
        Symbol('remote prompt'),
      )
      return { state: { ...atRest, surfaces }, effects: [] }
    }
    case 'remote/load-failed': {
      if (
        state.repository.key !== event.repoKey ||
        state.repository.epoch !== event.epoch ||
        state.remote.generation !== event.epoch ||
        state.remote.requestId !== event.requestId
      ) {
        return { state, effects: [] }
      }
      const nextRemote: RemoteSlice = {
        ...state.remote,
        loading: false,
        failure: event.failure,
        generation: event.epoch,
      }
      const pending = state.remote.pending
      if (pending === null) {
        return { state: { ...state, remote: nextRemote }, effects: [] }
      }
      const clearedRemote: RemoteSlice = { ...nextRemote, pending: null }
      if (state.surfaces.remoteIntent !== pending.token) {
        return { state: { ...state, remote: clearedRemote }, effects: [] }
      }
      return {
        state: {
          ...state,
          surfaces: transitionSurfaces(state.surfaces, {
            type: 'finish-remote',
            intent: pending.token,
          }),
          changes: { ...state.changes, actionFailure: event.failure },
          remote: clearedRemote,
        },
        effects: [],
      }
    }
    case 'remote/load-finished': {
      if (
        state.repository.key !== event.repoKey ||
        state.repository.epoch !== event.epoch ||
        state.remote.generation !== event.epoch ||
        state.remote.requestId !== event.requestId
      ) {
        return { state, effects: [] }
      }
      const nextRemote: RemoteSlice = {
        ...state.remote,
        loading: false,
      }
      const pending = state.remote.pending
      if (pending === null) {
        return { state: { ...state, remote: nextRemote }, effects: [] }
      }
      const clearedRemote: RemoteSlice = { ...nextRemote, pending: null }
      if (state.surfaces.remoteIntent !== pending.token) {
        return { state: { ...state, remote: clearedRemote }, effects: [] }
      }
      return {
        state: {
          ...state,
          surfaces: transitionSurfaces(state.surfaces, {
            type: 'finish-remote',
            intent: pending.token,
          }),
          changes: { ...state.changes, actionFailure: { code: 'remotes' } },
          remote: clearedRemote,
        },
        effects: [],
      }
    }
    case 'remote/field-set': {
      if (state.changes.busy !== null) return { state, effects: [] }
      const prompt = state.surfaces.prompt
      if (prompt?.kind !== 'remote') return { state, effects: [] }
      if (prompt.value[event.field] === event.value) return { state, effects: [] }
      const surfaces = transitionSurfaces(state.surfaces, {
        type: 'update-prompt',
        prompt: {
          kind: 'remote',
          value: { ...prompt.value, [event.field]: event.value },
          id: prompt.id,
        },
      })
      return { state: { ...state, surfaces }, effects: [] }
    }
    case 'remote/add-requested': {
      if (state.changes.busy !== null || !remoteRepositoryReady(state)) {
        return { state, effects: [] }
      }
      const surfaces = openRemotePrompt(
        state.surfaces,
        { kind: 'add', name: '', url: '' },
        Symbol('remote prompt'),
      )
      const changes =
        state.changes.actionFailure === null
          ? state.changes
          : { ...state.changes, actionFailure: null }
      return { state: { ...state, surfaces, changes }, effects: [] }
    }
    case 'remote/remove-requested': {
      if (state.changes.busy !== null || !remoteRepositoryReady(state)) {
        return { state, effects: [] }
      }
      const key = state.repository.key
      const repoId = state.repository.repoId
      if (key === null || repoId === null) return { state, effects: [] }
      const token = Symbol('remote intent')
      const surfaces = transitionSurfaces(state.surfaces, {
        type: 'start-remote',
        intent: token,
      })
      const changes =
        state.changes.actionFailure === null
          ? state.changes
          : { ...state.changes, actionFailure: null }
      return {
        state: {
          ...state,
          surfaces,
          changes,
          remote: {
            ...state.remote,
            pending: { token, kind: 'remove', branch: null },
          },
        },
        effects: [
          {
            type: 'read-remotes',
            scope: {
              repoKey: key,
              repoId,
              epoch: state.repository.epoch,
              operationId: null,
            },
            mode: 'fresh',
          },
        ],
      }
    }
    case 'remote/publish-requested': {
      if (state.changes.busy !== null || !remoteRepositoryReady(state)) {
        return { state, effects: [] }
      }
      const repo = selectCurrentRepo(state)
      if (repo === null || repo.detached === true || repo.unborn === true) {
        return { state, effects: [] }
      }
      const key = state.repository.key
      const repoId = state.repository.repoId
      if (key === null || repoId === null) return { state, effects: [] }
      const epoch = state.repository.epoch
      const cached = state.remote.generation === epoch ? state.remote.remotes : null
      const prepared = transitionSurfaces(state.surfaces, { type: 'prepare-command' })
      const changes =
        state.changes.actionFailure === null
          ? state.changes
          : { ...state.changes, actionFailure: null }
      if (cached === null) {
        const token = Symbol('remote intent')
        const surfaces = transitionSurfaces(state.surfaces, {
          type: 'start-remote',
          intent: token,
        })
        return {
          state: {
            ...state,
            surfaces,
            changes,
            remote: {
              ...state.remote,
              pending: {
                token,
                kind: 'publish',
                branch: remoteBranchSnapshot(state),
              },
            },
          },
          effects: [
            {
              type: 'read-remotes',
              scope: { repoKey: key, repoId, epoch, operationId: null },
              mode: 'fresh',
            },
          ],
        }
      }
      if (cached.length === 0) {
        return {
          state: {
            ...state,
            surfaces: prepared,
            changes: { ...changes, actionFailure: { code: 'no-remotes' } },
          },
          effects: [],
        }
      }
      const only = cached[0]
      if (cached.length === 1 && only !== undefined) {
        return beginWrite(
          { ...state, surfaces: prepared, changes },
          'publish',
          { kind: 'publish', remote: only.name },
          {
            notice: { key: REMOTE_NOTICE_KEYS.publish },
            graph: true,
            refreshOnFailure: true,
          },
        )
      }
      const first = cached[0]
      if (first === undefined) return { state, effects: [] }
      const preferred = cached.find((remote) => remote.name === 'origin')?.name ?? first.name
      const surfaces = openRemotePrompt(
        prepared,
        { kind: 'publish', name: preferred, url: '' },
        Symbol('remote prompt'),
      )
      return {
        state: { ...state, surfaces, changes },
        effects: [],
      }
    }
    case 'remote/close-requested': {
      if (state.changes.busy !== null) return { state, effects: [] }
      if (state.surfaces.prompt?.kind !== 'remote') return { state, effects: [] }
      const surfaces = transitionSurfaces(state.surfaces, {
        type: 'close-prompt',
        kind: 'remote',
      })
      return { state: { ...state, surfaces }, effects: [] }
    }
    case 'remote/submit-requested': {
      if (!canStartWrite(state)) return { state, effects: [] }
      const prompt = state.surfaces.prompt
      if (prompt?.kind !== 'remote') return { state, effects: [] }
      const dialog = prompt.value
      const remotePromptId = prompt.id
      if (dialog.kind === 'publish') {
        if (dialog.name === '') return { state, effects: [] }
        return beginWrite(
          state,
          'publish',
          { kind: 'publish', remote: dialog.name },
          {
            notice: { key: REMOTE_NOTICE_KEYS.publish },
            graph: true,
            refreshOnFailure: true,
            remotePromptId,
          },
        )
      }
      if (dialog.kind === 'add') {
        const name = dialog.name.trim()
        const url = dialog.url.trim()
        if (name === '' || url === '') return { state, effects: [] }
        return beginWrite(
          state,
          'add-remote',
          { kind: 'add-remote', name, url },
          {
            notice: { key: REMOTE_NOTICE_KEYS.addRemote, params: { name } },
            graph: true,
            refreshOnFailure: true,
            remotePromptId,
          },
        )
      }
      if (dialog.name === '') return { state, effects: [] }
      return beginWrite(
        state,
        'remove-remote',
        { kind: 'remove-remote', name: dialog.name },
        {
          notice: {
            key: REMOTE_NOTICE_KEYS.removeRemote,
            params: { name: dialog.name },
          },
          graph: true,
          refreshOnFailure: true,
          remotePromptId,
        },
      )
    }
    case 'remote/command-requested': {
      if (!canStartWrite(state) || !remoteCommandGuard(state, event)) {
        return { state, effects: [] }
      }
      const surfaces = transitionSurfaces(state.surfaces, { type: 'prepare-command' })
      const spec = remoteCommandSpec(event)
      const prepared: PanelState = {
        ...state,
        surfaces,
        changes:
          state.changes.actionFailure === null
            ? state.changes
            : { ...state.changes, actionFailure: null },
      }
      return beginWrite(prepared, spec.name, spec.command, {
        notice: spec.notice,
        graph: true,
        refreshOnFailure: true,
        branchRefresh: 'reset',
      })
    }
    case 'scm/command-requested': {
      return transitionScmCommand(state, event.command)
    }
    case 'live/subscribe-started': {
      if (!matchesScope(state, event)) return { state, effects: [] }
      return {
        state: {
          ...state,
          live: { ...state.live, subscribeRequestId: state.live.subscribeRequestId + 1 },
        },
        effects: [],
      }
    }
    case 'live/subscribe-succeeded': {
      if (!matchesScope(state, event) || state.live.subscribeRequestId !== event.requestId) {
        return { state, effects: [] }
      }
      const watching = event.result.watching === true
      return {
        state: {
          ...state,
          live: {
            ...state.live,
            watching,
            baseline: { worktree: event.result.worktree, references: event.result.references },
            fallbackWarned: watching ? false : state.live.fallbackWarned,
          },
        },
        effects: [],
      }
    }
    case 'live/subscribe-failed': {
      if (!matchesScope(state, event) || state.live.subscribeRequestId !== event.requestId) {
        return { state, effects: [] }
      }
      const warned = !state.live.fallbackWarned
      return {
        state: {
          ...state,
          live: {
            ...state.live,
            watching: false,
            baseline: null,
            fallbackWarned: true,
          },
        },
        effects: warned ? [{ type: 'warn-watch-fallback', cause: event.cause }] : [],
      }
    }
    case 'live/poll-started': {
      if (!matchesScope(state, event) || state.live.pollInFlight) return { state, effects: [] }
      return {
        state: {
          ...state,
          live: {
            ...state.live,
            pollRequestId: state.live.pollRequestId + 1,
            pollInFlight: true,
          },
        },
        effects: [],
      }
    }
    case 'live/poll-succeeded': {
      if (!matchesScope(state, event) || state.live.pollRequestId !== event.requestId) {
        return { state, effects: [] }
      }
      const live = state.live
      if (event.result.watching !== true) {
        if (!live.watching && live.baseline === null) return { state, effects: [] }
        return {
          state: { ...state, live: { ...live, watching: false, baseline: null } },
          effects: [],
        }
      }
      const counters: SignalBaseline = {
        worktree: event.result.worktree,
        references: event.result.references,
      }
      if (!live.watching) {
        return {
          state: {
            ...state,
            live: { ...live, watching: true, baseline: counters, fallbackWarned: false },
          },
          effects: [{ type: 'refresh-references' }],
        }
      }
      const previous = live.baseline
      if (previous === null) {
        return {
          state: {
            ...state,
            live: { ...live, baseline: counters, fallbackWarned: false },
          },
          effects: [],
        }
      }
      const worktreeMoved = event.result.worktree !== previous.worktree
      const referencesMoved = event.result.references !== previous.references
      if (!worktreeMoved && !referencesMoved) {
        if (!live.fallbackWarned) return { state, effects: [] }
        return {
          state: { ...state, live: { ...live, fallbackWarned: false } },
          effects: [],
        }
      }
      if (
        state.status.inFlight ||
        state.changes.busy !== null ||
        state.surfaces.prompt?.kind === 'confirm'
      ) {
        if (!live.fallbackWarned) return { state, effects: [] }
        return {
          state: { ...state, live: { ...live, fallbackWarned: false } },
          effects: [],
        }
      }
      return {
        state: {
          ...state,
          live: { ...live, baseline: counters, fallbackWarned: false },
        },
        effects: [referencesMoved ? { type: 'refresh-references' } : { type: 'refresh-worktree' }],
      }
    }
    case 'live/poll-failed': {
      if (!matchesScope(state, event) || state.live.pollRequestId !== event.requestId) {
        return { state, effects: [] }
      }
      const warned = !state.live.fallbackWarned
      return {
        state: {
          ...state,
          live: {
            ...state.live,
            watching: false,
            baseline: null,
            fallbackWarned: true,
          },
        },
        effects: warned ? [{ type: 'warn-watch-fallback', cause: event.cause }] : [],
      }
    }
    case 'live/poll-finished': {
      if (!matchesScope(state, event) || state.live.pollRequestId !== event.requestId) {
        return { state, effects: [] }
      }
      if (!state.live.pollInFlight) return { state, effects: [] }
      return {
        state: { ...state, live: { ...state.live, pollInFlight: false } },
        effects: [],
      }
    }
    case 'live/suspended': {
      return {
        state: {
          ...state,
          live: {
            ...state.live,
            watching: false,
            baseline: null,
            subscribeRequestId: state.live.subscribeRequestId + 1,
          },
        },
        effects: [],
      }
    }
  }
}

/**
 * Apply one event, drop a pending remote read-then-act request whenever the
 * surfaces no longer own its intent token, remember the selected repository's
 * live sync state, drive the row sync-state lifecycle from the visible list,
 * and drive the Source Control menu lazy-list lifecycle from the menu open edge
 * and the repository identity.
 * @param state - current panel state.
 * @param event - event to apply.
 * @returns next state and the effects it requests.
 */
export function transitionPanel(state: PanelState, event: PanelEvent): TransitionResult {
  let result = transitionCore(state, event)
  if (result.state !== state) {
    const pending = result.state.remote.pending
    if (pending !== null && result.state.surfaces.remoteIntent !== pending.token) {
      result = {
        ...result,
        state: {
          ...result.state,
          remote: { ...result.state.remote, pending: null },
        },
      }
    }
    const reconciled = reconcileSelectedRepositorySync(result.state)
    if (reconciled !== result.state) result = { ...result, state: reconciled }
    result = reconcileRepositorySyncTriggers(state, result)
  }
  result = reconcileCommitDetails(state, event, result)
  result = reconcileOutputPolling(result)

  const wasOpen = isScmMenuOpen(state.surfaces.menu)
  const isOpen = isScmMenuOpen(result.state.surfaces.menu)
  if (wasOpen && !isOpen) {
    const cancelled = cancelScmListsRound(result.state)
    if (cancelled !== null) {
      result = {
        state: cancelled.state,
        effects: [...result.effects, cancelled.effect],
      }
    }
  } else if (isOpen && (!wasOpen || scmListsIdentityChanged(state, result.state))) {
    result = {
      state: result.state,
      effects: [...result.effects, readScmListsEffect(result.state, wasOpen ? 'reload' : 'load')],
    }
  }
  return result
}
