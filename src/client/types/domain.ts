/**
 * Domain types for the browser half.
 *
 * The wire contract with the guarded Host route lives in `src/shared/git.ts`
 * and is re-exported here so client modules and tests import one local module.
 * The row types below are presentation-only: they add the display letter (and
 * the commit-file marker) the flat lists render.
 */

import type {
  ChangedFile,
  ChangeEntry,
  GitGraphRpcValues,
  RepositoryOperation,
  RepositoryPayloads,
  SessionOperation,
  SessionPayloads,
} from '../../shared/git.ts'

export type {
  AiCommitLanguage,
  AiCommitLimits,
  AiCommitModelInfo,
  AiCommitModelsResult,
  AiCommitPromptPreview,
  AiCommitProviderInfo,
  AiCommitRoute,
  AiCommitScope,
  AiCommitSettings,
  BranchesResult,
  BranchInfo,
  ChangedFile,
  ChangeEntry,
  ChangeKind,
  CheckoutRefResult,
  CheckoutResult,
  CloneResult,
  CommitDetails,
  CommitDetailsCommit,
  CommitDiff,
  CommitResult,
  CommitSummary,
  ConflictBlockChoice,
  ConflictBlockInfo,
  ConflictLineInfo,
  ConflictLineRole,
  ConflictMarkerKind,
  ConflictResolution,
  DiffHunk,
  DiffLine,
  DiffResult,
  DiscardEntry,
  DiscardSide,
  FileActionEntry,
  GitGraphOperation,
  GitGraphPayloads,
  GitGraphRequest,
  GitGraphRpcValue,
  GitGraphRpcValues,
  GraphReference,
  GraphReferences,
  HistoryResult,
  InitObjectFormat,
  InitResult,
  OkResult,
  OutputChannel,
  OutputEntry,
  OutputLevel,
  OutputResult,
  ParsedDiff,
  RemoteBranchInfo,
  RemoteInfo,
  RemotesResult,
  RepositoriesResult,
  RepositoryEntry,
  RepositoryInfo,
  RepositoryOperation,
  RepositoryOperationState,
  RepositoryPayloads,
  RepositoryStatus,
  RepositorySyncAction,
  RepositorySyncActionEntry,
  RepositorySyncStatesResult,
  RpcErrorBody,
  RpcResponseBody,
  RpcSuccessBody,
  SessionOperation,
  SessionPayloads,
  StashEntry,
  StashesResult,
  StatusResult,
  TagsResult,
  WatchState,
  WorkingTreeDiff,
} from '../../shared/git.ts'

/** One changed-file row with the letter its group renders. */
export interface ChangeRow extends ChangeEntry {
  /** Display letter of the group the row belongs to. */
  readonly letter: string
}

/** File view the change groups render: one flat path list or a folder tree. */
export type ChangeView = 'list' | 'tree'

/** Display order the change groups and the workspace menu select. */
export type ChangeSort = 'name' | 'path' | 'status'

/** One file a commit changed, marked for the commit-details flat list. */
export interface CommitFileRow extends ChangedFile {
  /** Distinguishes past-commit rows from working-tree rows. */
  readonly kind: 'commit'
}

/** Failure envelope surfaced by the panel: host code plus display message. */
export interface Failure {
  /** Stable Host error code, when the failure carries one. */
  readonly code?: string
  /** Host-supplied detail, when the failure carries one. */
  readonly message?: string
}

/** Error carrying the Host failure envelope; thrown by the panel caller. */
export interface CallerFailure extends Error {
  /** Stable failure code. */
  readonly code: string
  /** Failure detail. */
  readonly detail: string
  /** HTTP status when the Host answered. */
  readonly status: number | undefined
}

/**
 * Required argument tuple of one RPC payload.
 *
 * Payloads with no required field accept an optional argument (`{}` for none,
 * `{ offset }` for a later history page); a payload with a required field
 * requires it, so `call('commit')` is a type error.
 */
export type RpcArgs<Payload> =
  Partial<Payload> extends Payload ? [payload?: Payload] : [payload: Payload]

/** Per-request abort and timeout controls the caller accepts. */
export interface CallOptions {
  /** Abort the browser request when this signal aborts. */
  readonly signal?: AbortSignal
  /** Hard request timeout in milliseconds; a non-positive value disables it. */
  readonly timeout?: number
}

/**
 * Call one Session-addressed Host operation: discovery, clone, creation, output
 * and the Session-less AI commit helpers.
 */
export type SessionCall = <Operation extends SessionOperation>(
  operation: Operation,
  ...args: [...RpcArgs<SessionPayloads[Operation]>, options?: CallOptions]
) => Promise<GitGraphRpcValues[Operation]>

/**
 * Call one repository-scoped Host operation through a caller bound to one
 * Host-assigned `repoId`, which adds the identity to every request.
 */
export type RepositoryCall = <Operation extends RepositoryOperation>(
  operation: Operation,
  ...args: [...RpcArgs<RepositoryPayloads[Operation]>, options?: CallOptions]
) => Promise<GitGraphRpcValues[Operation]>
