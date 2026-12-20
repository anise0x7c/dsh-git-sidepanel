/**
 * Publish and Remove Remote as expiring intents.
 *
 * Both commands read the configured remotes before they can act, and a read
 * may outlive the click that started it. A delayed read may still refresh the
 * cache, but only the newest intent of the current repository may open a form,
 * report a failure or start the single-remote publish.
 */

import type { Dispatch, SetStateAction } from 'react'
import { useLayoutEffect, useRef } from 'react'
import { makeFailure } from '../../data/caller.ts'
import type { Failure, RemoteInfo, RepositoryCall, RepositoryStatus } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { PanelRefs } from '../menu.ts'
import type { RemoteDialogState } from '../remote-dialog.ts'
import { type RepositoryGeneration, useRequestGuard } from './guards.ts'
import type { Perform } from './useChangeActions.ts'
import type { RemoteRead } from './useRemoteList.ts'

/** Branch fields a single-remote publish must not cross between click and write. */
interface PublishBranch {
  /** Current branch at click time. */
  readonly branch: string | null
  /** HEAD commit at click time. */
  readonly headOid: string | null
  /** Upstream at click time. */
  readonly upstream: string | null
}

/** Inputs of {@link useRemoteIntents}. */
export interface UseRemoteIntentsOptions {
  /** Panel RPC caller. */
  readonly call: RepositoryCall
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Shared panel refs. */
  readonly refs: PanelRefs
  /** Repository summary, or null outside a repository. */
  readonly repo: RepositoryStatus | null
  /** Busy-locked action wrapper. */
  readonly perform: Perform
  /** Remotes already cached for the current repository, or null. */
  readonly remotes: RemoteInfo[] | null
  /** Read the configured remotes, reusing one in-flight read. */
  readonly readRemotes: () => Promise<RemoteRead>
  /** Repository generation every read belongs to. */
  readonly generation: RepositoryGeneration
  /** Retire the current menu/form/error and return the new intent identity. */
  readonly startIntent: () => symbol
  /** Whether an intent is still the newest one. */
  readonly isCurrentIntent: (intent: symbol) => boolean
  /** Consume an intent once its form or write has been started. */
  readonly finishIntent: (intent: symbol) => void
  /** Record a failure the panel reports through the native Toast. */
  readonly setActionFailure: Dispatch<SetStateAction<Failure | null>>
  /** Ask the panel to open a typed remote form. */
  readonly openDialog: (dialog: RemoteDialogState) => void
  /** Ask the panel to close the open remote form. */
  readonly closeDialog: () => void
}

/** The two read-then-act remote commands. */
export interface RemoteIntentsState {
  /** Start the publish flow. */
  readonly publish: () => void
  /** Read the remotes, then open the Remove Remote form. */
  readonly openRemoveRemote: () => void
  /** Push the current branch to one named remote. */
  readonly runPublish: (remote: string) => void
}

/**
 * Read the branch fields a publish selection is tied to.
 * @param repo - repository summary, or null.
 * @returns the captured branch fields.
 */
function branchSnapshot(repo: RepositoryStatus | null): PublishBranch {
  return {
    branch: repo === null ? null : repo.branch,
    headOid: repo === null ? null : repo.headOid,
    upstream: repo === null ? null : repo.upstream,
  }
}

/**
 * Compare the branch fields a publish selection was made against.
 * @param left - captured branch fields.
 * @param right - current branch fields.
 * @returns whether the checkout still names the same branch and HEAD.
 */
function sameBranch(left: PublishBranch, right: PublishBranch): boolean {
  return (
    left.branch === right.branch &&
    left.headOid === right.headOid &&
    left.upstream === right.upstream
  )
}

/**
 * Own the two remote commands that read before they act.
 * @param options - hook inputs.
 * @returns the publish and remove entry points.
 */
export function useRemoteIntents(options: UseRemoteIntentsOptions): RemoteIntentsState {
  const {
    call,
    t,
    refs,
    repo,
    perform,
    remotes,
    readRemotes,
    generation,
    startIntent,
    isCurrentIntent,
    finishIntent,
    setActionFailure,
    openDialog,
    closeDialog,
  } = options
  // Async continuations read the newest repository and panel callbacks instead
  // of the render that started them.
  const repoRef = useRef(repo)
  useLayoutEffect(() => {
    repoRef.current = repo
  }, [repo])
  const callbacks = useRef({
    isCurrentIntent,
    finishIntent,
    openDialog,
    closeDialog,
    setActionFailure,
  })
  useLayoutEffect(() => {
    callbacks.current = { isCurrentIntent, finishIntent, openDialog, closeDialog, setActionFailure }
  }, [isCurrentIntent, finishIntent, openDialog, closeDialog, setActionFailure])
  const guard = useRequestGuard(refs)

  const runPublish = (remote: string): void => {
    void perform('publish', () => call('publish', { remote }), {
      graph: true,
      refreshOnFailure: true,
      notice: t('remote.publishDone'),
      after: () => {
        callbacks.current.closeDialog()
      },
    })
  }

  const publish = (): void => {
    if (refs.busy.current !== null) return
    if (repo === null || repo.detached === true || repo.unborn === true) return
    const originToken = generation.current()
    const originBranch = branchSnapshot(repo)
    const intent = startIntent()
    void (async (): Promise<void> => {
      const cached =
        remotes !== null && generation.isCurrent(originToken)
          ? { list: remotes, failure: null }
          : await readRemotes()
      const current = callbacks.current
      const isActive = (): boolean =>
        guard.mounted() && current.isCurrentIntent(intent) && generation.isCurrent(originToken)
      if (!isActive()) return
      if (cached.list === null) {
        current.finishIntent(intent)
        current.setActionFailure(cached.failure ?? makeFailure('remotes', t('remote.loadFailed')))
        return
      }
      const [only] = cached.list
      if (cached.list.length === 0) {
        current.finishIntent(intent)
        current.setActionFailure(makeFailure('no-remotes', t('remote.noRemotes')))
        return
      }
      if (cached.list.length === 1 && only !== undefined) {
        if (!isActive()) return
        const latestRepo = repoRef.current
        // The read may have taken long enough for the user to switch branches
        // or for another write to start; publishing then would push the wrong
        // branch under the old selection.
        const safe =
          refs.busy.current === null &&
          latestRepo !== null &&
          latestRepo.detached !== true &&
          latestRepo.unborn !== true &&
          sameBranch(branchSnapshot(latestRepo), originBranch)
        current.finishIntent(intent)
        if (!safe) return
        runPublish(only.name)
        return
      }
      const first = cached.list[0]
      if (first === undefined) {
        current.finishIntent(intent)
        return
      }
      const latestRepo = repoRef.current
      // Do not reveal a form over a write or checkout that started while the
      // list was being read; a detached or unborn HEAD cannot publish either.
      if (
        refs.busy.current !== null ||
        latestRepo === null ||
        latestRepo.detached === true ||
        latestRepo.unborn === true
      ) {
        current.finishIntent(intent)
        return
      }
      const preferred = cached.list.find((remote) => remote.name === 'origin')?.name ?? first.name
      current.finishIntent(intent)
      current.openDialog({ kind: 'publish', name: preferred, url: '' })
    })()
  }

  const openRemoveRemote = (): void => {
    if (refs.busy.current !== null) return
    const originToken = generation.current()
    const intent = startIntent()
    void (async (): Promise<void> => {
      // Read the list again: a remote may have been configured elsewhere since
      // the menu opened, and Remove must only offer a configured remote.
      const result = await readRemotes()
      const current = callbacks.current
      const isActive =
        guard.mounted() && current.isCurrentIntent(intent) && generation.isCurrent(originToken)
      if (!isActive) return
      if (result.list === null) {
        current.finishIntent(intent)
        current.setActionFailure(result.failure ?? makeFailure('remotes', t('remote.loadFailed')))
        return
      }
      const first = result.list[0]
      if (first === undefined) {
        current.finishIntent(intent)
        current.setActionFailure(makeFailure('no-remotes', t('remote.noRemotes')))
        return
      }
      // Remove works without a branch, but it must not open over a write.
      if (refs.busy.current !== null) {
        current.finishIntent(intent)
        return
      }
      current.finishIntent(intent)
      current.openDialog({ kind: 'remove', name: first.name, url: '' })
    })()
  }

  return { publish, openRemoveRemote, runPublish }
}
