/**
 * Turn one open confirmation into the matching write. The panel owns the
 * prompt surface and the busy lock; this helper names each confirmation once.
 */
import type { ChangeEntry, DiscardEntry, FileActionEntry, RepositoryCall } from '../types/domain.ts'
import type { LocaleBinder } from '../types/dsh.ts'
import type { CommitMode } from './commit-mode.ts'
import type { ConfirmState } from './confirm.ts'
import type { Perform } from './hooks/useChangeActions.ts'

/**
 * Map changed rows to file action targets, keeping each rename source.
 * @param entries - changed-file rows.
 * @returns stage/unstage wire entries.
 */
export function fileActionEntries(entries: readonly ChangeEntry[]): FileActionEntry[] {
  return entries.map((entry) => ({
    path: entry.path,
    ...(entry.origPath === undefined ? {} : { origPath: entry.origPath }),
  }))
}

/**
 * Map changed rows to discard targets, including untracked state and rename source.
 * @param entries - changed-file rows.
 * @returns discard wire entries.
 */
export function discardEntries(entries: readonly ChangeEntry[]): DiscardEntry[] {
  return entries.map((entry) => ({
    path: entry.path,
    ...(entry.origPath === undefined ? {} : { origPath: entry.origPath }),
    untracked: entry.untracked === true,
  }))
}

/** Inputs of one confirmed write. */
export interface ConfirmedActionOptions {
  /** The confirmation the user accepted. */
  readonly confirm: ConfirmState
  /** Repository-scoped RPC caller. */
  readonly call: RepositoryCall
  /** Busy-locked action wrapper. */
  readonly perform: Perform
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Run a complete commit variant through the panel's commit path. */
  readonly runCommit: (mode: CommitMode, stageAll: boolean) => void
}

/**
 * Start the write one accepted confirmation names.
 * @param options - confirmation, caller and shared action wrapper.
 */
export function runConfirmedAction(options: ConfirmedActionOptions): void {
  const { confirm: current, call, perform, t, runCommit } = options
  if (current.kind === 'commitAll') {
    runCommit(current.mode, true)
    return
  }
  if (current.kind === 'discard') {
    void perform(
      'discard',
      () =>
        call('discard', {
          side: 'worktree',
          entries: discardEntries([current.entry]),
        }),
      { refreshOnFailure: true },
    )
    return
  }
  if (current.kind === 'discardAll') {
    const entries = current.entries
    void perform(
      'discard',
      () =>
        call('discard', {
          side: 'worktree',
          entries: discardEntries(entries),
        }),
      { refreshOnFailure: true },
    )
    return
  }
  if (current.kind === 'undoCommit') {
    void perform('undo-commit', () => call('undo-commit'), {
      notice: t('commit.undoDone'),
      graph: true,
    })
    return
  }
  if (current.kind === 'dropStash') {
    void perform('stash-drop', () => call('stash-drop', { ref: current.ref }), {
      notice: t('stash.dropped', { ref: current.ref }),
    })
    return
  }
  if (current.kind === 'dropAllStashes') {
    void perform('stash-drop-all', () => call('stash-drop-all'), {
      notice: t('stash.droppedAll'),
    })
    return
  }
  if (current.kind === 'deleteTag') {
    void perform('delete-tag', () => call('delete-tag', { tag: current.tag }), {
      notice: t('scm.deletedTag', { name: current.tag }),
      graph: true,
    })
    return
  }
  if (current.kind === 'deleteRemoteBranch') {
    void perform(
      'delete-remote-branch',
      () => call('delete-remote-branch', { remote: current.remote, branch: current.branch }),
      {
        notice: t('scm.deletedRemoteBranch', {
          remote: current.remote,
          branch: current.branch,
        }),
        graph: true,
      },
    )
  }
}
