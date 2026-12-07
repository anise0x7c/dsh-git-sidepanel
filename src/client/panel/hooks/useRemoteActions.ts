/**
 * Remote management and synchronization: the commit graph header's overflow
 * menu, the lazy remote list, the add/remove/publish forms, and the
 * fetch/pull/push/sync/publish actions. The panel owns the menu and form state;
 * this hook owns only the remote list cache and the asynchronous guards of the
 * publish/remove intents.
 */

import type { Dispatch, SetStateAction } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { makeFailure, toFailure } from '../../data/caller.ts'
import type {
  Failure,
  OkResult,
  RemoteInfo,
  RemotesResult,
  RepositoryStatus,
  RpcCall,
} from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { PanelRefs } from '../menu.ts'
import type { Perform } from './useChangeActions.ts'

/** Kinds of remote form the overflow menu can open. */
export type RemoteDialogKind = 'add' | 'remove' | 'publish'

/** Open remote form and the values it is editing. */
export interface RemoteDialogState {
  /** Which form is open. */
  readonly kind: RemoteDialogKind
  /** New remote name for add; the chosen configured remote for remove/publish. */
  readonly name: string
  /** URL typed into the Add Remote form; empty for the other forms. */
  readonly url: string
}

/** Repository identity a cached remote read belongs to. */
interface RemoteIdentity {
  /** Repository root, or null outside a repository. */
  readonly root: string | null
  /** Session caller the read used. */
  readonly call: RpcCall
}

/**
 * One repository generation. The token increases on every repository or caller
 * change, including A -> B -> A, so an older read of the same root can never
 * become current again.
 */
interface IdentityGeneration {
  /** Identity this token was issued for. */
  readonly identity: RemoteIdentity
  /** Monotonic generation number. */
  readonly token: number
}

/** One remote-list read result, including the failure the intent may report. */
interface RemoteRead {
  /** Configured remotes, or null when the read failed. */
  readonly list: RemoteInfo[] | null
  /** Localized failure when the read failed, otherwise null. */
  readonly failure: Failure | null
}

/** Cached remote list for one identity generation. */
interface RemoteCache {
  /** Generation the cache was read for. */
  readonly token: number
  /** Configured remotes, or null when this generation has no successful read. */
  readonly remotes: RemoteInfo[] | null
  /** Failed read for this generation, or null. */
  readonly failure: Failure | null
}

/** Branch fields a single-remote publish must not cross between click and write. */
interface PublishBranch {
  /** Current branch at click time. */
  readonly branch: string | null
  /** HEAD commit at click time. */
  readonly headOid: string | null
  /** Upstream at click time. */
  readonly upstream: string | null
}

/**
 * Compare the repository identity of a remote read with the current one.
 * @param left - captured identity.
 * @param right - current identity.
 * @returns whether both name the same repository and caller.
 */
function sameIdentity(left: RemoteIdentity, right: RemoteIdentity): boolean {
  return left.root === right.root && left.call === right.call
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

/** Inputs of {@link useRemoteActions}. */
export interface UseRemoteActionsOptions {
  /** Panel RPC caller. */
  readonly call: RpcCall
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Shared panel refs. */
  readonly refs: PanelRefs
  /** Repository summary, or null outside a repository. */
  readonly repo: RepositoryStatus | null
  /** Busy-locked action wrapper. */
  readonly perform: Perform
  /** Record a failure the panel reports through the native Toast. */
  readonly setActionFailure: Dispatch<SetStateAction<Failure | null>>
  /** Whether the panel shows the overflow menu open. */
  readonly menuOpen: boolean
  /** Ask the panel to close the overflow menu. */
  readonly closeMenu: () => void
  /** Open remote form, or null when none is showing. */
  readonly dialog: RemoteDialogState | null
  /** Ask the panel to open a typed remote form. */
  readonly openDialog: (dialog: RemoteDialogState) => void
  /** Ask the panel to close the open remote form. */
  readonly closeDialog: () => void
  /** Ask the panel to replace the open remote form. */
  readonly updateDialog: (update: (dialog: RemoteDialogState) => RemoteDialogState) => void
  /** Clear the idle prompts and the previous action failure for a new action. */
  readonly clearForAction: () => void
  /** Retire the current menu/form/error and return the new intent identity. */
  readonly startIntent: () => symbol
  /** Whether an intent is still the newest one. */
  readonly isCurrentIntent: (intent: symbol) => boolean
  /** Consume an intent once its form or write has been started. */
  readonly finishIntent: (intent: symbol) => void
}

/** Remote menu, remote list and remote form state and handlers. */
export interface RemoteActionsState {
  /** Whether the overflow menu is open. */
  readonly menuOpen: boolean
  /** Configured remotes, or null before the current repository has loaded them. */
  readonly remotes: RemoteInfo[] | null
  /** Whether the remote list is loading for the current repository. */
  readonly remotesLoading: boolean
  /** Failed remote-list read for the current repository. */
  readonly remotesFailure: Failure | null
  /** Open add/remove/publish form, or null. */
  readonly dialog: RemoteDialogState | null
  /** Whether the current branch can start a remote operation. */
  readonly canUseBranch: boolean
  /** Whether the current branch tracks an upstream. */
  readonly hasUpstream: boolean
  /** Close the overflow menu. */
  readonly closeMenu: () => void
  /** Close the open remote form without running Git. */
  readonly closeDialog: () => void
  /** Fetch from every configured remote, even on a detached or unborn HEAD. */
  readonly fetch: () => void
  /** Merge the upstream into the current branch. */
  readonly pull: () => void
  /** Rebase the current branch onto its upstream. */
  readonly pullRebase: () => void
  /** Push the current branch to its upstream. */
  readonly push: () => void
  /** Sync (pull by merging, then push). */
  readonly sync: () => void
  /** Start the publish flow. */
  readonly publish: () => void
  /** Open the Add Remote form. */
  readonly openAddRemote: () => void
  /** Read the remotes, then open the Remove Remote form. */
  readonly openRemoveRemote: () => void
  /** Change the remote name of the open form. */
  readonly setName: (name: string) => void
  /** Change the URL of the open Add Remote form. */
  readonly setUrl: (url: string) => void
  /** Submit the open form. */
  readonly submitDialog: () => void
  /** Read the configured remotes, reusing one in-flight read. */
  readonly loadRemotes: () => Promise<RemoteInfo[] | null>
}

/**
 * Own the remote controls. The panel closes the menu as soon as an action
 * starts, every action runs through the shared busy lock with a graph refresh
 * and a status refresh on failure, and add/remove/publish forms stay open until
 * they succeed. Publish and Remove run as expiring intents: a delayed read may
 * still refresh the cache, but only the newest intent can open a form, report a
 * failure, or start the single-remote publish.
 * @param options - hook inputs.
 * @returns remote state and handlers.
 */
export function useRemoteActions(options: UseRemoteActionsOptions): RemoteActionsState {
  const {
    call,
    t,
    refs,
    repo,
    perform,
    setActionFailure,
    menuOpen,
    closeMenu,
    dialog,
    openDialog,
    closeDialog,
    updateDialog,
    clearForAction,
    startIntent,
    isCurrentIntent,
    finishIntent,
  } = options
  const [cache, setCache] = useState<RemoteCache | null>(null)
  const [pendingToken, setPendingToken] = useState<number | null>(null)
  // The newest repository generation, plus the one in-flight read. Together
  // they keep an older repository read from updating the cache, deduplicate
  // reads of the same generation, and keep A -> B -> A from reviving A's read.
  const generation = useRef<IdentityGeneration>({
    identity: { root: repo === null ? null : repo.root, call },
    token: 0,
  })
  const identity: RemoteIdentity = { root: repo === null ? null : repo.root, call }
  if (!sameIdentity(generation.current.identity, identity)) {
    generation.current = { identity, token: generation.current.token + 1 }
  }
  const identityToken = generation.current.token
  const request = useRef<{
    readonly token: number
    readonly promise: Promise<RemoteRead>
  } | null>(null)
  // Async continuations read the newest repository and panel callbacks instead
  // of the render that started them.
  const repoRef = useRef(repo)
  repoRef.current = repo
  const callRef = useRef(call)
  callRef.current = call
  const asyncCallbacks = useRef({
    isCurrentIntent,
    finishIntent,
    openDialog,
    closeDialog,
    setActionFailure,
  })
  asyncCallbacks.current = {
    isCurrentIntent,
    finishIntent,
    openDialog,
    closeDialog,
    setActionFailure,
  }

  const canUseBranch = repo !== null && repo.detached !== true && repo.unborn !== true
  const hasUpstream = repo?.upstream !== null && repo?.upstream !== undefined

  const readRemotes = useCallback(async (): Promise<RemoteRead> => {
    const token = generation.current.token
    const active = request.current
    if (active !== null && active.token === token) return active.promise
    const entry: { readonly token: number; promise: Promise<RemoteRead> } = {
      token,
      promise: Promise.resolve({ list: null, failure: null }),
    }
    const task = (async (): Promise<RemoteRead> => {
      if (refs.mounted.current) {
        setPendingToken(token)
        // A new attempt owes the reader a fresh inline state; the old failure
        // stays only until this read starts, like the previous hook.
        setCache((previous) =>
          previous !== null && previous.token === token && previous.failure !== null
            ? { ...previous, failure: null }
            : previous,
        )
      }
      try {
        const value: RemotesResult = await callRef.current('remotes')
        const list = Array.isArray(value.remotes) ? value.remotes : []
        if (refs.mounted.current && generation.current.token === token) {
          setCache({ token, remotes: list, failure: null })
        }
        return { list, failure: null }
      } catch (error) {
        const raw = toFailure(error)
        const failure: Failure =
          raw.message === undefined ? { code: 'remotes', message: t('remote.loadFailed') } : raw
        if (refs.mounted.current && generation.current.token === token) {
          setCache((previous) => ({
            token,
            remotes: previous !== null && previous.token === token ? previous.remotes : null,
            failure,
          }))
        }
        return { list: null, failure }
      } finally {
        if (request.current?.promise === entry.promise) request.current = null
        if (refs.mounted.current) {
          setPendingToken((current) => (current === token ? null : current))
        }
      }
    })()
    entry.promise = task
    request.current = entry
    return task
  }, [refs, t])

  const loadRemotes = useCallback(async (): Promise<RemoteInfo[] | null> => {
    const result = await readRemotes()
    return result.list
  }, [readRemotes])

  // Opening the menu is the only implicit read trigger. The repository token is
  // watched too, so a repository change while the menu is open loads the new
  // list instead of leaving it empty until a re-open; a failed read for the
  // same token is not retried by the cache update itself.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only an open edge or repository change may start a read.
  useEffect(() => {
    if (!menuOpen) return
    const token = generation.current.token
    // A cache row with neither a list nor a failure is only the cleared inline
    // state of a read that has not answered yet; it is not a reason to skip.
    const cached =
      cache !== null && cache.token === token && (cache.remotes !== null || cache.failure !== null)
    if (cached) return
    void readRemotes()
  }, [menuOpen, identityToken])

  const currentCache = cache !== null && cache.token === identityToken ? cache : null
  const remotes = currentCache === null ? null : currentCache.remotes
  const remotesFailure = currentCache === null ? null : currentCache.failure
  const remotesLoading = pendingToken === identityToken

  const run = (name: string, operation: () => Promise<OkResult>, notice: string): void => {
    closeMenu()
    clearForAction()
    void perform(name, operation, { graph: true, refreshOnFailure: true, notice })
  }

  const runPublish = (remote: string): void => {
    void perform('publish', () => call('publish', { remote }), {
      graph: true,
      refreshOnFailure: true,
      notice: t('remote.publishDone'),
      after: () => {
        asyncCallbacks.current.closeDialog()
      },
    })
  }

  const fetch = (): void => {
    // Fetching needs neither a branch nor an upstream, so a detached or unborn
    // HEAD can still update the remote-tracking refs.
    if (repo === null || refs.busy.current !== null) return
    run('fetch', () => call('fetch-all-prune'), t('remote.fetchDone'))
  }

  const pull = (): void => {
    if (!canUseBranch || !hasUpstream || refs.busy.current !== null) return
    run('pull', () => call('pull', { rebase: false }), t('remote.pullDone'))
  }

  const pullRebase = (): void => {
    if (!canUseBranch || !hasUpstream || refs.busy.current !== null) return
    run('pull', () => call('pull', { rebase: true }), t('remote.pullRebaseDone'))
  }

  const push = (): void => {
    if (!canUseBranch || !hasUpstream || refs.busy.current !== null) return
    run('push', () => call('push'), t('remote.pushDone'))
  }

  const sync = (): void => {
    if (!canUseBranch || !hasUpstream || refs.busy.current !== null) return
    run('sync', () => call('sync'), t('remote.syncDone'))
  }

  const publish = (): void => {
    if (!canUseBranch || refs.busy.current !== null) return
    const originToken = generation.current.token
    const originBranch = branchSnapshot(repo)
    const intent = startIntent()
    void (async (): Promise<void> => {
      const cached =
        cache !== null && cache.token === generation.current.token ? cache.remotes : null
      const result = cached !== null ? { list: cached, failure: null } : await readRemotes()
      const callbacks = asyncCallbacks.current
      const isActive = (): boolean =>
        refs.mounted.current &&
        callbacks.isCurrentIntent(intent) &&
        generation.current.token === originToken
      if (!isActive()) return
      if (result.list === null) {
        callbacks.finishIntent(intent)
        callbacks.setActionFailure(result.failure ?? makeFailure('remotes', t('remote.loadFailed')))
        return
      }
      const [only] = result.list
      if (result.list.length === 0) {
        callbacks.finishIntent(intent)
        callbacks.setActionFailure(makeFailure('no-remotes', t('remote.noRemotes')))
        return
      }
      if (result.list.length === 1 && only !== undefined) {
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
        callbacks.finishIntent(intent)
        if (!safe) return
        runPublish(only.name)
        return
      }
      const first = result.list[0]
      if (first === undefined) {
        callbacks.finishIntent(intent)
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
        callbacks.finishIntent(intent)
        return
      }
      const preferred = result.list.find((remote) => remote.name === 'origin')?.name ?? first.name
      callbacks.finishIntent(intent)
      callbacks.openDialog({ kind: 'publish', name: preferred, url: '' })
    })()
  }

  const openAddRemote = (): void => {
    if (refs.busy.current !== null) return
    closeMenu()
    clearForAction()
    openDialog({ kind: 'add', name: '', url: '' })
  }

  const openRemoveRemote = (): void => {
    if (refs.busy.current !== null) return
    const originToken = generation.current.token
    const intent = startIntent()
    void (async (): Promise<void> => {
      // Read the list again: a remote may have been configured elsewhere since
      // the menu opened, and Remove must only offer a configured remote.
      const result = await readRemotes()
      const callbacks = asyncCallbacks.current
      const isActive =
        refs.mounted.current &&
        callbacks.isCurrentIntent(intent) &&
        generation.current.token === originToken
      if (!isActive) return
      if (result.list === null) {
        callbacks.finishIntent(intent)
        callbacks.setActionFailure(result.failure ?? makeFailure('remotes', t('remote.loadFailed')))
        return
      }
      const first = result.list[0]
      if (first === undefined) {
        callbacks.finishIntent(intent)
        callbacks.setActionFailure(makeFailure('no-remotes', t('remote.noRemotes')))
        return
      }
      // Remove works without a branch, but it must not open over a write.
      if (refs.busy.current !== null) {
        callbacks.finishIntent(intent)
        return
      }
      callbacks.finishIntent(intent)
      callbacks.openDialog({ kind: 'remove', name: first.name, url: '' })
    })()
  }

  const setName = (name: string): void => {
    updateDialog((current) => ({ ...current, name }))
  }

  const setUrl = (url: string): void => {
    updateDialog((current) => ({ ...current, url }))
  }

  const runAddRemote = (name: string, url: string): void => {
    void perform('add-remote', () => call('add-remote', { name, url }), {
      graph: true,
      refreshOnFailure: true,
      notice: t('remote.addDone', { name }),
      after: async () => {
        asyncCallbacks.current.closeDialog()
        await loadRemotes()
      },
    })
  }

  const runRemoveRemote = (name: string): void => {
    void perform(
      'remove-remote',
      async (): Promise<OkResult> => {
        try {
          return await call('remove-remote', { name })
        } catch (error) {
          // The form stays open with its values, but the list it offers must
          // match the repository after a refusal.
          await loadRemotes()
          throw error
        }
      },
      {
        graph: true,
        refreshOnFailure: true,
        notice: t('remote.removeDone', { name }),
        after: async () => {
          asyncCallbacks.current.closeDialog()
          await loadRemotes()
        },
      },
    )
  }

  const submitDialog = (): void => {
    const current = dialog
    if (current === null || refs.busy.current !== null) return
    if (current.kind === 'publish') {
      if (current.name === '') return
      runPublish(current.name)
      return
    }
    if (current.kind === 'add') {
      const name = current.name.trim()
      const url = current.url.trim()
      if (name === '' || url === '') return
      runAddRemote(name, url)
      return
    }
    if (current.name === '') return
    runRemoveRemote(current.name)
  }

  return {
    menuOpen,
    remotes,
    remotesLoading,
    remotesFailure,
    dialog,
    canUseBranch,
    hasUpstream,
    closeMenu,
    closeDialog,
    fetch,
    pull,
    pullRebase,
    push,
    sync,
    publish,
    openAddRemote,
    openRemoveRemote,
    setName,
    setUrl,
    submitDialog,
    loadRemotes,
  }
}
