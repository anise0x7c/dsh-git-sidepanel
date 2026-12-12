/**
 * Branch picker state: local and remote-tracking branch lists, their
 * loading/failure flags, the open state of the dropdown and its
 * outside-click/Escape dismissal, and checkout.
 */

import { useCallback, useEffect, useState } from 'react'
import { toFailure } from '../../data/caller.ts'
import type { BranchInfo, Failure, RemoteBranchInfo, RpcCall } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { PanelRefs } from '../menu.ts'
import { useMenuDismiss } from '../menu-popover.tsx'
import type { Perform } from './useChangeActions.ts'

/** Inputs of {@link useBranches}. */
export interface UseBranchesOptions {
  /** Panel RPC caller. */
  readonly call: RpcCall
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Shared panel refs. */
  readonly refs: PanelRefs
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
 * runs through the shared action wrapper so it gets the busy lock and refresh.
 * @param options - hook inputs.
 * @returns branch state and handlers.
 */
export function useBranches(options: UseBranchesOptions): BranchesState {
  const { call, t, refs, perform, open, closeMenu } = options
  const [branches, setBranches] = useState<BranchInfo[] | null>(null)
  const [remoteBranches, setRemoteBranches] = useState<RemoteBranchInfo[] | null>(null)
  const [branchLoading, setBranchLoading] = useState(false)
  const [branchFailure, setBranchFailure] = useState<Failure | null>(null)

  const loadBranches = useCallback(async (): Promise<void> => {
    if (refs.mounted.current) setBranchLoading(true)
    try {
      const value = await call('branches')
      if (!refs.mounted.current) return
      setBranches(Array.isArray(value.branches) ? value.branches : [])
      setRemoteBranches(Array.isArray(value.remoteBranches) ? value.remoteBranches : [])
      setBranchFailure(null)
    } catch (error) {
      if (!refs.mounted.current) return
      setBranchFailure(toFailure(error))
    } finally {
      if (refs.mounted.current) setBranchLoading(false)
    }
  }, [call, refs])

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
    setBranches(null)
    setRemoteBranches(null)
    setBranchFailure(null)
  }, [])

  const checkout = (branch: string): void => {
    closeMenu()
    void perform('checkout', () => call('checkout', { branch }), {
      graph: true,
      after: resetBranches,
    })
  }

  const checkoutRemote = (remote: string, branch: string): void => {
    closeMenu()
    void perform('checkout-remote', () => call('checkout-remote', { remote, branch }), {
      graph: true,
      after: resetBranches,
      notice: t('branch.checkedOutRemote', { name: `${remote}/${branch}` }),
    })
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
