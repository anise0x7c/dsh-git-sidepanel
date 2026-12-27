/**
 * Wire contract between the Host RPC half and the browser half.
 *
 * These declarations are the single source of truth for the JSON values that
 * cross `/api/dsh-git-sidepanel/rpc`. They are type-only: importing this module
 * emits no JavaScript, so the Host bundle and the browser bundle both stay
 * unchanged.
 */

/** Porcelain family of one changed-file row. */
export type ChangeKind = 'ordinary' | 'renamed' | 'unmerged' | 'untracked'

/**
 * One changed-file row as the `status` operation reports it.
 *
 * `conflict` and `untracked` are always present so the browser can branch on
 * them without a second lookup.
 */
export interface ChangeEntry {
  /** Porcelain family. */
  kind: ChangeKind
  /** Index status character, or `.` when unchanged. */
  x: string
  /** Worktree status character, or `.` when unchanged. */
  y: string
  /** Repository-relative path. */
  path: string
  /** Rename/copy source path, omitted when the row is not a rename/copy. */
  origPath?: string
  /** Whether the row is an unmerged conflict. */
  conflict: boolean
  /** Whether the row is untracked. */
  untracked: boolean
  /**
   * Whether an untracked row stands for a whole directory collapsed by a
   * bounded status read rather than for one file. Its `path` has no trailing
   * slash; staging, ignoring and discarding act on the directory safely.
   */
  untrackedDirectory?: boolean
}

/** One file action target, carrying its rename source when the row is a rename. */
export interface FileActionEntry {
  /** Repository-relative path of the file action. */
  path: string
  /** Repository-relative rename or copy source path. */
  origPath?: string
}

/** Which side of the index a discard acts on. */
export type DiscardSide = 'worktree' | 'index'

/** How one unresolved conflict path is resolved explicitly. */
export type ConflictResolution = 'ours' | 'theirs' | 'worktree'

/** Which side (or sides) one conflict block keeps. */
export type ConflictBlockChoice = 'ours' | 'theirs' | 'both'

/** How one line in a conflict file belongs to its conflict block. */
export type ConflictLineRole = 'marker' | 'ours' | 'base' | 'theirs'

/** Which marker line of a conflict block a marker line is. */
export type ConflictMarkerKind = 'open' | 'base' | 'separator' | 'close'

/** Conflict block a line belongs to and the side that owns it. */
export interface ConflictLineInfo {
  /** Zero-based index of the conflict block in the working file. */
  block: number
  /** Role of the line within that block. */
  role: ConflictLineRole
  /** Which marker this line is; present when `role` is `'marker'`. */
  marker?: ConflictMarkerKind
}

/** One unresolved conflict block in a working file, identified for actions. */
export interface ConflictBlockInfo {
  /** Zero-based index of the block in the working file. */
  index: number
  /** One-based line number of the opening marker. */
  startLine: number
  /** Opening marker line without its line ending. */
  marker: string
}

/** One conflict block selection in a resolution request. */
export interface ConflictBlockTarget {
  /** Zero-based index of the block in the working file. */
  index: number
  /** One-based line number of the opening marker the user saw. */
  startLine: number
  /** Opening marker line without its line ending. */
  marker: string
  /** Side or sides to keep. */
  choice: ConflictBlockChoice
}

/** One discard target: a file action plus whether Git should treat it as untracked. */
export interface DiscardEntry extends FileActionEntry {
  /** Whether the row is an untracked working-tree file. */
  untracked?: boolean
}

/**
 * Repository summary from porcelain-v2 `# branch.*` headers.
 *
 * `parseStatus` starts with `root: ''`; `readStatus` fills the absolute root
 * when it can resolve one.
 */
export interface RepositoryInfo {
  /** Absolute repository root. */
  root: string
  /** Current local branch, or null for a detached HEAD. */
  branch: string | null
  /** Whether HEAD is detached. */
  detached: boolean
  /** Whether the branch has no commits yet. */
  unborn: boolean
  /** Upstream ref, or null when the branch has none. */
  upstream: string | null
  /** Commits ahead of the upstream. */
  ahead: number
  /** Commits behind the upstream. */
  behind: number
  /** Full HEAD commit id, or null on an unborn branch. */
  headOid: string | null
  /**
   * Multi-step operation checkout is currently in, or `idle`.
   *
   * The status read detects an in-progress rebase, merge, cherry-pick or
   * revert from the repository's metadata, so the commit menu can offer
   * **Abort Rebase** only while one is actually running.
   */
  state?: RepositoryOperationState
}

/** In-progress multi-step operations the commit menu can report. */
export type RepositoryOperationState = 'idle' | 'merge' | 'rebase' | 'cherry-pick' | 'revert'

/** Repository summary joined with the Session working directory it was read in. */
export interface RepositoryStatus extends RepositoryInfo {
  /** Absolute Session working directory, which may be a repository subdirectory. */
  cwd: string
}

/**
 * Value of the `status` operation.
 *
 * The repository is already resolved from its `repoId`, so the answer always
 * names one; whether any repository exists is decided by repository discovery.
 */
export interface StatusResult {
  /** Repository summary. */
  repo: RepositoryStatus
  /** Changed files, path-unordered as Git reports them. */
  files: ChangeEntry[]
  /**
   * Whether the untracked rows were collapsed into directories because the
   * full untracked listing exceeded the Host's output bound. The rows are a
   * safe directory-level view, not a complete file list.
   */
  untrackedCollapsed?: boolean
}

/** What kind of work tree a discovered repository is. */
export type RepositoryKind = 'repository' | 'submodule' | 'worktree'

/** One repository the Host discovered for a Session. */
export interface RepositoryEntry {
  /** Opaque Host-assigned identity bound to the Session and canonical root. */
  repoId: string
  /** Display name, the repository root's final path segment. */
  name: string
  /** Absolute canonical repository root, for display and copy only. */
  root: string
  /** Root relative to the Session directory with `/` separators, for display. */
  relativePath: string
  /** Whether the repository contains the Session directory. */
  containsSession: boolean
  /** Whether this is an ordinary repository, a submodule or a linked worktree. */
  kind: RepositoryKind
}

/** Value of the `repositories` operation. */
export interface RepositoriesResult {
  /** Absolute Session working directory discovery started from. */
  sessionDirectory: string
  /** Discovered repositories sorted by their relative path. */
  repositories: RepositoryEntry[]
  /** Whether a discovery limit left the list incomplete. */
  truncated: boolean
}

/** Remote action the repository-row button can run for one repository. */
export type RepositorySyncAction = 'sync' | 'publish' | 'none'

/** One repository's adaptive sync action and upstream divergence. */
export interface RepositorySyncState {
  /** What the repository row's action would run, or `none` when unavailable. */
  action: RepositorySyncAction
  /** Commits ahead of the upstream, or 0 without an upstream sync action. */
  ahead: number
  /** Commits behind the upstream, or 0 without an upstream sync action. */
  behind: number
}

/** One repository's adaptive sync action entry. */
export interface RepositorySyncActionEntry extends RepositorySyncState {
  /** Host-assigned repository identity. */
  repoId: string
}

/** Value of the `repository-sync-states` operation. */
export interface RepositorySyncStatesResult {
  /** One entry for each resolvable requested repository. */
  actions: RepositorySyncActionEntry[]
}

/** One commit row of the commit graph. */
export interface CommitSummary {
  /** Full commit id. */
  oid: string
  /** Abbreviated commit id. */
  shortOid: string
  /** Author name. */
  author: string
  /** Author timestamp in Unix seconds. */
  authoredAt: number
  /**
   * Full decoration string, for example
   * `HEAD -> refs/heads/main, refs/remotes/origin/main, tag: refs/tags/v1`.
   */
  refs: string
  /** Parent ids, first parent first; empty for a root commit. */
  parents: string[]
  /** Subject line. */
  subject: string
}

/** Commit metadata returned by `commit-details`. */
export interface CommitDetailsCommit extends CommitSummary {
  /** Commit body without the trailing newlines Git appends. */
  body: string
}

/** One file a commit changed. */
export interface ChangedFile {
  /** Repository-relative path in the commit. */
  path: string
  /** Git name-status letter (`A`, `M`, `D`, `R`, `C`, `T`). */
  letter: string
  /** Original path of a rename/copy, omitted otherwise. */
  origPath?: string
}

/** Value of the `commit-details` operation. */
export interface CommitDetails {
  /** Commit metadata. */
  commit: CommitDetailsCommit
  /** Changed files in Git's order, capped at the Host limit. */
  files: ChangedFile[]
  /** Whether the file list was capped. */
  truncated: boolean
}

/** Severity of one output-log entry. */
export type OutputLevel = 'info' | 'warning' | 'error'

/**
 * Output channel an entry belongs to.
 *
 * `git` holds the Git work and repository discovery; `commit` holds the
 * commit-message generation diagnostics. The two are read and cleared
 * independently, so Git noise cannot push a generation's trace out of the way.
 * `plugin` holds the plugin's own plumbing failures — the trust fence, Host
 * admission, request bodies, Session resolution, dispatch and the watch
 * registry. An event with no Session is dropped instead of stored, so each
 * retained row is read or cleared only through its Session label; that label is
 * a namespace, not caller authentication.
 */
export type OutputChannel = 'git' | 'commit' | 'plugin'

/**
 * One entry of one of the Host's bounded per-Session output channels.
 *
 * `seq` is a plugin-instance sequence, so a reader can ask for entries after
 * the last one it saw without depending on timestamps.
 */
export interface OutputEntry {
  /** Monotonic plugin-instance sequence. */
  seq: number
  /** Time the entry was written, in Unix milliseconds. */
  at: number
  /** Severity of the entry. */
  level: OutputLevel
  /** Short source tag such as `git`, `model` or `suggest`. */
  scope: string
  /** Human-readable line. */
  message: string
}

/** Value of the `output` operation. */
export interface OutputResult {
  /** Entries newer than the requested cursor, oldest first. */
  entries: OutputEntry[]
  /** Cursor to pass on the next read. */
  cursor: number
  /** Whether entries the reader had not seen were already discarded. */
  truncated: boolean
}

/** One reference the commit graph gives a fixed color. */
export interface GraphReference {
  /** Full ref name such as `refs/heads/main`, or the commit id of a detached HEAD. */
  id: string
  /** Display name such as `main` or `origin/main`. */
  name: string
  /** Full id of the commit the reference points at. */
  revision: string
}

/**
 * The references Code OSS's Source Control Graph colors specially: the
 * checked-out branch (blue), its upstream (purple) and its base branch
 * (orange). Each is null when the repository has none.
 */
export interface GraphReferences {
  /** Checked-out branch, or the detached HEAD commit. */
  current: GraphReference | null
  /** Upstream of the checked-out branch. */
  remote: GraphReference | null
  /** Base branch of the checked-out branch, when it differs from the upstream. */
  base: GraphReference | null
}

/** Value of the `history` operation. */
export interface HistoryResult {
  /** Graph rows in topological display order, newest page first. */
  commits: CommitSummary[]
  /** Whether commits older than this page remain. */
  hasMore: boolean
  /** References with fixed graph colors. */
  references: GraphReferences
  /**
   * Whether older commits exist beyond the Host's total history bound and are
   * intentionally not returned. When true, `hasMore` is false.
   */
  truncated?: boolean
  /** Maximum commits the Host returns across all pages of this history. */
  limit?: number
}

/** One local branch. */
export interface BranchInfo {
  /** Branch name without `refs/heads/`. */
  name: string
  /** Whether the branch is checked out. */
  current: boolean
}

/** One remote-tracking branch. */
export interface RemoteBranchInfo {
  /** Display name, `<remote>/<branch>`. */
  name: string
  /** Configured remote name. */
  remote: string
  /** Branch name within that remote, without the remote prefix. */
  branch: string
}

/** Value of the `branches` operation. */
export interface BranchesResult {
  /** Local branches in Git's ref order. */
  branches: BranchInfo[]
  /** Remote-tracking branches, excluding symbolic remote HEAD pointers. */
  remoteBranches: RemoteBranchInfo[]
}

/** One configured remote. */
export interface RemoteInfo {
  /** Configured name such as `origin`. */
  name: string
  /** Display-redacted fetch URL: credentials, sensitive query values and absolute paths are hidden. */
  fetchUrl: string
  /** Display-redacted push URL, which may differ from the fetch URL. */
  pushUrl: string
}

/** One stash entry as the Host lists it. */
export interface StashEntry {
  /** Reflog selector such as `stash@{0}`. */
  ref: string
  /** Full commit id of the stash commit. */
  oid: string
  /** Author name recorded on the stash commit. */
  author: string
  /** Author timestamp in Unix seconds. */
  authoredAt: number
  /** Stash subject such as `WIP on main: 1a2b3c subject`. */
  message: string
}

/** Value of the `stashes` operation. */
export interface StashesResult {
  /** Stash entries newest first. */
  stashes: StashEntry[]
}

/** Value of the `tags` operation. */
export interface TagsResult {
  /** Tag names in Git's ref order. */
  tags: string[]
}

/** Value of the `clone` operation. */
export interface CloneResult {
  ok: true
  /** Repository-relative destination the clone wrote. */
  path: string
  /** Host-assigned identity of the newly cloned repository. */
  repoId: string
}

/** Object hash algorithm of a repository created by the panel. */
export type InitObjectFormat = 'sha1' | 'sha256'

/** Value of the `init` operation. */
export interface InitResult {
  ok: true
  /** Branch the new repository's HEAD points at. */
  branch: string
  /** Host-assigned identity of the newly created repository. */
  repoId: string
}

/** Value of the `checkout-ref` operation. */
export interface CheckoutRefResult {
  ok: true
  /** Branch that is now checked out, or null for a detached HEAD. */
  branch: string | null
  /** Whether the checkout left HEAD detached. */
  detached: boolean
}

/** Value of the `remotes` operation. */
export interface RemotesResult {
  /** Remotes in Git's configured order. */
  remotes: RemoteInfo[]
}

/**
 * Value of the `watch` operation.
 *
 * The counters are per repository and only ever increase. The panel remembers
 * the last two values and compares them on its next poll, so a change of either
 * counter is the entire change signal.
 */
export interface WatchState {
  /** Whether the Host is watching this panel's repository. */
  watching: boolean
  /** Counter incremented when the working tree or the index changed. */
  worktree: number
  /** Counter incremented when `HEAD` or a reference changed. */
  references: number
}

/** One line of a unified-diff hunk. */
export interface DiffLine {
  /** `' '` context, `'-'` deletion, `'+'` addition. */
  t: ' ' | '-' | '+'
  /** Line content without the marker. */
  text: string
  /** One-based line number for an untracked file's rendered additions. */
  newLine?: number
  /** Conflict block membership for a line present in the working file. */
  conflict?: ConflictLineInfo
}

/** One unified-diff hunk. */
export interface DiffHunk {
  /** Full `@@` header line. */
  header: string
  /** First old line number. */
  oldStart: number
  /** Old line count. */
  oldCount: number
  /** First new line number. */
  newStart: number
  /** New line count. */
  newCount: number
  /** Hunk body lines. */
  lines: DiffLine[]
}

/** Fields parsed from unified-diff text. */
export interface ParsedDiff {
  /** Whether Git reported a binary diff. */
  binary: boolean
  /** Number of added lines. */
  additions: number
  /** Number of deleted lines. */
  deletions: number
  /** Compared old path, without its `a/` prefix, when Git named one. */
  oldPath?: string
  /** Compared new path, without its `b/` prefix, when Git named one. */
  newPath?: string
  /** Rename source, when Git reported one. */
  renameFrom?: string
  /** Rename destination, when Git reported one. */
  renameTo?: string
  /** Parsed hunks. */
  hunks: DiffHunk[]
}

/** Value of a `diff` operation for a working-tree file. */
export interface WorkingTreeDiff extends ParsedDiff {
  /** Repository-relative path that was compared. */
  path: string
  /** Whether the index was compared instead of the working tree. */
  staged: boolean
  /** Whether the file was rendered as untracked additions. */
  untracked: boolean
  /** Whether the Host capped the diff size. */
  truncated: boolean
  /**
   * Unresolved conflict blocks the working-copy comparison contains, in file
   * order. Present only when the working copy still has conflict markers.
   */
  conflictBlocks?: ConflictBlockInfo[]
}

/** Value of a `diff` operation for a file in one commit. */
export interface CommitDiff extends ParsedDiff {
  /** Repository-relative path in the commit. */
  path: string
  /** Full commit id whose change was compared. */
  commit: string
  /** Whether the Host capped the diff size. */
  truncated: boolean
}

/** Value of the `diff` operation. */
export type DiffResult = WorkingTreeDiff | CommitDiff

/** Value of an operation that only reports success. */
export interface OkResult {
  ok: true
}

/** Value of the `commit` operation. */
export interface CommitResult {
  ok: true
  /** Short HEAD id, or null when it could not be read. */
  commit: string | null
}

/** Value of the `checkout` operation. */
export interface CheckoutResult {
  ok: true
  /** Branch that is now checked out. */
  branch: string
}

/**
 * Language rule one generation follows.
 *
 * `auto` keeps the repository's own habit: the main language of the recent
 * commit subjects, and English when the repository has no history.
 */
export type AiCommitLanguage = 'auto' | 'zh' | 'en'

/** Model route one generation calls. */
export type AiCommitRoute = 'session' | 'default' | 'custom'

/** Changes one generation describes. */
export type AiCommitScope = 'all' | 'staged'

/**
 * Settings of AI commit-message generation, as the plugin's configuration row
 * stores them and the settings page edits them.
 */
export interface AiCommitSettings {
  /** Language the generated message uses. */
  language: AiCommitLanguage
  /** Model route the generation calls. */
  route: AiCommitRoute
  /** Provider id of the custom route; empty for the other routes. */
  provider: string
  /** Model id of the custom route; empty for the other routes. */
  model: string
  /** Changes the generation describes. */
  scope: AiCommitScope
  /** Extra instructions appended to the system prompt; empty for none. */
  instructions: string
}

/** Longest values the settings accept, as the Host schema enforces them. */
export interface AiCommitLimits {
  /** Characters one provider id may take. */
  provider: number
  /** Characters one model id may take. */
  model: number
  /** Characters the extra instructions may take. */
  instructions: number
}

/**
 * The prompt one generation would send for a set of settings, without any
 * repository content: the system instructions and the user message with
 * placeholders where the repository's subjects, branch and change excerpts go.
 */
export interface AiCommitPromptPreview {
  /** System instructions. */
  system: string
  /** User message skeleton; no repository text is included. */
  template: string
  /** Value limits the settings page enforces before saving. */
  limits: AiCommitLimits
}

/** One model a registered provider advertises. */
export interface AiCommitModelInfo {
  /** Model id passed to the route. */
  id: string
  /** Display name. */
  name: string
}

/** One registered provider route and the models it advertises. */
export interface AiCommitProviderInfo {
  /** Provider route id. */
  id: string
  /** Display name. */
  name: string
  /** Advertised models, in the provider's own order. */
  models: AiCommitModelInfo[]
}

/** Value of the `ai-commit-models` operation. */
export interface AiCommitModelsResult {
  /** Registered providers; empty when the Host cannot list them. */
  providers: AiCommitProviderInfo[]
}

/** Result type of every RPC operation, keyed by operation name. */
export interface GitGraphRpcValues {
  repositories: RepositoriesResult
  'repository-sync-states': RepositorySyncStatesResult
  status: StatusResult
  'generate-commit-message': { message: string }
  'ai-commit-prompt': AiCommitPromptPreview
  'ai-commit-models': AiCommitModelsResult
  history: HistoryResult
  references: GraphReferences
  watch: WatchState
  unwatch: OkResult
  output: OutputResult
  'clear-output': OkResult
  'commit-details': CommitDetails
  branches: BranchesResult
  stage: OkResult
  unstage: OkResult
  discard: OkResult
  'resolve-conflict': OkResult
  'resolve-conflict-block': OkResult
  ignore: OkResult
  commit: CommitResult
  checkout: CheckoutResult
  'checkout-detached': OkResult
  'create-branch': CheckoutResult
  'create-tag': OkResult
  'delete-branch': OkResult
  'add-remote': OkResult
  'remove-remote': OkResult
  'checkout-remote': CheckoutResult
  remotes: RemotesResult
  fetch: OkResult
  'fetch-prune': OkResult
  'fetch-all': OkResult
  'fetch-all-prune': OkResult
  pull: OkResult
  'pull-from': OkResult
  push: OkResult
  'push-to': OkResult
  publish: OkResult
  sync: OkResult
  clone: CloneResult
  init: InitResult
  tags: TagsResult
  stashes: StashesResult
  merge: OkResult
  rebase: OkResult
  'rebase-abort': OkResult
  'merge-abort': OkResult
  'undo-commit': OkResult
  'checkout-ref': CheckoutRefResult
  'create-branch-from': CheckoutResult
  'rename-branch': CheckoutResult
  'delete-remote-branch': OkResult
  'delete-tag': OkResult
  'delete-remote-tag': OkResult
  'push-tags': OkResult
  stash: OkResult
  'stash-apply': OkResult
  'stash-pop': OkResult
  'stash-drop': OkResult
  'stash-drop-all': OkResult
  diff: DiffResult
}

/** Every operation the Host dispatcher accepts. */
export type GitGraphOperation = keyof GitGraphRpcValues

/** Union of every operation value. */
export type GitGraphRpcValue = GitGraphRpcValues[GitGraphOperation]

/** Operations that address a Session or one of its non-repository concerns. */
export type SessionOperation =
  | 'repositories'
  | 'repository-sync-states'
  | 'ai-commit-prompt'
  | 'ai-commit-models'
  | 'clone'
  | 'init'
  | 'unwatch'
  | 'output'
  | 'clear-output'

/** Operations that address one repository through a Host-assigned identity. */
export type RepositoryOperation = Exclude<GitGraphOperation, SessionOperation>

/** Operation arguments of the operations addressed by a Session identity. */
export interface SessionPayloads {
  repositories: Record<never, never>
  /** `repoIds` are the Host-assigned identities to classify for row actions. */
  'repository-sync-states': { repoIds: string[] }
  /** `settings` previews unsaved values; omitted settings use the saved ones. */
  'ai-commit-prompt': { settings?: Partial<AiCommitSettings> }
  'ai-commit-models': Record<never, never>
  clone: { url: string; path: string }
  /**
   * Create a repository in the Session working directory. `objectFormat`
   * selects the object hash algorithm and defaults to `sha1`.
   */
  init: {
    branch: string
    objectFormat?: InitObjectFormat
  }
  /**
   * `repoId` is the subscription target the panel was watching; it lets the
   * Host reject a late release for a repository the panel already switched
   * away from without resolving the Session.
   */
  unwatch: { panel: string; repoId: string }
  /**
   * `since` skips entries at or before that cursor; the first read omits it.
   * `channel` selects the Git channel when omitted.
   */
  output: { since?: number; channel?: OutputChannel }
  'clear-output': { channel?: OutputChannel }
}

/**
 * Operation arguments of the repository-scoped operations, without the
 * identity. The browser's repository caller adds `repoId`; the Host always
 * resolves the repository from that identity.
 */
export interface RepositoryPayloads {
  status: Record<never, never>
  'generate-commit-message': Record<never, never>
  /** `offset` skips that many of the newest commits; the first page omits it. */
  history: { offset?: number }
  references: Record<never, never>
  /** `panel` identifies the subscribing panel for as long as it polls. */
  watch: { panel: string }
  'commit-details': { oid: string }
  branches: Record<never, never>
  /**
   * Stage each entry's path; a rename source is carried so an unstaged rename
   * stages both sides.
   */
  stage: { entries: FileActionEntry[] }
  /**
   * Restore each entry's index state from HEAD; a rename source is carried so
   * both sides of a staged rename return to their committed index state.
   */
  unstage: { entries: FileActionEntry[] }
  /**
   * Discard changes on one side only: `worktree` restores tracked working
   * copies from the index and deletes verified untracked files, while `index`
   * restores the index from HEAD and leaves the working copy untouched.
   */
  discard: { side: DiscardSide; entries: DiscardEntry[] }
  /**
   * Resolve one unmerged path: take its `ours` (stage 2) or `theirs` (stage 3)
   * content and stage it, or stage the working copy as it stands.
   */
  'resolve-conflict': { path: string; resolution: ConflictResolution }
  /**
   * Replace one conflict block in the working copy with the chosen side or
   * both sides; the index is left untouched and the path stays unresolved.
   */
  'resolve-conflict-block': {
    path: string
    index: number
    startLine: number
    marker: string
    choice: ConflictBlockChoice
  }
  ignore: { path: string }
  /**
   * `amend` replaces HEAD instead of adding a commit; `stageAll` stages first;
   * `signoff` appends the committer's `Signed-off-by` trailer.
   */
  commit: { message: string; stageAll?: boolean; amend?: boolean; signoff?: boolean }
  checkout: { branch: string }
  'checkout-detached': { oid: string }
  'create-branch': { oid: string; name: string }
  'create-tag': { oid: string; name: string; message?: string }
  'delete-branch': { branch: string }
  'add-remote': { name: string; url: string }
  'remove-remote': { name: string }
  'checkout-remote': { remote: string; branch: string }
  remotes: Record<never, never>
  fetch: Record<never, never>
  'fetch-prune': Record<never, never>
  'fetch-all': Record<never, never>
  'fetch-all-prune': Record<never, never>
  pull: { rebase?: boolean }
  'pull-from': { remote: string; branch: string }
  push: Record<never, never>
  'push-to': { remote: string }
  publish: { remote?: string }
  sync: Record<never, never>
  tags: Record<never, never>
  stashes: Record<never, never>
  merge: { ref: string }
  rebase: { ref: string }
  'rebase-abort': Record<never, never>
  'merge-abort': Record<never, never>
  'undo-commit': Record<never, never>
  'checkout-ref': { ref: string }
  'create-branch-from': { source: string; name: string }
  'rename-branch': { name: string }
  'delete-remote-branch': { remote: string; branch: string }
  'delete-tag': { tag: string }
  'delete-remote-tag': { remote: string; tag: string }
  'push-tags': Record<never, never>
  stash: { includeUntracked?: boolean; staged?: boolean }
  'stash-apply': { ref?: string }
  'stash-pop': { ref?: string }
  'stash-drop': { ref: string }
  'stash-drop-all': Record<never, never>
  diff: { path: string; staged?: boolean; untracked?: boolean; commit?: string; origPath?: string }
}

/**
 * Operation arguments on the wire, including the identity both halves add for
 * session and repository operations alike.
 */
export type GitGraphPayloads = {
  [Operation in SessionOperation]: SessionPayloads[Operation]
} & {
  [Operation in RepositoryOperation]: RepositoryPayloads[Operation] & { repoId: string }
}

/** One complete RPC request body. */
export type GitGraphRequest = {
  [Operation in GitGraphOperation]: {
    sessionId: string
    op: Operation
  } & GitGraphPayloads[Operation]
}[GitGraphOperation]

/** Failure envelope. */
export interface RpcErrorBody {
  ok: false
  error: { code: string; message: string }
}

/** Success envelope. */
export interface RpcSuccessBody {
  ok: true
  value: GitGraphRpcValue
}

/** Any RPC response body. */
export type RpcResponseBody = RpcSuccessBody | RpcErrorBody
