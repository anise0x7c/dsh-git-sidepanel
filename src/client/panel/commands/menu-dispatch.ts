/**
 * Pure dispatcher for the panel's shared command bus. It checks the addressed
 * Session and panel, drops stale targets, and routes each command into the
 * action callbacks the panel render supplied.
 */

import { isStaged, isUnstaged } from '../../git/format.ts'
import type { PanelCommand } from '../../menu/bus.ts'
import type { Notify } from '../../toast/notify.ts'
import type { ChangeEntry, ConflictResolution, RepositoryStatus } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { ConfirmState } from '../confirm.ts'

/** Full Git object id: 40 hex characters under SHA-1, 64 under SHA-256. */
const FULL_OID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

/** Command options the panel refreshes at the end of every render. */
export interface MenuCommandOptions {
  /** Session the panel is bound to. */
  readonly sessionId: string
  /** Per-panel id used to keep commands addressed to this panel. */
  readonly panelId: string
  /** Repository summary, or null outside a repository. */
  readonly repo: RepositoryStatus | null
  /** Whether a write currently owns the panel's busy lock. */
  readonly isBusy: () => boolean
  /** Locale binder. */
  readonly t: LocaleBinder
  /** All changed files. */
  readonly files: readonly ChangeEntry[]
  /** Staged files. */
  readonly stagedFiles: readonly ChangeEntry[]
  /** Unstaged files. */
  readonly changedFiles: readonly ChangeEntry[]
  /** Conflicted files. */
  readonly mergeFiles: readonly ChangeEntry[]
  /** Refresh status and history. */
  readonly refreshAll: () => void
  /** Stage entries. */
  readonly stage: (entries: readonly ChangeEntry[], repoKey?: string) => Promise<unknown>
  /** Unstage entries. */
  readonly unstage: (entries: readonly ChangeEntry[], repoKey?: string) => Promise<unknown>
  /** Resolve one unresolved conflict path. */
  readonly resolveConflict: (
    path: string,
    resolution: ConflictResolution,
    repoKey?: string,
  ) => Promise<unknown>
  /** Add a repository-relative path to .gitignore. */
  readonly ignore: (path: string, untracked?: boolean, repoKey?: string) => Promise<unknown>
  /** Check out one local branch head. */
  readonly checkout: (branch: string) => void
  /** Check out a commit without attaching a branch. */
  readonly checkoutDetached: (oid: string) => void
  /** Ask for a new branch name at a commit. */
  readonly createBranch: (oid: string) => void
  /** Ask for a new tag name at a commit. */
  readonly createTag: (oid: string) => void
  /** Open the branch-deletion confirmation. */
  readonly deleteBranch: (branch: string) => void
  /** Open a listed commit's details view; false when the graph no longer lists it. */
  readonly viewCommit: (oid: string) => boolean
  /** Open the confirmation dialog. */
  readonly setConfirm: (confirm: ConfirmState | null) => void
  /** Report a stale or busy command through the host's shared feedback. */
  readonly notify: Notify
  /** Open one file's diff. */
  readonly openDiff: (entry: ChangeEntry, mode: 'staged' | 'changes', repoKey?: string) => void
  /** Resolve another selected repository's change pools by canonical root. */
  readonly repositoryEntries?: (repoKey: string) => {
    readonly repo: RepositoryStatus | null
    readonly files: readonly ChangeEntry[]
    readonly stagedFiles: readonly ChangeEntry[]
    readonly changedFiles: readonly ChangeEntry[]
    readonly mergeFiles: readonly ChangeEntry[]
  } | null
}

/**
 * Execute one menu command. Commands run outside this React tree, so they are
 * checked against the panel that captured the target (Session, then panel id)
 * and dropped when the addressed change has vanished.
 * @param options - command options captured for this render.
 * @param command - command emitted by the overlay.
 */
export function dispatchMenuCommand(options: MenuCommandOptions, command: PanelCommand): void {
  const { sessionId, panelId, t, isBusy } = options
  const {
    refreshAll,
    stage,
    unstage,
    resolveConflict,
    ignore,
    checkout,
    checkoutDetached,
    createBranch,
    createTag,
    deleteBranch,
    viewCommit,
    setConfirm,
    notify,
    openDiff,
  } = options
  if (command === null || typeof command !== 'object') return
  if (typeof command.sessionId === 'string' && command.sessionId !== sessionId) return
  if (typeof command.panelId === 'string' && command.panelId !== panelId) return
  const repoKey =
    typeof command.repoKey === 'string' && command.repoKey !== '' ? command.repoKey : undefined
  const resolved =
    repoKey === undefined
      ? undefined
      : options.repositoryEntries === undefined
        ? undefined
        : options.repositoryEntries(repoKey)
  if (repoKey !== undefined && resolved === undefined) return
  const repo = resolved === undefined ? options.repo : (resolved?.repo ?? null)
  const files = resolved === undefined ? options.files : (resolved?.files ?? [])
  const stagedFiles = resolved === undefined ? options.stagedFiles : (resolved?.stagedFiles ?? [])
  const changedFiles =
    resolved === undefined ? options.changedFiles : (resolved?.changedFiles ?? [])
  const mergeFiles = resolved === undefined ? options.mergeFiles : (resolved?.mergeFiles ?? [])
  if (repo === null || resolved === null) return
  const paths = Array.isArray(command.paths)
    ? command.paths.filter((path): path is string => typeof path === 'string')
    : []
  const matches = (entry: ChangeEntry): boolean => paths.includes(entry.path)
  const reportStale = (): void => notify(t('menu.stale'), false)
  if (command.type === 'refresh') {
    refreshAll()
    return
  }
  // Viewing a commit's details reads only, so a running operation does not
  // block it; a commit the graph no longer lists is a stale target.
  if (command.type === 'viewCommit') {
    if (typeof command.oid !== 'string' || command.oid === '' || !viewCommit(command.oid)) {
      reportStale()
    }
    return
  }
  if (isBusy()) {
    notify(t('menu.busy'), false)
    return
  }
  if (command.type === 'open') {
    const pools: Readonly<Record<string, readonly ChangeEntry[]>> = {
      staged: stagedFiles,
      merge: mergeFiles,
      changes: changedFiles,
    }
    const preferred =
      (command.section === undefined ? undefined : pools[command.section]) ?? changedFiles
    let section: 'staged' | 'changes' = command.section === 'staged' ? 'staged' : 'changes'
    let entry: ChangeEntry | undefined = preferred.find(
      (candidate) => candidate.path === command.path,
    )
    if (entry === undefined) {
      for (const [candidateSection, pool] of Object.entries(pools)) {
        entry = pool.find((candidate) => candidate.path === command.path)
        if (entry !== undefined) {
          section = candidateSection === 'staged' ? 'staged' : 'changes'
          break
        }
      }
    }
    if (entry === undefined) {
      reportStale()
      return
    }
    openDiff(entry, section, repoKey)
    return
  }
  if (command.type === 'ignore') {
    const entry = files.find((candidate) => candidate.path === command.path)
    if (entry === undefined) {
      reportStale()
      return
    }
    void ignore(entry.path, entry.untracked === true, repoKey)
    return
  }
  if (command.type === 'resolveConflict') {
    const resolution = command.resolution
    if (resolution !== 'ours' && resolution !== 'theirs' && resolution !== 'worktree') {
      reportStale()
      return
    }
    const entry = mergeFiles.find((candidate) => candidate.path === command.path)
    if (entry === undefined) {
      reportStale()
      return
    }
    void resolveConflict(entry.path, resolution, repoKey)
    return
  }
  if (command.type === 'checkout' && typeof command.branch === 'string' && command.branch !== '') {
    checkout(command.branch)
    return
  }
  if (
    command.type === 'checkoutDetached' &&
    typeof command.oid === 'string' &&
    FULL_OID.test(command.oid)
  ) {
    checkoutDetached(command.oid)
    return
  }
  if (
    (command.type === 'createBranch' || command.type === 'createTag') &&
    typeof command.oid === 'string' &&
    FULL_OID.test(command.oid)
  ) {
    if (command.type === 'createBranch') createBranch(command.oid)
    else createTag(command.oid)
    return
  }
  if (
    command.type === 'deleteBranch' &&
    typeof command.branch === 'string' &&
    command.branch !== ''
  ) {
    deleteBranch(command.branch)
    return
  }
  if (command.type === 'stage' || command.type === 'stageSection') {
    if (command.type === 'stageSection' && command.section === 'merge') {
      reportStale()
      return
    }
    const entries: readonly ChangeEntry[] =
      command.type === 'stageSection'
        ? changedFiles
        : files.filter((entry) => matches(entry) && isUnstaged(entry))
    if (entries.length === 0) {
      reportStale()
      return
    }
    void stage(entries, repoKey)
    return
  }
  if (command.type === 'unstage' || command.type === 'unstageSection') {
    const entries: readonly ChangeEntry[] =
      command.type === 'unstageSection'
        ? stagedFiles
        : files.filter((entry) => matches(entry) && isStaged(entry))
    if (entries.length === 0) {
      reportStale()
      return
    }
    void unstage(entries, repoKey)
    return
  }
  if (command.type === 'discard') {
    const entries = changedFiles.filter(matches)
    if (entries.length === 0) {
      reportStale()
      return
    }
    const single = command.single === true && entries.length === 1 ? entries[0] : undefined
    const confirm: ConfirmState =
      single === undefined ? { kind: 'discardAll', entries } : { kind: 'discard', entry: single }
    setConfirm(repoKey === undefined ? confirm : { ...confirm, repoKey })
    return
  }
  if (command.type === 'discardSection') {
    if (changedFiles.length === 0) {
      reportStale()
      return
    }
    const confirm: ConfirmState = { kind: 'discardAll', entries: changedFiles }
    setConfirm(repoKey === undefined ? confirm : { ...confirm, repoKey })
  }
}
