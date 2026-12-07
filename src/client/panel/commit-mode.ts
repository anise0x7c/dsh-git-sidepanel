/**
 * Commit variants offered by the commit box's action menu. Pure data, so the
 * panel hooks, the presentational menu and the tests share one vocabulary.
 */

/** Commit variants offered by the commit box and the SCM menu. */
export type CommitMode =
  | 'commit'
  | 'commit-staged'
  | 'commit-all'
  | 'amend'
  | 'amend-staged'
  | 'amend-all'
  | 'signoff'
  | 'signoff-staged'
  | 'signoff-all'
  | 'commit-push'
  | 'commit-sync'

/** Modes that may ask to stage every change before committing. */
export type StageAllCommitMode = 'commit' | 'commit-push' | 'commit-sync'

/**
 * Whether a mode stages every change before committing.
 * @param mode - commit variant.
 * @returns true for the `* All` variants.
 */
export function commitStagesAll(mode: CommitMode): boolean {
  return mode === 'commit-all' || mode === 'amend-all' || mode === 'signoff-all'
}

/**
 * Whether a mode replaces the previous commit.
 * @param mode - commit variant.
 * @returns true for the amend variants.
 */
export function commitAmends(mode: CommitMode): boolean {
  return mode === 'amend' || mode === 'amend-staged' || mode === 'amend-all'
}

/**
 * Whether a mode appends the sign-off trailer.
 * @param mode - commit variant.
 * @returns true for the signed-off variants.
 */
export function commitSignsOff(mode: CommitMode): boolean {
  return mode === 'signoff' || mode === 'signoff-staged' || mode === 'signoff-all'
}
