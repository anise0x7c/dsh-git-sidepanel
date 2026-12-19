/**
 * Repository discovery state for one panel: the list, the selected identity,
 * loading and failure, truncation, and the fixed scope that decides whether
 * descendants are requested.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { toFailure } from '../../data/caller.ts'
import type { Notify } from '../../toast/notify.ts'
import type { Failure, RepositoryEntry, RepositoryScope, SessionCall } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { PanelRefs } from '../menu.ts'
import { useRequestGuard } from './guards.ts'

/** Inputs of {@link useRepositoryDiscovery}. */
export interface UseRepositoryDiscoveryOptions {
  /** Session-scoped RPC caller. */
  readonly call: SessionCall
  /** Shared panel refs. */
  readonly refs: PanelRefs
  /** Whether the tab is visible; retained for symmetry with the other hooks. */
  readonly visible: boolean
  /** Whether the Repositories partition is shown. */
  readonly repositoriesVisible: boolean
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

/** Repository list, selection and discovery lifecycle. */
export interface RepositoryDiscoveryState {
  /** Absolute Session working directory, or null before the first answer. */
  readonly sessionDirectory: string | null
  /** Discovered repositories sorted by relative path. */
  readonly repositories: readonly RepositoryEntry[]
  /** Host-assigned identity of the selected repository, or null. */
  readonly selectedRepoId: string | null
  /** Whether a discovery request is running. */
  readonly loading: boolean
  /** Failed discovery request; the previous list and selection stay. */
  readonly failure: Failure | null
  /** Whether a discovery limit left the list incomplete. */
  readonly truncated: boolean
  /** Scope the current list was requested with. */
  readonly scope: RepositoryScope
  /** Discover again for the current scope. */
  readonly reload: (options?: ReloadRepositoriesOptions) => Promise<void>
  /** Switch the selected repository; ignored while a write is running. */
  readonly select: (repoId: string) => void
  /** Drop a stale identity, rediscover and fall back to the default. */
  readonly invalidate: () => void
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
  const { call, refs, repositoriesVisible, notify, t } = options
  const desired: RepositoryScope = repositoriesVisible ? 'descendants' : 'current'
  const [scope, setScope] = useState<RepositoryScope>(desired)
  const [busy, setBusy] = useState<string | null>(refs.busy.current)
  const [sessionDirectory, setSessionDirectory] = useState<string | null>(null)
  const [repositories, setRepositories] = useState<readonly RepositoryEntry[]>([])
  const [selectedRepoId, setSelectedRepoId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [truncated, setTruncated] = useState(false)
  const guard = useRequestGuard(refs)

  const selectedRef = useRef<string | null>(selectedRepoId)
  selectedRef.current = selectedRepoId
  const repositoriesRef = useRef<readonly RepositoryEntry[]>(repositories)
  repositoriesRef.current = repositories
  const pendingMissing = useRef<string | null>(null)

  useEffect(() => refs.subscribeBusy(setBusy), [refs])

  // The applied scope changes only when no write is running; hiding the
  // partition returns the selection to the containing repository first.
  useEffect(() => {
    if (busy !== null || scope === desired) return
    if (desired === 'current') {
      const containing = repositoriesRef.current.find((entry) => entry.containsSession)
      setSelectedRepoId(containing?.repoId ?? null)
    }
    setScope(desired)
  }, [busy, desired, scope])

  const reload = useCallback(
    async (reloadOptions: ReloadRepositoriesOptions = {}): Promise<void> => {
      const token = guard.begin()
      const requestScope = scope
      if (guard.mounted()) {
        setLoading(true)
        setFailure(null)
      }
      try {
        const value = await call('repositories', { scope: requestScope })
        if (!guard.isCurrent(token)) return
        const list = Array.isArray(value.repositories)
          ? [...value.repositories].sort(byRelativePath)
          : []
        const invalidated = pendingMissing.current
        const previousSelected = selectedRef.current
        const previousList = repositoriesRef.current
        const hadPrevious =
          previousSelected !== null &&
          previousList.some((entry) => entry.repoId === previousSelected)
        setSessionDirectory(
          typeof value.sessionDirectory === 'string' ? value.sessionDirectory : '',
        )
        setRepositories(list)
        setTruncated(value.truncated === true)
        setFailure(null)
        const kept =
          invalidated === null &&
          previousSelected !== null &&
          list.some((entry) => entry.repoId === previousSelected)
        const preferred =
          reloadOptions.prefer !== undefined &&
          list.some((entry) => entry.repoId === reloadOptions.prefer)
            ? reloadOptions.prefer
            : null
        const fallback = list.find((entry) => entry.containsSession) ?? list[0]
        const nextSelected = preferred ?? (kept ? previousSelected : (fallback?.repoId ?? null))
        const missing = invalidated ?? (hadPrevious && !kept ? previousSelected : null)
        pendingMissing.current = null
        if (
          missing !== null &&
          (invalidated !== null || !list.some((entry) => entry.repoId === missing))
        ) {
          notify(t('repositories.missing'), false)
        }
        setSelectedRepoId(nextSelected)
      } catch (error) {
        if (!guard.isCurrent(token)) return
        setFailure(toFailure(error))
      } finally {
        if (guard.isCurrent(token)) setLoading(false)
      }
    },
    [call, guard, notify, t, scope],
  )

  // The panel opening and each applied scope change start one discovery.
  useEffect(() => {
    void reload()
  }, [reload])

  const select = useCallback(
    (repoId: string): void => {
      if (refs.busy.current !== null) return
      if (selectedRef.current === repoId) return
      if (!repositoriesRef.current.some((entry) => entry.repoId === repoId)) return
      setSelectedRepoId(repoId)
    },
    [refs],
  )

  const invalidate = useCallback((): void => {
    const current = selectedRef.current
    if (current !== null) pendingMissing.current = current
    selectedRef.current = null
    setSelectedRepoId(null)
    void reload()
  }, [reload])

  return {
    sessionDirectory,
    repositories,
    selectedRepoId,
    loading,
    failure,
    truncated,
    scope,
    reload,
    select,
    invalidate,
  }
}
