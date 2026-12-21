/**
 * Repository discovery state for one panel: the list, the selected Host
 * identity and its stable repository key, loading and failure, and truncation.
 * Discovery always includes descendants of the Session directory.
 *
 * The Host assigns a stable `repoId` to each canonical root for the lifetime of
 * one plugin instance; identities only change together when the plugin instance
 * reloads. The panel therefore keys selection and repository state by the
 * canonical root the Host reports, keeps it selected while the root is still
 * listed, and reports the repository unavailable only when the root disappears.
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
export interface DiscoverySelection {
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
  /**
   * Discover again. Resolves to the selection the applied answer produced, or
   * null when the answer was superseded or failed.
   */
  readonly reload: (options?: ReloadRepositoriesOptions) => Promise<DiscoverySelection | null>
  /** Switch the selected repository; ignored while a write is running. */
  readonly select: (repoId: string) => void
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
  // Whether the current selection generation already reported its loss, so
  // each selection reports an unavailable repository at most once.
  const missingReportedRef = useRef(false)
  // Every discovery request has an order; an older answer never overwrites a
  // newer one, whichever request started it.
  const discoverySeqRef = useRef(0)
  const appliedSeqRef = useRef(0)
  const abortRead = useRef<AbortController | null>(null)

  /**
   * Apply one discovery answer: refresh the list, keep the selected repository
   * when its canonical root is still present under any Host identity, or
   * report it missing once and fall back.
   * @param value - Host discovery answer.
   * @param preferId - identity to prefer when present, as after creating one.
   * @returns the selection after applying the answer.
   */
  const applyDiscovery = useCallback(
    (value: RepositoriesResult, preferId?: string): DiscoverySelection => {
      const list = Array.isArray(value.repositories)
        ? [...value.repositories].sort(byRelativePath)
        : []
      const previousKey = selectedKeyRef.current
      const previousList = repositoriesRef.current
      const hadPrevious =
        previousKey !== null && previousList.some((entry) => entry.root === previousKey)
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

      if (nextKey !== previousKey) missingReportedRef.current = false
      if (missingKey !== null && hadPrevious && !missingReportedRef.current) {
        missingReportedRef.current = true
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
    async (reloadOptions: ReloadRepositoriesOptions = {}): Promise<DiscoverySelection | null> => {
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
        if (!guard.isCurrent(token)) return null
        if (seq <= appliedSeqRef.current) return null
        appliedSeqRef.current = seq
        return applyDiscovery(value, reloadOptions.prefer)
      } catch (error) {
        if (!controller.signal.aborted && !isCancelledFailure(error) && guard.isCurrent(token)) {
          setFailure(toFailure(error))
        }
        return null
      } finally {
        if (abortRead.current === controller) abortRead.current = null
        if (guard.isCurrent(token)) setLoading(false)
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
  }
}
