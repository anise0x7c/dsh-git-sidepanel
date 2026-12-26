/**
 * Pure availability rules for the Source Control toolbar menu.
 *
 * The view stays presentational: it derives every disabled row from the
 * repository summary, the panel's busy lock, the commit-message draft and the
 * staged/changed counts, so the rules can be unit-tested without React, a DOM
 * or a Git process. Handlers guard the same conditions again before any write.
 */

import type { RepositoryStatus } from '../types/domain.ts'
import type { CommitMode } from './commit-mode.ts'
import { commitAmends } from './commit-mode.ts'

/** Staged and unstaged counts the menu needs to enable change commands. */
export interface ScmCounts {
  /** Files in the staged group. */
  readonly staged: number
  /** Files in the Changes group. */
  readonly changed: number
}

/** Availability flags shared by the Source Control menu rows. */
export interface ScmAvailability {
  /** An operation currently owns the panel, so every write is unavailable. */
  readonly blocked: boolean
  /** A repository summary is loaded. */
  readonly repo: boolean
  /** The checkout names a local branch that can take new commits. */
  readonly branch: boolean
  /** The current branch tracks an upstream. */
  readonly upstream: boolean
  /** HEAD resolves to a commit, so history mutations are meaningful. */
  readonly head: boolean
  /** The commit-message draft is not blank. */
  readonly message: boolean
  /** At least one file is staged. */
  readonly staged: boolean
  /** At least one file has unstaged changes. */
  readonly changed: boolean
  /** A rebase is in progress, so Abort Rebase applies. */
  readonly rebasing: boolean
  /** A merge is in progress, so Abort Merge applies. */
  readonly merging: boolean
}

/**
 * Derive the availability flags the menu rows read.
 * @param input - repository summary, busy lock, draft message and counts.
 * @returns flags shared by the menu's rows.
 */
export function scmAvailability(input: {
  readonly repo: RepositoryStatus | null
  readonly busy: string | null
  readonly message: string
  readonly counts: ScmCounts
}): ScmAvailability {
  const { repo, busy, message, counts } = input
  const head = repo !== null && repo.unborn !== true && repo.headOid !== null
  const branch = repo !== null && repo.detached !== true && repo.unborn !== true
  return {
    blocked: busy !== null,
    repo: repo !== null,
    branch,
    upstream: branch && repo.upstream !== null && repo.upstream !== undefined,
    head,
    message: message.trim() !== '',
    staged: counts.staged > 0,
    changed: counts.changed > 0,
    rebasing: repo?.state === 'rebase',
    merging: repo?.state === 'merge',
  }
}

/**
 * Whether one commit variant can run now.
 *
 * Every mode needs a non-blank message and an idle panel. Staged variants need
 * a staged file, amend variants need a previous commit, push/sync variants need
 * an upstream, and every variant needs at least one changed file so the smart
 * stage-all confirmation can never open on an empty workspace.
 * @param mode - commit variant the row offers.
 * @param availability - flags from {@link scmAvailability}.
 * @returns true when the row may run.
 */
export function commitModeEnabled(mode: CommitMode, availability: ScmAvailability): boolean {
  if (availability.blocked || !availability.message) return false
  // Amending can rewrite the tip commit's message with no file change; every
  // other variant needs something staged or pending.
  if (commitAmends(mode)) {
    return availability.head && (mode !== 'amend-staged' || availability.staged)
  }
  // A merge can finish with no diff against HEAD when every conflict took OUR
  // side; the merge commit still has to be possible.
  if (!availability.staged && !availability.changed && !availability.merging) return false
  if (mode === 'commit-push' || mode === 'commit-sync') return availability.upstream
  // A staged variant needs both its own staged file set and, for amend, a
  // previous commit; checking only one of the two would leave a row enabled
  // that the Host must reject.
  const stagedMode =
    mode === 'commit-staged' || mode === 'amend-staged' || mode === 'signoff-staged'
  if (stagedMode && !availability.staged && !availability.merging) return false
  return true
}

/**
 * Whether Undo Last Commit can run now.
 * @param availability - flags from {@link scmAvailability}.
 * @returns true when HEAD has a commit to undo.
 */
export function undoCommitEnabled(availability: ScmAvailability): boolean {
  return !availability.blocked && availability.head
}

/**
 * Whether Abort Rebase can run now: only while a rebase is in progress.
 * @param availability - flags from {@link scmAvailability}.
 * @returns true when the repository reports an in-progress rebase.
 */
export function abortRebaseEnabled(availability: ScmAvailability): boolean {
  return !availability.blocked && availability.repo && availability.rebasing
}

/**
 * Whether Abort Merge can run now: only while a merge is in progress.
 * @param availability - flags from {@link scmAvailability}.
 * @returns true when the repository reports an in-progress merge.
 */
export function abortMergeEnabled(availability: ScmAvailability): boolean {
  return !availability.blocked && availability.repo && availability.merging
}
