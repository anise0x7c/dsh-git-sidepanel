/**
 * Branch-choice rules shared by the toolbar picker and the panel model.
 */

import type { BranchInfo } from '../types/domain.ts'

/** One branch chosen in the toolbar picker. */
export type PickerBranchChoice =
  | { readonly kind: 'local'; readonly name: string }
  | { readonly kind: 'remote'; readonly remote: string; readonly branch: string }

/**
 * Return the branch that still needs a checkout, or null for a no-op.
 * @param choice - pending branch choice, or null for the current branch.
 * @param branches - local branches of the target repository.
 * @returns the choice to check out, or null when it is already checked out.
 */
export function checkoutChoice(
  choice: PickerBranchChoice | null,
  branches: readonly BranchInfo[] | null,
): PickerBranchChoice | null {
  if (choice === null) return null
  if (
    choice.kind === 'local' &&
    branches?.some((branch) => branch.name === choice.name && branch.current === true) === true
  ) {
    return null
  }
  return choice
}
