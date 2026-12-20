/**
 * Checkout commands of the toolbar picker's branch section and the Source Control menu.
 *
 * Checking out a local branch is one declaration both surfaces use; the branch
 * picker adds its own follow-up work and stays silent, refreshing its open
 * list in place. Checking out a remote-tracking branch keeps two declarations:
 * the picker names the remote and branch it listed, the menu hands the Host
 * the row it read.
 */

import type { RemoteBranchInfo } from '../../types/domain.ts'
import type { NoArgs, PanelCommand } from './context.ts'

/** One remote-tracking branch as the toolbar picker lists it. */
export interface TrackingBranch {
  /** Remote the branch lives on. */
  readonly remote: string
  /** Branch name on that remote. */
  readonly branch: string
}

/** Arguments each checkout command takes. */
export interface CheckoutCommandArgs {
  /** Check out one local branch. */
  readonly checkout: string
  /** Check out a local branch tracking one remote branch, from a listed row. */
  readonly checkoutRemote: RemoteBranchInfo
  /** Check out a local branch tracking one remote branch, from the picker. */
  readonly checkoutTracking: TrackingBranch
  /** Check out any ref, leaving a detached HEAD when it is not a local branch. */
  readonly checkoutRef: string
  /** Open the form that checks out a typed branch, tag or commit. */
  readonly checkoutCommit: NoArgs
}

/** Every checkout command, keyed by the name its handler carries. */
export const CHECKOUT_COMMANDS: {
  readonly [Key in keyof CheckoutCommandArgs]: PanelCommand<CheckoutCommandArgs[Key]>
} = {
  checkout: {
    kind: 'write',
    guard: 'repository',
    name: 'checkout',
    send: (call, branch) => call('checkout', { branch }),
    graph: true,
    notice: (t, branch) => t('scm.checkoutDone', { name: branch }),
  },
  checkoutRemote: {
    kind: 'write',
    guard: 'repository',
    name: 'checkout-remote',
    send: (call, branch) => call('checkout-remote', branch),
    graph: true,
    notice: (t, branch) => t('scm.checkoutDone', { name: branch.name }),
  },
  checkoutTracking: {
    kind: 'write',
    guard: 'repository',
    name: 'checkout-remote',
    send: (call, branch) =>
      call('checkout-remote', { remote: branch.remote, branch: branch.branch }),
    graph: true,
    notice: (t, branch) =>
      t('branch.checkedOutRemote', { name: `${branch.remote}/${branch.branch}` }),
  },
  checkoutRef: {
    kind: 'write',
    guard: 'repository',
    name: 'checkout-ref',
    send: (call, ref) => call('checkout-ref', { ref }),
    graph: true,
    notice: (t, ref) => t('scm.checkoutDetachedDone', { ref }),
  },
  checkoutCommit: {
    kind: 'form',
    guard: 'repository',
    form: () => ({ kind: 'checkoutRef', ref: '' }),
  },
}

/** Handlers one surface builds from {@link CHECKOUT_COMMANDS}. */
export type CheckoutCommandHandlers = {
  readonly [Key in keyof CheckoutCommandArgs]: (args: CheckoutCommandArgs[Key]) => void
}
