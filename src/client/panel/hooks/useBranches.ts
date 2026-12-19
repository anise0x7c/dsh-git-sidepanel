/**
 * Branch picker state: local and remote-tracking branch lists, their
 * loading/failure flags, and the checkouts its rows run.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { toFailure } from '../../data/caller.ts'
import type {
  BranchInfo,
  Failure,
  RemoteBranchInfo,
  RepositoryCall,
  RepositoryStatus,
  SessionCall,
} from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import { CHECKOUT_COMMANDS } from '../commands/checkout.ts'
import type { CommandContext, CommandSurface } from '../commands/context.ts'
import { runCommand } from '../commands/run.ts'
import type { PanelRefs } from '../menu.ts'
import { useMenuDismiss } from '../menu-popover.tsx'
import { useRequestGuard } from './guards.ts'
import type { Perform } from './useChangeActions.ts'

/** Inputs of {@link useBranches}. */
export interface UseBranchesOptions {
  /** Panel RPC caller. */
  readonly call: RepositoryCall
  /** Session-scoped RPC caller for command contexts. */
  readonly sessionCall: SessionCall
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Shared panel refs. */
  readonly refs: PanelRefs
  /** Repository summary, or null outside a repository. */
  readonly repo: RepositoryStatus | null
  /** Selected repository identity; the cached list resets on a switch. */
  readonly repoId: string | null
  /** Busy-locked action wrapper. */
  readonly perform: Perform
  /** Whether the panel shows this dropdown open. */
  readonly open: boolean
  /** Ask the panel to close the dropdown. */
  readonly closeMenu: () => void
}

/** Branch-picker state and handlers. */
export interface BranchesState {
  /** Local branch list, or null before it has loaded. */
  readonly branches: BranchInfo[] | null
  /** Remote-tracking branch list, or null before it has loaded. */
  readonly remoteBranches: RemoteBranchInfo[] | null
  /** Whether the list is loading. */
  readonly branchLoading: boolean
  /** Failed branch-list read. */
  readonly branchFailure: Failure | null
  /** Load the branch list. */
  readonly loadBranches: () => Promise<void>
  /** Check out one local branch. */
  readonly checkout: (branch: string) => void
  /** Check out a local branch for one remote-tracking branch. */
  readonly checkoutRemote: (remote: string, branch: string) => void
  /** Discard the cached branch list after a reference mutation. */
  readonly resetBranches: () => void
}

/**
 * Own the branch dropdown. The list loads lazily on first open, and a checkout
 * runs through the shared command runner so it gets the guard, the busy lock
 * and the refresh; the picker keeps its own follow-up work and stays silent on
 * a local checkout, because the dropdown itself already reports the choice.
 * @param options - hook inputs.
 * @returns branch state and handlers.
 */
export function useBranches(options: UseBranchesOptions): BranchesState {
  const { call, sessionCall, t, refs, repo, repoId, perform, open, closeMenu } = options
  const [branches, setBranches] = useState<BranchInfo[] | null>(null)
  const [remoteBranches, setRemoteBranches] = useState<RemoteBranchInfo[] | null>(null)
  const [branchLoading, setBranchLoading] = useState(false)
  const [branchFailure, setBranchFailure] = useState<Failure | null>(null)
  const guard = useRequestGuard(refs)
  const repoIdRef = useRef(repoId)
  repoIdRef.current = repoId

  const loadBranches = useCallback(async (): Promise<void> => {
    const originRepoId = repoIdRef.current
    const token = guard.begin()
    if (guard.mounted()) setBranchLoading(true)
    try {
      const value = await call('branches')
      if (!guard.isCurrent(token) || repoIdRef.current !== originRepoId) return
      setBranches(Array.isArray(value.branches) ? value.branches : [])
      setRemoteBranches(Array.isArray(value.remoteBranches) ? value.remoteBranches : [])
      setBranchFailure(null)
    } catch (error) {
      if (!guard.isCurrent(token) || repoIdRef.current !== originRepoId) return
      setBranchFailure(toFailure(error))
    } finally {
      if (guard.isCurrent(token) && repoIdRef.current === originRepoId) setBranchLoading(false)
    }
  }, [call, guard])

  useMenuDismiss({
    open,
    wrapRef: refs.wrap,
    onClose: closeMenu,
  })

  // Opening is the only load trigger. The effect deliberately watches just the
  // open edge, so a failed read is not retried by a state update and resetting
  // the cache (checkout) does not start a read while the menu is already open.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the open edge may start a read.
  useEffect(() => {
    if (!open) return
    if (branches !== null || branchFailure !== null) return
    void loadBranches()
  }, [open])

  const resetBranches = useCallback((): void => {
    guard.invalidate()
    setBranches(null)
    setRemoteBranches(null)
    setBranchFailure(null)
  }, [guard])

  // biome-ignore lint/correctness/useExhaustiveDependencies: a repository switch resets the cached branch list.
  useEffect(() => {
    resetBranches()
  }, [repoId, resetBranches])

  const context: CommandContext = { call, sessionCall, t, repo, refs }
  const surface: CommandSurface = { prepare: closeMenu, perform }
  // The picker never refuses a row itself: it closes and lets the shared busy
  // lock decide, exactly as its dropdown always did.
  const picker = { guard: 'none' } as const
  const checkout = (branch: string): void => {
    runCommand(CHECKOUT_COMMANDS.checkout, context, surface, branch, {
      ...picker,
      silent: true,
      after: resetBranches,
    })
  }
  const checkoutRemote = (remote: string, branch: string): void => {
    runCommand(
      CHECKOUT_COMMANDS.checkoutTracking,
      context,
      surface,
      { remote, branch },
      {
        ...picker,
        after: resetBranches,
      },
    )
  }

  return {
    branches,
    remoteBranches,
    branchLoading,
    branchFailure,
    loadBranches,
    checkout,
    checkoutRemote,
    resetBranches,
  }
}
