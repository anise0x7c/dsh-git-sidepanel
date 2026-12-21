/**
 * Repository-row menu support on top of the shared Source Control actions.
 *
 * A row's menu opens immediately for the selected repository. Opening it for
 * another row selects that repository first and waits until its status is
 * ready, so every command runs against the row the menu belongs to.
 */

import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import type { PanelMenuKind } from '../surfaces.ts'
import { type ScmActionsState, type UseScmActionsOptions, useScmActions } from './useScmActions.ts'

/** Menu events this hook owns; the panel dispatch accepts the wider union. */
type RepositoryMenuEvent =
  | { readonly type: 'toggle-menu'; readonly menu: 'repository' }
  | { readonly type: 'close-menu'; readonly menu: 'repository' }

/** Inputs of {@link useRepositoryMenu}. */
export interface UseRepositoryMenuOptions extends UseScmActionsOptions {
  /** Current Host-assigned identity of the selected repository. */
  readonly repoId: string | null
  /** Whether the Repositories partition is shown. */
  readonly repositoriesVisible: boolean
  /** The panel's currently open menu. */
  readonly menu: PanelMenuKind | null
  /** Whether an operation prompt currently owns the surface slot. */
  readonly promptOpen: boolean
  /** Whether a Git write is running. */
  readonly busy: boolean
  /** Whether the selected repository's status failed to load. */
  readonly loadFailed: boolean
  /** Select one repository row. */
  readonly selectRepository: (repoId: string) => void
  /** Run Sync on the selected repository. */
  readonly runSync: () => void
  /** Start the Publish Branch flow on the selected repository. */
  readonly runPublish: () => void
  /** Panel surface dispatcher. */
  readonly dispatch: (event: RepositoryMenuEvent) => void
}

/** Source Control actions plus the repository-row menu controls. */
export interface RepositoryMenuState {
  /** Shared Source Control menu state and commands. */
  readonly scm: ScmActionsState
  /** Toggle one row's menu, selecting that row first when needed. */
  readonly toggleRepositoryMenu: (repoId: string, open: boolean) => void
  /** Run the adaptive sync or publish action for one repository row. */
  readonly syncRepository: (repoId: string) => void
  /** Select a repository row through the ordinary path, cancelling any pending menu. */
  readonly selectRepository: (repoId: string) => void
}

/** Work waiting for the row's repository to become selected and ready. */
interface PendingRepositoryAction {
  /** Repository the action belongs to. */
  readonly repoId: string
  /** Whether the action opens the row menu or runs the remote action. */
  readonly kind: 'menu' | 'sync'
}

/**
 * Compose the Source Control actions with the repository-row menu lifecycle.
 * @param options - shared SCM wiring plus repository selection and readiness.
 * @returns SCM actions and the two row-menu controls.
 */
export function useRepositoryMenu(options: UseRepositoryMenuOptions): RepositoryMenuState {
  const {
    busy,
    dispatch,
    loadFailed,
    menu,
    promptOpen,
    refs,
    repo,
    repoId,
    repositoriesVisible,
    selectRepository,
    runSync,
    runPublish,
  } = options
  const scm = useScmActions(options)
  const pending = useRef<PendingRepositoryAction | null>(null)
  const remoteActions = useRef({ runSync, runPublish })
  useLayoutEffect(() => {
    remoteActions.current = { runSync, runPublish }
  }, [runSync, runPublish])

  useEffect(() => {
    const action = pending.current
    if (action === null) return
    if (!repositoriesVisible || repoId !== action.repoId) {
      pending.current = null
      return
    }
    if (loadFailed) {
      pending.current = null
      return
    }
    if (repo === null) return
    if (action.kind === 'menu') {
      if (busy || menu !== null || promptOpen) return
      pending.current = null
      dispatch({ type: 'toggle-menu', menu: 'repository' })
      return
    }
    if (busy || promptOpen) return
    pending.current = null
    if (menu === 'repository') dispatch({ type: 'close-menu', menu: 'repository' })
    if (repo.detached === true || repo.unborn === true) return
    if (repo.upstream !== null) remoteActions.current.runSync()
    else remoteActions.current.runPublish()
  }, [busy, dispatch, loadFailed, menu, promptOpen, repo, repoId, repositoriesVisible])

  const chooseRepository = useCallback(
    (next: string): void => {
      pending.current = null
      selectRepository(next)
    },
    [selectRepository],
  )

  const toggleRepositoryMenu = useCallback(
    (next: string, open: boolean): void => {
      if (!open) {
        if (menu === 'repository') dispatch({ type: 'close-menu', menu: 'repository' })
        return
      }
      if (refs.busy.current !== null) return
      if (next === repoId) {
        pending.current = null
        if (menu !== 'repository') dispatch({ type: 'toggle-menu', menu: 'repository' })
        return
      }
      pending.current = { repoId: next, kind: 'menu' }
      selectRepository(next)
    },
    [dispatch, menu, refs, repoId, selectRepository],
  )

  const syncRepository = useCallback(
    (next: string): void => {
      if (refs.busy.current !== null || promptOpen || loadFailed) return
      const run = (): void => {
        if (repo === null || repo.detached === true || repo.unborn === true) return
        if (repo.upstream !== null) remoteActions.current.runSync()
        else remoteActions.current.runPublish()
      }
      if (next === repoId && repo !== null) {
        pending.current = null
        if (menu === 'repository') dispatch({ type: 'close-menu', menu: 'repository' })
        run()
        return
      }
      pending.current = { repoId: next, kind: 'sync' }
      if (next !== repoId) selectRepository(next)
    },
    [dispatch, loadFailed, menu, promptOpen, refs, repo, repoId, selectRepository],
  )

  return { scm, selectRepository: chooseRepository, toggleRepositoryMenu, syncRepository }
}
