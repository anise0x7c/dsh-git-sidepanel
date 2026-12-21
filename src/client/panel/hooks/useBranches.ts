/**
 * Branch picker state: the toolbar picker's repository and branch choices, the
 * applied repository's local and remote-tracking branch lists, and the
 * checkouts those choices run.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { isCancelledFailure, toFailure } from '../../data/caller.ts'
import type {
  BranchInfo,
  Failure,
  RemoteBranchInfo,
  RepositoryCall,
  RepositoryStatus,
  SessionCall,
} from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { CommandContext, CommandSurface } from '../commands/context.ts'
import type { PanelRefs } from '../menu.ts'
import {
  checkoutChoice,
  createCheckoutRunners,
  type PickerBranchChoice,
} from '../picker-branches.ts'
import { useRequestGuard } from './guards.ts'
import type { Perform } from './useChangeActions.ts'

/** Choices the toolbar picker applies at once while its panel stays open. */
export interface PickerState {
  /** Repository the picker targets, or null without one. */
  readonly repoId: string | null
  /** Whether the target repository can show branches. */
  readonly hasRepository: boolean
  /** Switch the applied repository; the picker panel stays open. */
  readonly chooseRepository: (repoId: string) => void
  /** Check out one branch in the applied repository; the picker panel stays open. */
  readonly chooseBranch: (branch: PickerBranchChoice) => void
}

/** Inputs of {@link useBranches}. */
export interface UseBranchesOptions {
  /** Panel RPC caller bound to the applied repository. */
  readonly call: RepositoryCall
  /** Session-addressed RPC caller for command contexts and other repositories. */
  readonly sessionCall: SessionCall
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Shared panel refs. */
  readonly refs: PanelRefs
  /** Repository summary, or null outside a repository. */
  readonly repo: RepositoryStatus | null
  /** Current Host-assigned identity of the applied repository, or null. */
  readonly repoId: string | null
  /** Stable applied repository key; the cached list resets on a logical switch. */
  readonly repositoryKey: string | null
  /** Busy-locked action wrapper. */
  readonly perform: Perform
  /** Whether the panel shows this picker panel open. */
  readonly open: boolean
  /** Ask the panel to close the picker panel. */
  readonly closePicker: () => void
  /** Apply one repository selection to the panel. */
  readonly selectRepository: (repoId: string) => void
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
  /** Load the applied repository's branch list. */
  readonly loadBranches: () => Promise<void>
  /** Check out one local branch in the applied repository. */
  readonly checkout: (branch: string) => void
  /** Discard the cached branch list after a reference mutation. */
  readonly resetBranches: () => void
  /** Repository and branch choices of the toolbar picker. */
  readonly picker: PickerState
}

/**
 * Own the toolbar picker's repository and branch choices. The applied
 * repository's list loads lazily, and each choice applies at once: a
 * repository row switches the panel and a branch row checks out, while the
 * floating panel stays open so the next choice can follow. Every write runs
 * through the shared command runner and the panel's busy lock.
 * @param options - hook inputs.
 * @returns branch state and handlers.
 */
export function useBranches(options: UseBranchesOptions): BranchesState {
  const {
    call,
    sessionCall,
    t,
    refs,
    repo,
    repoId,
    repositoryKey,
    perform,
    open,
    closePicker,
    selectRepository,
  } = options
  const [branches, setBranches] = useState<BranchInfo[] | null>(null)
  const [remoteBranches, setRemoteBranches] = useState<RemoteBranchInfo[] | null>(null)
  const [branchLoading, setBranchLoading] = useState(false)
  const [branchFailure, setBranchFailure] = useState<Failure | null>(null)
  const guard = useRequestGuard(refs)
  const repositoryKeyRef = useRef(repositoryKey)
  const callRef = useRef(call)
  const abortLoad = useRef<AbortController | null>(null)
  useLayoutEffect(() => {
    repositoryKeyRef.current = repositoryKey
    callRef.current = call
  }, [repositoryKey, call])

  const loadBranches = useCallback(async (): Promise<void> => {
    const originRepositoryKey = repositoryKeyRef.current
    const originCall = callRef.current
    if (originRepositoryKey === null || originCall === null) return
    const token = guard.begin()
    abortLoad.current?.abort()
    const controller = new AbortController()
    abortLoad.current = controller
    if (guard.mounted()) setBranchLoading(true)
    try {
      const value = await originCall('branches', undefined, { signal: controller.signal })
      if (
        controller.signal.aborted ||
        !guard.isCurrent(token) ||
        repositoryKeyRef.current !== originRepositoryKey
      )
        return
      setBranches(Array.isArray(value.branches) ? value.branches : [])
      setRemoteBranches(Array.isArray(value.remoteBranches) ? value.remoteBranches : [])
      setBranchFailure(null)
    } catch (error) {
      if (
        controller.signal.aborted ||
        isCancelledFailure(error) ||
        !guard.isCurrent(token) ||
        repositoryKeyRef.current !== originRepositoryKey
      )
        return
      setBranchFailure(toFailure(error))
    } finally {
      if (abortLoad.current === controller) abortLoad.current = null
      if (guard.isCurrent(token) && repositoryKeyRef.current === originRepositoryKey)
        setBranchLoading(false)
    }
  }, [guard])

  const resetBranches = useCallback((): void => {
    guard.invalidate()
    abortLoad.current?.abort()
    abortLoad.current = null
    setBranches(null)
    setRemoteBranches(null)
    setBranchFailure(null)
    setBranchLoading(false)
  }, [guard])

  useEffect(
    () => () => {
      abortLoad.current?.abort()
      abortLoad.current = null
    },
    [],
  )

  // Switching the applied repository swaps the list, so the previous cache
  // and its in-flight read belong to that repository and are dropped first.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the cached list belongs to the applied repository, so it resets when the repository changes.
  useEffect(() => {
    resetBranches()
  }, [repositoryKey, resetBranches])

  // Load lazily for the applied repository. A repository change resets the
  // list first, so this effect starts one read per repository and does not
  // retry a failure from its own state update.
  useEffect(() => {
    if (!open || repositoryKey === null) return
    if (branches !== null || branchFailure !== null) return
    void loadBranches()
  }, [open, repositoryKey, branches, branchFailure, loadBranches])

  // A picker checkout keeps the panel open, so the visible list refreshes in
  // place instead of emptying while the new answer arrives.
  const refreshBranches = useCallback((): void => {
    void loadBranches()
  }, [loadBranches])

  const context: CommandContext = { call, sessionCall, t, repo, refs }
  const menuSurface: CommandSurface = { prepare: closePicker, perform }
  const pickerSurface: CommandSurface = { prepare: () => {}, perform }
  const menuCheckouts = createCheckoutRunners(context, menuSurface, resetBranches)
  const pickerCheckouts = createCheckoutRunners(context, pickerSurface, refreshBranches)

  const chooseRepository = (nextRepoId: string): void => {
    if (nextRepoId === repoId) return
    selectRepository(nextRepoId)
  }

  const chooseBranch = (branch: PickerBranchChoice): void => {
    if (checkoutChoice(branch, branches) === null) return
    pickerCheckouts.apply(branch, 'repository')
  }

  const checkout = (branch: string): void => {
    menuCheckouts.local(branch)
  }

  return {
    branches,
    remoteBranches,
    branchLoading,
    branchFailure,
    loadBranches,
    checkout,
    resetBranches,
    picker: {
      repoId,
      hasRepository: repoId !== null,
      chooseRepository,
      chooseBranch,
    },
  }
}
