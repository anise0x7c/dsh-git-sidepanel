/**
 * Copy for the discard confirmation dialog.
 */

import { baseName } from '../git/format.ts'
import type { ChangeEntry } from '../types/domain.ts'
import type { LocaleBinder } from '../types/dsh.ts'
import type { StageAllCommitMode } from './commit-mode.ts'

/** One confirmation dialog, optionally bound to a selected repository. */
type ConfirmDialog =
  | { readonly kind: 'commitAll'; readonly mode: StageAllCommitMode }
  | { readonly kind: 'discard'; readonly entry: ChangeEntry }
  | { readonly kind: 'discardAll'; readonly entries: readonly ChangeEntry[] }
  | { readonly kind: 'undoCommit' }
  | { readonly kind: 'abortMerge' }
  | { readonly kind: 'dropStash'; readonly ref: string }
  | { readonly kind: 'dropAllStashes'; readonly count: number }
  | { readonly kind: 'deleteTag'; readonly tag: string }
  | { readonly kind: 'deleteRemoteBranch'; readonly remote: string; readonly branch: string }

/** The confirmation dialog the panel currently shows. */
export type ConfirmState = ConfirmDialog & {
  /** Canonical root of the repository the confirmation addresses, when scoped. */
  readonly repoKey?: string
}

/**
 * Resolve the dialog title.
 * @param t - locale binder.
 * @param confirm - open confirmation.
 * @returns localized title.
 */
export function confirmTitle(t: LocaleBinder, confirm: ConfirmState): string {
  if (confirm.kind === 'commitAll') return t('commit.emptyConfirm')
  if (confirm.kind === 'discardAll')
    return t('confirm.discardAllTitle', { n: confirm.entries.length })
  if (confirm.kind === 'undoCommit') return t('commit.undoTitle')
  if (confirm.kind === 'abortMerge') return t('confirm.abortMergeTitle')
  if (confirm.kind === 'dropStash') return t('stash.dropTitle', { ref: confirm.ref })
  if (confirm.kind === 'dropAllStashes') return t('stash.dropAllTitle', { n: confirm.count })
  if (confirm.kind === 'deleteTag') return t('scm.deleteTagTitle', { name: confirm.tag })
  if (confirm.kind === 'deleteRemoteBranch') return t('scm.deleteRemoteBranchTitle')
  return t('confirm.discardTitle', { name: baseName(confirm.entry.path) })
}

/**
 * Resolve the dialog description.
 * @param t - locale binder.
 * @param confirm - open confirmation.
 * @returns localized description; empty when the title needs no detail.
 */
export function confirmDescription(t: LocaleBinder, confirm: ConfirmState): string {
  if (confirm.kind === 'commitAll') return ''
  if (confirm.kind === 'discardAll') return t('confirm.discardAllDesc')
  if (confirm.kind === 'undoCommit') return t('commit.undoDesc')
  if (confirm.kind === 'abortMerge') return t('confirm.abortMergeDesc')
  if (confirm.kind === 'dropStash') return t('stash.dropDesc')
  if (confirm.kind === 'dropAllStashes') return t('stash.dropAllDesc')
  if (confirm.kind === 'deleteTag') return t('scm.deleteTagDesc')
  if (confirm.kind === 'deleteRemoteBranch')
    return t('scm.deleteRemoteBranchDesc', {
      remote: confirm.remote,
      branch: confirm.branch,
    })
  if (confirm.entry.untracked === true) {
    return confirm.entry.untrackedDirectory === true
      ? t('confirm.deleteUntrackedDirDesc')
      : t('confirm.deleteUntrackedDesc')
  }
  return t('confirm.discardDesc')
}

/**
 * Resolve the confirm button label.
 * @param t - locale binder.
 * @param confirm - open confirmation.
 * @returns localized action label.
 */
export function confirmActionLabel(t: LocaleBinder, confirm: ConfirmState): string {
  if (confirm.kind === 'commitAll') return t('commit.stageAll')
  if (confirm.kind === 'undoCommit') return t('commit.undoAction')
  if (confirm.kind === 'abortMerge') return t('confirm.abortMerge')
  if (confirm.kind === 'dropStash') return t('stash.dropAction')
  if (confirm.kind === 'dropAllStashes') return t('stash.dropAllAction')
  if (confirm.kind === 'deleteTag') return t('scm.deleteTagAction')
  if (confirm.kind === 'deleteRemoteBranch') return t('scm.deleteRemoteBranchAction')
  return confirm.kind === 'discardAll' ? t('confirm.discardAll') : t('confirm.discard')
}
