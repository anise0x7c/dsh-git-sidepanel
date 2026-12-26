/**
 * Panel state slices and initial values.
 *
 * Every slice is immutable data owned by the panel store; the transition
 * modules under this directory return new states and never mutate one.
 */

import { MAX_LOADED_HISTORY_COMMITS } from '../../constants.ts'
import type {
  BranchInfo,
  ChangedFile,
  CommitDetailsCommit,
  CommitFileRow,
  CommitSummary,
  ConflictResolution,
  DiscardEntry,
  Failure,
  FileActionEntry,
  GraphReferences,
  InitObjectFormat,
  OutputChannel,
  OutputEntry,
  RemoteBranchInfo,
  RemoteInfo,
  RepositoryEntry,
  StatusResult,
} from '../../types/domain.ts'
import type { CollapsedFolders } from '../change-view.ts'
import { NO_COLLAPSED_FOLDERS } from '../change-view.ts'
import type { CommitMode } from '../commit-mode.ts'
import type { ConfirmState } from '../confirm.ts'
import type { RemoteDialogState } from '../remote-dialog.ts'
import type { RepositoryRowSyncState } from '../repository-sync.ts'
import type { ScmDialogState } from '../scm-dialog.ts'
import type { ScmMenuData } from '../scm-lists.ts'
import { EMPTY_SCM_MENU_DATA } from '../scm-lists.ts'
import type { PanelSurfaces, SurfaceEvent } from '../surfaces.ts'
import { INITIAL_BRANCHES, INITIAL_REMOTE } from './initial.ts'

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
  | {
      readonly kind: 'resolve-conflict'
      readonly path: string
      readonly resolution: ConflictResolution
    }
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
  | { readonly kind: 'merge-abort' }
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

/** Status state of one selected repository that is not the active repository. */
export interface WorkspaceRepositoryStatus {
  /** Canonical repository root used as this entry's identity. */
  readonly repoKey: string
  /** Latest Host-assigned identity known for the root. */
  readonly repoId: string | null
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

/** Per-repository workspace state of the non-active selected repositories. */
export interface WorkspaceSlice {
  /** Status entries keyed by canonical repository root. */
  readonly entries: Readonly<Record<string, WorkspaceRepositoryStatus>>
  /** Repository whose commit action menu is open, or null for the active one. */
  readonly commitMenuKey: string | null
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
  /** Canonical roots of every repository included in the Workspace view. */
  readonly selectedKeys: readonly string[]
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
  readonly workspace: WorkspaceSlice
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

const INITIAL_SCM_LISTS: ScmListsSlice = {
  lists: EMPTY_SCM_MENU_DATA,
  requestId: 0,
}

const INITIAL_REPOSITORY_SYNC: RepositorySyncSlice = {
  actions: new Map(),
  visible: false,
  requestId: 0,
  requestedIds: [],
  loading: false,
}

const INITIAL_WORKSPACE: WorkspaceSlice = {
  entries: {},
  commitMenuKey: null,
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
  selectedKeys: [],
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
  workspace: INITIAL_WORKSPACE,
  details: INITIAL_DETAILS,
  output: INITIAL_OUTPUT,
  changeView: { collapsedFolders: NO_COLLAPSED_FOLDERS },
  discovery: INITIAL_DISCOVERY,
  status: INITIAL_STATUS,
  history: INITIAL_HISTORY,
  live: INITIAL_LIVE,
}
