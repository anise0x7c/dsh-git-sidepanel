/**
 * Repository discovery state for one panel: the list, the selected Host
 * identity and its stable repository key, loading and failure, and truncation.
 * Discovery always includes descendants of the Session directory.
 *
 * The Host assigns a fresh `repoId` to each canonical root, and those identities
 * do not survive a plugin instance reload, identity-table eviction or
 * rediscovery. The panel therefore keys selection and repository state by the
 * canonical root the Host reports, and silently remaps the current Host
 * identity to the new one when the same root is rediscovered.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { isCancelledFailure, toFailure } from '../../data/caller.ts'
import type { Notify } from '../../toast/notify.ts'
import type {
  Failure,
  RepositoriesResult,
  RepositoryEntry,
  SessionCall,
} from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { PanelRefs } from '../menu.ts'
import { useRequestGuard } from './guards.ts'

/** Inputs of {@link useRepositoryDiscovery}. */
export interface UseRepositoryDiscoveryOptions {
  /** Session-addressed RPC caller. */
  readonly call: SessionCall
  /** Shared panel refs. */
  readonly refs: PanelRefs
  /** Whether the tab is visible; retained for symmetry with the other hooks. */
  readonly visible: boolean
  /** Native Toast delivery. */
  readonly notify: Notify
  /** Locale binder. */
  readonly t: LocaleBinder
}

/** Options of one explicit discovery refresh. */
export interface ReloadRepositoriesOptions {
  /** Prefer this identity when it appears in the answer. */
  readonly prefer?: string
}

/** Outcome of applying one discovery answer. */
interface AppliedDiscovery {
  /** Host-assigned identity now selected, or null. */
  readonly repoId: string | null
  /** Stable canonical root now selected, or null. */
  readonly key: string | null
}

/** Repository list, selection and discovery lifecycle. */
export interface RepositoryDiscoveryState {
  /** Absolute Session working directory, or null before the first answer. */
  readonly sessionDirectory: string | null
  /** Discovered repositories sorted by relative path. */
  readonly repositories: readonly RepositoryEntry[]
  /** Current Host-assigned identity of the selected repository, or null. */
  readonly selectedRepoId: string | null
  /** Stable canonical root of the selected repository, or null. */
  readonly selectedRepositoryKey: string | null
  /** Whether a discovery request is running. */
  readonly loading: boolean
  /** Failed discovery request; the previous list and selection stay. */
  readonly failure: Failure | null
  /** Whether a discovery limit left the list incomplete. */
  readonly truncated: boolean
  /** Discover again. */
  readonly reload: (options?: ReloadRepositoriesOptions) => Promise<void>
  /** Switch the selected repository; ignored while a write is running. */
  readonly select: (repoId: string) => void
  /**
   * Return the current Host identity for one canonical root, or null when the
   * latest discovery no longer lists it.
   */
  readonly repoIdForRoot: (root: string) => string | null
  /** Whether one canonical root is the panel's current repository selection. */
  readonly isCurrentRepository: (root: string) => boolean
  /**
   * Recover from a stale-identity failure of the selected repository.
   * Runs a single discovery shared by concurrent failures; when the same root
   * still exists the selection keeps its stable key and gains the new Host
   * identity, and when the root is gone the repository is reported missing once
   * and the panel falls back to the default repository or the empty state.
   * @param root - canonical root of the selected repository.
   * @param failedRepoId - Host identity the failed request carried.
   * @returns the replacement Host identity, or null when unavailable or stale.
   */
  readonly recoverRepository: (root: string, failedRepoId: string) => Promise<string | null>
}

/**
 * Compare two repository lists by relative path.
 * @param left - one entry.
 * @param right - the other.
 * @returns ordering for `sort`.
 */
function byRelativePath(left: RepositoryEntry, right: RepositoryEntry): number {
  return left.relativePath < right.relativePath
    ? -1
    : left.relativePath > right.relativePath
      ? 1
      : left.repoId < right.repoId
        ? -1
        : left.repoId > right.repoId
          ? 1
          : 0
}

/**
 * Follow repository discovery for one panel.
 * @param options - caller, refs, view flag, toast delivery and locale.
 * @returns discovery state and its operations.
 */
export function useRepositoryDiscovery(
  options: UseRepositoryDiscoveryOptions,
): RepositoryDiscoveryState {
  const { call, refs, notify, t } = options
  const [sessionDirectory, setSessionDirectory] = useState<string | null>(null)
  const [repositories, setRepositories] = useState<readonly RepositoryEntry[]>([])
  const [selectedRepoId, setSelectedRepoId] = useState<string | null>(null)
  const [selectedRepositoryKey, setSelectedRepositoryKey] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [truncated, setTruncated] = useState(false)
  const guard = useRequestGuard(refs)
  const notifyRef = useRef(notify)
  const tRef = useRef(t)
  useLayoutEffect(() => {
    notifyRef.current = notify
    tRef.current = t
  }, [notify, t])

  // The latest committed selection and list are mirrored here for async
  // continuations and synchronous request dispatch. They are written only from
  // event handlers and request continuations, never from render.
  const selectedKeyRef = useRef<string | null>(null)
  const selectedIdRef = useRef<string | null>(null)
  const repositoriesRef = useRef<readonly RepositoryEntry[]>([])
  const repoIdByRootRef = useRef<ReadonlyMap<string, string>>(new Map())
  // A selection generation changes only when the user picks another logical
  // repository or a missing repository falls back. An identity remap for the
  // same canonical root stays in the same generation.
  const selectionEpochRef = useRef(0)
  // The selection generation whose loss was already reported, so each
  // generation reports at most one unavailable repository.
  const missingHandledEpochRef = useRef(-1)
  // Every discovery request has an order; an older answer never overwrites a
  // newer one, whichever request started it.
  const discoverySeqRef = useRef(0)
  const appliedSeqRef = useRef(0)
  const recoveryRef = useRef<{
    readonly key: string
    readonly epoch: number
    readonly promise: Promise<string | null>
  } | null>(null)
  const abortRead = useRef<AbortController | null>(null)

  /**
   * Apply one discovery answer: refresh the list and identity map, keep the
   * selected logical repository when its canonical root is still present under
   * any Host identity, or report it missing once and fall back.
   * @param value - Host discovery answer.
   * @param preferId - identity to prefer when present, as after creating one.
   * @returns the selection after applying the answer.
   */
  const applyDiscovery = useCallback(
    (value: RepositoriesResult, preferId?: string): AppliedDiscovery => {
      const list = Array.isArray(value.repositories)
        ? [...value.repositories].sort(byRelativePath)
        : []
      const previousKey = selectedKeyRef.current
      const previousList = repositoriesRef.current
      const hadPrevious =
        previousKey !== null && previousList.some((entry) => entry.root === previousKey)
      const byRoot = new Map<string, string>()
      for (const entry of list) byRoot.set(entry.root, entry.repoId)
      repoIdByRootRef.current = byRoot
      repositoriesRef.current = list
      setSessionDirectory(typeof value.sessionDirectory === 'string' ? value.sessionDirectory : '')
      setRepositories(list)
      setTruncated(value.truncated === true)
      setFailure(null)

      let nextKey = previousKey
      let nextId = selectedIdRef.current
      let missingKey: string | null = null
      const preferred =
        preferId === undefined ? undefined : list.find((entry) => entry.repoId === preferId)
      if (preferred !== undefined) {
        nextKey = preferred.root
        nextId = preferred.repoId
      } else if (previousKey !== null) {
        const kept = list.find((entry) => entry.root === previousKey)
        if (kept !== undefined) {
          // The same logical repository with its current Host identity.
          nextKey = kept.root
          nextId = kept.repoId
        } else {
          missingKey = previousKey
          const fallback = list.find((entry) => entry.containsSession) ?? list[0]
          nextKey = fallback?.root ?? null
          nextId = fallback?.repoId ?? null
        }
      } else {
        const fallback = list.find((entry) => entry.containsSession) ?? list[0]
        nextKey = fallback?.root ?? null
        nextId = fallback?.repoId ?? null
      }

      const lostEpoch = selectionEpochRef.current
      if (nextKey !== previousKey) selectionEpochRef.current += 1
      if (missingKey !== null && hadPrevious && missingHandledEpochRef.current !== lostEpoch) {
        missingHandledEpochRef.current = lostEpoch
        notifyRef.current(tRef.current('repositories.missing'), false)
      }
      selectedKeyRef.current = nextKey
      selectedIdRef.current = nextId
      setSelectedRepositoryKey(nextKey)
      setSelectedRepoId(nextId)
      return { repoId: nextId, key: nextKey }
    },
    [],
  )

  const reload = useCallback(
    async (reloadOptions: ReloadRepositoriesOptions = {}): Promise<void> => {
      const token = guard.begin()
      abortRead.current?.abort()
      const controller = new AbortController()
      abortRead.current = controller
      if (guard.mounted()) {
        setLoading(true)
        setFailure(null)
      }
      const seq = ++discoverySeqRef.current
      try {
        const value = await call('repositories', undefined, { signal: controller.signal })
        if (!guard.isCurrent(token)) return
        if (seq <= appliedSeqRef.current) return
        appliedSeqRef.current = seq
        applyDiscovery(value, reloadOptions.prefer)
      } catch (error) {
        if (controller.signal.aborted || isCancelledFailure(error) || !guard.isCurrent(token))
          return
        setFailure(toFailure(error))
      } finally {
        if (abortRead.current === controller) abortRead.current = null
        if (guard.isCurrent(token)) setLoading(false)
      }
    },
    [applyDiscovery, call, guard],
  )

  const repoIdForRoot = useCallback((root: string): string | null => {
    const known = repoIdByRootRef.current.get(root)
    if (known !== undefined) return known
    return selectedKeyRef.current === root ? selectedIdRef.current : null
  }, [])

  const isCurrentRepository = useCallback(
    (root: string): boolean => selectedKeyRef.current === root,
    [],
  )

  const recoverRepository = useCallback(
    async (root: string, failedRepoId: string): Promise<string | null> => {
      // A failure from a repository the panel already left must not rediscover
      // or disturb the current selection.
      if (selectedKeyRef.current !== root) return null
      const currentId = selectedIdRef.current
      if (currentId !== null && currentId !== failedRepoId) return currentId
      const epoch = selectionEpochRef.current
      const existing = recoveryRef.current
      if (existing !== null && existing.key === root && existing.epoch === epoch) {
        return existing.promise
      }
      const seq = ++discoverySeqRef.current
      const promise = (async (): Promise<string | null> => {
        let value: RepositoriesResult
        try {
          value = await call('repositories')
        } catch {
          // A failed discovery cannot prove the repository is gone; keep the
          // selection and let the original failure surface.
          return null
        }
        if (!guard.mounted()) return null
        if (selectedKeyRef.current !== root || selectionEpochRef.current !== epoch) return null
        if (seq > appliedSeqRef.current) {
          appliedSeqRef.current = seq
          const applied = applyDiscovery(value)
          if (applied.key !== root) return null
          return applied.repoId
        }
        // A newer discovery already applied; still recover the identity if it
        // kept this repository under a different Host identity.
        const latestId = repoIdByRootRef.current.get(root) ?? null
        return latestId !== null && latestId !== failedRepoId ? latestId : null
      })()
      recoveryRef.current = { key: root, epoch, promise }
      try {
        return await promise
      } finally {
        if (recoveryRef.current?.promise === promise) recoveryRef.current = null
      }
    },
    [applyDiscovery, call, guard],
  )

  // The panel opening starts one discovery.
  useEffect(() => {
    void reload()
  }, [reload])
  useEffect(
    () => () => {
      abortRead.current?.abort()
      abortRead.current = null
    },
    [],
  )

  const select = useCallback(
    (repoId: string): void => {
      if (refs.busy.current !== null) return
      if (selectedIdRef.current === repoId) return
      const entry = repositoriesRef.current.find((candidate) => candidate.repoId === repoId)
      if (entry === undefined) return
      if (selectedKeyRef.current !== entry.root) selectionEpochRef.current += 1
      selectedKeyRef.current = entry.root
      selectedIdRef.current = entry.repoId
      setSelectedRepositoryKey(entry.root)
      setSelectedRepoId(entry.repoId)
    },
    [refs],
  )

  return {
    sessionDirectory,
    repositories,
    selectedRepoId,
    selectedRepositoryKey,
    loading,
    failure,
    truncated,
    reload,
    select,
    repoIdForRoot,
    isCurrentRepository,
    recoverRepository,
  }
}
