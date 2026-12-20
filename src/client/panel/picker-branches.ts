/**
 * Branch-choice rules and checkout commands shared by the toolbar picker's
 * hook and floating panel.
 */

import type { BranchInfo } from '../types/domain.ts'
import { CHECKOUT_COMMANDS } from './commands/checkout.ts'
import type { CommandContext, CommandSurface } from './commands/context.ts'
import { runCommand } from './commands/run.ts'

/** One branch chosen in the toolbar picker. */
export type PickerBranchChoice =
  | { readonly kind: 'local'; readonly name: string }
  | { readonly kind: 'remote'; readonly remote: string; readonly branch: string }

/** Checkout guard allowed when the picker already verified the target repository. */
type CheckoutGuard = 'repository' | 'none'

/** Checkout entry points bound to one rendering of the picker surface. */
interface CheckoutRunners {
  /** Check out a local branch. */
  readonly local: (branch: string, guardMode?: CheckoutGuard) => void
  /** Check out a local branch tracking a remote branch. */
  readonly remote: (remote: string, branch: string, guardMode?: CheckoutGuard) => void
  /** Check out one pending branch choice. */
  readonly apply: (branch: PickerBranchChoice, guardMode: CheckoutGuard) => void
}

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

/**
 * Bind the checkout commands to the current panel context and close surface.
 * @param context - repository identity and guards of this render.
 * @param surface - picker prefix and busy lock.
 * @param after - branch cache reset after the write.
 * @returns checkout entry points for this render.
 */
export function createCheckoutRunners(
  context: CommandContext,
  surface: CommandSurface,
  after: () => void,
): CheckoutRunners {
  const local = (branch: string, guardMode: CheckoutGuard = 'repository'): void => {
    runCommand(CHECKOUT_COMMANDS.checkout, context, surface, branch, {
      guard: guardMode,
      silent: true,
      after,
    })
  }
  const remote = (
    remoteName: string,
    branch: string,
    guardMode: CheckoutGuard = 'repository',
  ): void => {
    runCommand(
      CHECKOUT_COMMANDS.checkoutTracking,
      context,
      surface,
      { remote: remoteName, branch },
      {
        guard: guardMode,
        after,
      },
    )
  }
  const apply = (branch: PickerBranchChoice, guardMode: CheckoutGuard): void => {
    if (branch.kind === 'local') local(branch.name, guardMode)
    else remote(branch.remote, branch.branch, guardMode)
  }
  return { local, remote, apply }
}
