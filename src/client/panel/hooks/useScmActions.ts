/**
 * Source Control menu state and commands.
 *
 * The toolbar is presentational, so GitPanel calls this hook once and hands the
 * returned state to `ScmToolbar` and to the SCM prompt. The hook owns the five
 * lazy lists (local and remote branches, tags, stashes and remotes), every menu
 * command and the forms the prompt renders. Reads are guarded by a repository
 * generation and a per-open request id, so a late answer can never replace a
 * newer repository's lists, and one failed read leaves the other submenus
 * usable. The menu still renders rows while a list loads or fails.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { toFailure } from '../../data/caller.ts'
import type {
  BranchInfo,
  ChangeSort,
  ChangeView,
  Failure,
  RemoteBranchInfo,
  RemoteInfo,
  RepositoryStatus,
  RpcCall,
  StashEntry,
} from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { CommitMode } from '../commit-mode.ts'
import type { ConfirmState } from '../confirm.ts'
import type { PanelRefs } from '../menu.ts'
import type { ScmDialogState } from '../scm-dialog.ts'
import { cloneFolderName } from '../scm-dialog.ts'
import type { Perform } from './useChangeActions.ts'
import type { CommitMenuActionsState } from './useCommitMenuActions.ts'
import type { RemoteActionsState } from './useRemoteActions.ts'

/** Newest stash selector, used by the latest-stash rows and their notices. */
const LATEST_STASH = 'stash@{0}'

/** One lazy list of the Source Control menu. */
export interface ScmListState<Item> {
  /** Rows read for the current repository generation, or the previous rows. */
  readonly items: readonly Item[]
  /** A read is in flight. */
  readonly loading: boolean
  /** A read has completed for this generation, successfully or not. */
  readonly loaded: boolean
  /** Failed read, or null. */
  readonly failure: Failure | null
}

/** The five lists the menu renders behind its disclosures. */
export interface ScmMenuData {
  /** Local branches. */
  readonly branches: ScmListState<BranchInfo>
  /** Remote-tracking branches. */
  readonly remoteBranches: ScmListState<RemoteBranchInfo>
  /** Tag names. */
  readonly tags: ScmListState<string>
  /** Stash entries, newest first. */
  readonly stashes: ScmListState<StashEntry>
  /** Configured remotes. */
  readonly remotes: ScmListState<RemoteInfo>
}

/** One empty list, shared by the initial state. */
const EMPTY_LIST: ScmListState<never> = {
  items: [],
  loading: false,
  loaded: false,
  failure: null,
}

/** State used before any list has been read. */
export const EMPTY_SCM_MENU_DATA: ScmMenuData = {
  branches: EMPTY_LIST,
  remoteBranches: EMPTY_LIST,
  tags: EMPTY_LIST,
  stashes: EMPTY_LIST,
  remotes: EMPTY_LIST,
}

/** Mark one list as loading, keeping its rows until the answer lands. */
function startList<Item>(list: ScmListState<Item>): ScmListState<Item> {
  return { ...list, loading: true, failure: null }
}

/** Mark one list as freshly loaded. */
function loadedList<Item>(items: readonly Item[]): ScmListState<Item> {
  return { items, loading: false, loaded: true, failure: null }
}

/** Mark one list as loaded but failed. */
function failedList<Item>(list: ScmListState<Item>, failure: Failure): ScmListState<Item> {
  return { ...list, loading: false, loaded: true, failure }
}

/** Repository identity a lazy read belongs to. */
interface RepositoryIdentity {
  /** Repository root, or null outside a repository. */
  readonly root: string | null
  /** Session caller the read used. */
  readonly call: RpcCall
}

/** Remote commands the SCM menu borrows from the remote action hook. */
export type ScmRemoteActions = Pick<
  RemoteActionsState,
  'publish' | 'openAddRemote' | 'openRemoveRemote'
>

/** Reference commands the SCM menu borrows from the commit-menu action hook. */
export type ScmReferenceActions = Pick<
  CommitMenuActionsState,
  'createBranch' | 'createTag' | 'deleteBranch'
>

/** Inputs of {@link useScmActions}. */
export interface UseScmActionsOptions {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Panel RPC caller. */
  readonly call: RpcCall
  /** Shared panel refs; `busy` guards every write and `mounted` guards reads. */
  readonly refs: PanelRefs
  /** Repository summary, or null outside a repository. */
  readonly repo: RepositoryStatus | null
  /** Whether the toolbar menu is open. Opening is the lazy-read trigger. */
  readonly open: boolean
  /** Ask the panel to open or close the toolbar menu. */
  readonly onOpenChange: (open: boolean) => void
  /** Busy-locked action wrapper. */
  readonly perform: Perform
  /** Run one commit variant through the panel's confirm/refresh wrapper. */
  readonly requestCommit: (mode: CommitMode) => void
  /** Ask the panel to show a confirmation. */
  readonly setConfirm: (confirm: ConfirmState) => void
  /** Discard cached reference lists after a menu write (the branch picker). */
  readonly onReferencesChanged?: () => void
  /** Stage every unstaged change, through the panel's existing action. */
  readonly stageAll: () => void
  /** Unstage every staged change, through the panel's existing action. */
  readonly unstageAll: () => void
  /** Ask before discarding every unstaged change. */
  readonly discardAll: () => void
  /** Open the output card. */
  readonly onShowOutput: () => void
  /** Open the details card for one stash commit. */
  readonly onShowStash: (entry: StashEntry) => void
  /** Switch every change group to one file view. */
  readonly onView: (view: ChangeView) => void
  /** Change the change-list order. */
  readonly onSort: (sort: ChangeSort) => void
  /** Remote commands owned by `useRemoteActions`. */
  readonly remote: ScmRemoteActions
  /** Reference commands owned by `useCommitMenuActions`. */
  readonly reference: ScmReferenceActions
  /** Open SCM form, or null. */
  readonly dialog: ScmDialogState | null
  /** Ask the panel to open an SCM form. */
  readonly openDialog: (dialog: ScmDialogState) => void
  /** Ask the panel to close the SCM form without running Git. */
  readonly closeDialog: () => void
  /** Ask the panel to replace the open SCM form. */
  readonly updateDialog: (update: (dialog: ScmDialogState) => ScmDialogState) => void
}

/** The prompt-layer subset of {@link ScmActionsState}. */
export type ScmPromptModel = Pick<
  ScmActionsState,
  | 'dialog'
  | 'closeDialog'
  | 'submitDialog'
  | 'setCloneUrl'
  | 'setClonePath'
  | 'setName'
  | 'setTag'
  | 'setRef'
>

/** State and commands the toolbar renders. */
export interface ScmActionsState {
  /** Lazy lists, loading flags and failures per submenu. */
  readonly data: ScmMenuData
  /** Re-read every list; failed submenus offer this through their note. */
  readonly reload: () => void
  /** Open form, or null. */
  readonly dialog: ScmDialogState | null
  /** Close the open form without running Git. */
  readonly closeDialog: () => void
  /** Submit the open form through the shared busy lock. */
  readonly submitDialog: () => void
  /** Edit the clone URL; an untouched folder follows its suggested name. */
  readonly setCloneUrl: (url: string) => void
  /** Edit the clone folder and stop following the URL. */
  readonly setClonePath: (path: string) => void
  /** Edit the create-branch-from or rename-branch name. */
  readonly setName: (name: string) => void
  /** Edit the tag of the Delete Remote Tag form. */
  readonly setTag: (tag: string) => void
  /** Edit the ref of the Checkout Commit form. */
  readonly setRef: (ref: string) => void
  /** Select one file view and close the menu. */
  readonly chooseView: (view: ChangeView) => void
  /** Select one sort order and close the menu. */
  readonly chooseSort: (sort: ChangeSort) => void
  /** Pull the upstream into the current branch. */
  readonly pull: () => void
  /** Push the current branch to its upstream. */
  readonly push: () => void
  /** Fetch from every configured remote. */
  readonly fetch: () => void
  /** Fetch and prune stale remote-tracking refs. */
  readonly fetchPrune: () => void
  /** Fetch from all remotes. */
  readonly fetchAll: () => void
  /** Open the clone form. */
  readonly clone: () => void
  /** Check out one local branch. */
  readonly checkout: (branch: string) => void
  /** Check out a local branch tracking one remote branch. */
  readonly checkoutRemote: (branch: RemoteBranchInfo) => void
  /** Check out any ref, leaving a detached HEAD when it is not a local branch. */
  readonly checkoutRef: (ref: string) => void
  /** Open the form that checks out a typed branch, tag or commit. */
  readonly checkoutCommit: () => void
  /** Run one commit variant. */
  readonly commit: (mode: CommitMode) => void
  /** Ask before undoing the last commit. */
  readonly undoCommit: () => void
  /** Abort the in-progress rebase. */
  readonly abortRebase: () => void
  /** Stage every unstaged change. */
  readonly stageAllChanges: () => void
  /** Unstage every staged change. */
  readonly unstageAllChanges: () => void
  /** Ask before discarding every unstaged change. */
  readonly discardAllChanges: () => void
  /** Pull by merging and then push. */
  readonly sync: () => void
  /** Rebase the current branch onto its upstream. */
  readonly pullRebase: () => void
  /** Pull one remote branch. */
  readonly pullFrom: (branch: RemoteBranchInfo) => void
  /** Push the current branch to one configured remote. */
  readonly pushTo: (remote: string) => void
  /** Merge one reference into the current branch. */
  readonly merge: (ref: string) => void
  /** Rebase the current branch onto one reference. */
  readonly rebase: (ref: string) => void
  /** Create a branch at HEAD and check it out. */
  readonly createBranch: () => void
  /** Open the Create Branch from form for one source ref. */
  readonly createBranchFrom: (source: string) => void
  /** Open the Rename Branch form. */
  readonly renameBranch: () => void
  /** Ask before deleting one local branch. */
  readonly deleteBranch: (branch: string) => void
  /** Ask before deleting one remote branch. */
  readonly deleteRemoteBranch: (branch: RemoteBranchInfo) => void
  /** Start the publish flow. */
  readonly publish: () => void
  /** Open the Add Remote form. */
  readonly addRemote: () => void
  /** Read the remotes and open the Remove Remote form. */
  readonly removeRemote: () => void
  /** Stash the working changes. */
  readonly stash: () => void
  /** Stash the working changes, including untracked files. */
  readonly stashUntracked: () => void
  /** Stash only the staged changes. */
  readonly stashStaged: () => void
  /** Apply the newest stash. */
  readonly applyLatestStash: () => void
  /** Apply one stash. */
  readonly applyStash: (ref: string) => void
  /** Pop the newest stash. */
  readonly popLatestStash: () => void
  /** Pop one stash. */
  readonly popStash: (ref: string) => void
  /** Ask before dropping one stash. */
  readonly dropStash: (ref: string) => void
  /** Ask before dropping every stash. */
  readonly dropAllStashes: () => void
  /** Show one stash commit in the details card. */
  readonly viewStash: (entry: StashEntry) => void
  /** Open the Create Tag form at HEAD. */
  readonly createTag: () => void
  /** Ask before deleting one local tag. */
  readonly deleteTag: (tag: string) => void
  /** Open the Delete Remote Tag form for one remote. */
  readonly deleteRemoteTag: (remote: string) => void
  /** Push every tag. */
  readonly pushTags: () => void
  /** Open the Git output card. */
  readonly showOutput: () => void
}

/**
 * Own the Source Control menu's lists, commands and forms.
 *
 * Every command closes the menu before it starts (a form prompt closes it and
 * then opens), guards the shared busy lock again, and reports success through
 * the same `perform` wrapper as the inline controls.
 * @param options - panel wiring, repository summary and the borrowed commands.
 * @returns lists, form bindings and every menu command.
 */
export function useScmActions(options: UseScmActionsOptions): ScmActionsState {
  const {
    t,
    call,
    refs,
    repo,
    open,
    onOpenChange,
    perform,
    requestCommit,
    setConfirm,
    onReferencesChanged,
    stageAll,
    unstageAll,
    discardAll,
    onShowOutput,
    onShowStash,
    onView,
    onSort,
    remote,
    reference,
    dialog,
    openDialog,
    closeDialog,
    updateDialog,
  } = options
  const [data, setData] = useState<ScmMenuData>(EMPTY_SCM_MENU_DATA)
  // The clone folder follows the URL until the user edits the folder itself.
  const pathEdited = useRef(false)
  // Repository generation: a read started for A must never fill B, including A
  // -> B -> A, because the token only ever increases.
  const generation = useRef<{ identity: RepositoryIdentity; token: number }>({
    identity: { root: repo === null ? null : repo.root, call },
    token: 0,
  })
  const identity: RepositoryIdentity = { root: repo === null ? null : repo.root, call }
  if (
    generation.current.identity.root !== identity.root ||
    generation.current.identity.call !== identity.call
  ) {
    generation.current = { identity, token: generation.current.token + 1 }
  }
  const identityToken = generation.current.token
  // Only the newest open/refresh may write; an older parallel read is dropped.
  const request = useRef(0)

  const reload = useCallback((): void => {
    const id = request.current + 1
    request.current = id
    const token = generation.current.token
    const alive = (): boolean =>
      refs.mounted.current && request.current === id && generation.current.token === token
    setData((current) => ({
      branches: startList(current.branches),
      remoteBranches: startList(current.remoteBranches),
      tags: startList(current.tags),
      stashes: startList(current.stashes),
      remotes: startList(current.remotes),
    }))

    const readBranches = async (): Promise<void> => {
      try {
        const value = await call('branches')
        if (!alive()) return
        // The test harness answers unknown operations with `{ ok: true }`, so a
        // missing array reads as an empty list instead of throwing.
        const branches = Array.isArray(value?.branches) ? value.branches : []
        const remoteBranches = Array.isArray(value?.remoteBranches) ? value.remoteBranches : []
        setData((current) => ({
          ...current,
          branches: loadedList(branches),
          remoteBranches: loadedList(remoteBranches),
        }))
      } catch (error) {
        if (!alive()) return
        const failure = toFailure(error)
        setData((current) => ({
          ...current,
          branches: failedList(current.branches, failure),
          remoteBranches: failedList(current.remoteBranches, failure),
        }))
      }
    }

    const readTags = async (): Promise<void> => {
      try {
        const value = await call('tags')
        if (!alive()) return
        const tags = Array.isArray(value?.tags) ? value.tags : []
        setData((current) => ({ ...current, tags: loadedList(tags) }))
      } catch (error) {
        if (!alive()) return
        setData((current) => ({ ...current, tags: failedList(current.tags, toFailure(error)) }))
      }
    }

    const readStashes = async (): Promise<void> => {
      try {
        const value = await call('stashes')
        if (!alive()) return
        const stashes = Array.isArray(value?.stashes) ? value.stashes : []
        setData((current) => ({ ...current, stashes: loadedList(stashes) }))
      } catch (error) {
        if (!alive()) return
        setData((current) => ({
          ...current,
          stashes: failedList(current.stashes, toFailure(error)),
        }))
      }
    }

    const readRemotes = async (): Promise<void> => {
      try {
        const value = await call('remotes')
        if (!alive()) return
        const remotes = Array.isArray(value?.remotes) ? value.remotes : []
        setData((current) => ({ ...current, remotes: loadedList(remotes) }))
      } catch (error) {
        if (!alive()) return
        setData((current) => ({
          ...current,
          remotes: failedList(current.remotes, toFailure(error)),
        }))
      }
    }

    void readBranches()
    void readTags()
    void readStashes()
    void readRemotes()
  }, [call, refs])

  // Opening the menu, or moving to another repository while it is open, starts
  // a fresh read round. The generation token in the deps catches A -> B -> A.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the open edge and the repository identity may start reads.
  useEffect(() => {
    if (!open) return
    reload()
  }, [open, identityToken])

  // Leaving the clone form re-arms the URL-to-folder suggestion for next time.
  const dialogKind = dialog === null ? null : dialog.kind
  useEffect(() => {
    if (dialogKind !== 'clone') pathEdited.current = false
  }, [dialogKind])

  const close = (): void => {
    onOpenChange(false)
  }
  const idle = (): boolean => refs.busy.current === null
  const hasRepo = (): boolean => repo !== null
  const usableBranch = (): boolean =>
    repo !== null && repo.detached !== true && repo.unborn !== true
  // Reference writes clear the branch picker's lazy cache as well; every menu
  // write uses this wrapper, so a fetch that changes nothing only costs one
  // later read.
  const run: Perform = (name, operation, actionOptions) =>
    perform(name, operation, {
      ...actionOptions,
      after: async (result) => {
        await actionOptions?.after?.(result)
        onReferencesChanged?.()
      },
    })

  const chooseView = (view: ChangeView): void => {
    close()
    onView(view)
  }

  const chooseSort = (sort: ChangeSort): void => {
    close()
    onSort(sort)
  }

  const pull = (): void => {
    if (!idle() || repo === null || repo.unborn === true || repo.detached === true) return
    if (repo.upstream === null || repo.upstream === undefined) return
    close()
    void run('pull', () => call('pull', { rebase: false }), {
      graph: true,
      refreshOnFailure: true,
      notice: t('remote.pullDone'),
    })
  }

  const pullRebase = (): void => {
    if (!idle() || repo === null || repo.unborn === true || repo.detached === true) return
    if (repo.upstream === null || repo.upstream === undefined) return
    close()
    void run('pull', () => call('pull', { rebase: true }), {
      graph: true,
      refreshOnFailure: true,
      notice: t('remote.pullRebaseDone'),
    })
  }

  const push = (): void => {
    if (!idle() || repo === null || repo.unborn === true || repo.detached === true) return
    if (repo.upstream === null || repo.upstream === undefined) return
    close()
    void run('push', () => call('push'), {
      graph: true,
      refreshOnFailure: true,
      notice: t('remote.pushDone'),
    })
  }

  const sync = (): void => {
    if (!idle() || repo === null || repo.unborn === true || repo.detached === true) return
    if (repo.upstream === null || repo.upstream === undefined) return
    close()
    void run('sync', () => call('sync'), {
      graph: true,
      refreshOnFailure: true,
      notice: t('remote.syncDone'),
    })
  }

  const fetch = (): void => {
    if (!idle() || !hasRepo()) return
    close()
    void run('fetch', () => call('fetch'), {
      graph: true,
      refreshOnFailure: true,
      notice: t('scm.fetched'),
    })
  }

  const fetchPrune = (): void => {
    if (!idle() || !hasRepo()) return
    close()
    void run('fetch-prune', () => call('fetch-prune'), {
      graph: true,
      refreshOnFailure: true,
      notice: t('scm.fetchedPrune'),
    })
  }

  const fetchAll = (): void => {
    if (!idle() || !hasRepo()) return
    close()
    void run('fetch-all', () => call('fetch-all'), {
      graph: true,
      refreshOnFailure: true,
      notice: t('scm.fetchedAll'),
    })
  }

  const clone = (): void => {
    if (!idle()) return
    close()
    openDialog({ kind: 'clone', url: '', path: '' })
  }

  const checkout = (branch: string): void => {
    // A detached HEAD can still switch back to a local branch, so checkout only
    // needs a repository rather than a usable current checkout.
    if (!idle() || !hasRepo()) return
    close()
    void run('checkout', () => call('checkout', { branch }), {
      graph: true,
      notice: t('scm.checkoutDone', { name: branch }),
    })
  }

  const checkoutRemote = (branch: RemoteBranchInfo): void => {
    if (!idle() || !hasRepo()) return
    close()
    void run('checkout-remote', () => call('checkout-remote', branch), {
      graph: true,
      notice: t('scm.checkoutDone', { name: branch.name }),
    })
  }

  const checkoutRef = (ref: string): void => {
    if (!idle() || !hasRepo()) return
    close()
    void run('checkout-ref', () => call('checkout-ref', { ref }), {
      graph: true,
      notice: t('scm.checkoutDetachedDone', { ref }),
    })
  }

  const checkoutCommit = (): void => {
    if (!idle() || !hasRepo()) return
    close()
    openDialog({ kind: 'checkoutRef', ref: '' })
  }

  const commit = (mode: CommitMode): void => {
    close()
    requestCommit(mode)
  }

  const undoCommit = (): void => {
    if (!idle() || repo === null || repo.headOid === null) return
    close()
    setConfirm({ kind: 'undoCommit' })
  }

  const abortRebase = (): void => {
    if (!idle() || repo === null || repo.state !== 'rebase') return
    close()
    void run('rebase-abort', () => call('rebase-abort'), {
      graph: true,
      notice: t('commit.abortRebaseDone'),
    })
  }

  const stageAllChanges = (): void => {
    close()
    stageAll()
  }

  const unstageAllChanges = (): void => {
    close()
    unstageAll()
  }

  const discardAllChanges = (): void => {
    close()
    discardAll()
  }

  const pullFrom = (branch: RemoteBranchInfo): void => {
    if (!idle() || !usableBranch()) return
    close()
    void run(
      'pull-from',
      () => call('pull-from', { remote: branch.remote, branch: branch.branch }),
      {
        graph: true,
        refreshOnFailure: true,
        notice: t('scm.pulledFrom', { ref: branch.name }),
      },
    )
  }

  const pushTo = (name: string): void => {
    if (!idle() || !usableBranch()) return
    close()
    void run('push-to', () => call('push-to', { remote: name }), {
      graph: true,
      refreshOnFailure: true,
      notice: t('scm.pushedTo', { remote: name }),
    })
  }

  const merge = (ref: string): void => {
    if (!idle() || !usableBranch()) return
    close()
    void run('merge', () => call('merge', { ref }), {
      graph: true,
      refreshOnFailure: true,
      notice: t('scm.merged', { ref }),
    })
  }

  const rebase = (ref: string): void => {
    if (!idle() || !usableBranch()) return
    close()
    void run('rebase', () => call('rebase', { ref }), {
      graph: true,
      refreshOnFailure: true,
      notice: t('scm.rebased', { ref }),
    })
  }

  const createBranch = (): void => {
    if (!idle() || repo === null || repo.unborn === true || repo.headOid === null) return
    close()
    reference.createBranch(repo.headOid)
  }

  const createBranchFrom = (source: string): void => {
    if (!idle() || repo === null) return
    close()
    openDialog({ kind: 'createBranchFrom', source, name: '' })
  }

  const renameBranch = (): void => {
    if (!idle() || repo === null || repo.branch === null) return
    close()
    openDialog({ kind: 'renameBranch', branch: repo.branch, name: '' })
  }

  const deleteBranch = (branch: string): void => {
    if (!idle() || !hasRepo()) return
    close()
    reference.deleteBranch(branch)
  }

  const deleteRemoteBranch = (branch: RemoteBranchInfo): void => {
    if (!idle() || !hasRepo()) return
    close()
    setConfirm({ kind: 'deleteRemoteBranch', remote: branch.remote, branch: branch.branch })
  }

  const publish = (): void => {
    if (!idle() || !usableBranch()) return
    close()
    remote.publish()
  }

  const addRemote = (): void => {
    if (!idle() || !hasRepo()) return
    close()
    remote.openAddRemote()
  }

  const removeRemote = (): void => {
    if (!idle() || !hasRepo()) return
    close()
    remote.openRemoveRemote()
  }

  const stash = (): void => {
    if (!idle() || !hasRepo()) return
    close()
    void run('stash', () => call('stash'), {
      graph: true,
      notice: t('stash.done'),
    })
  }

  const stashUntracked = (): void => {
    if (!idle() || !hasRepo()) return
    close()
    void run('stash', () => call('stash', { includeUntracked: true }), {
      graph: true,
      notice: t('stash.doneUntracked'),
    })
  }

  const stashStaged = (): void => {
    if (!idle() || !hasRepo()) return
    close()
    void run('stash', () => call('stash', { staged: true }), {
      graph: true,
      notice: t('stash.doneStaged'),
    })
  }

  const applyLatestStash = (): void => {
    if (!idle() || !hasRepo()) return
    close()
    void run('stash-apply', () => call('stash-apply'), {
      graph: true,
      notice: t('stash.applied', { ref: LATEST_STASH }),
    })
  }

  const applyStash = (ref: string): void => {
    if (!idle() || !hasRepo()) return
    close()
    void run('stash-apply', () => call('stash-apply', { ref }), {
      graph: true,
      notice: t('stash.applied', { ref }),
    })
  }

  const popLatestStash = (): void => {
    if (!idle() || !hasRepo()) return
    close()
    void run('stash-pop', () => call('stash-pop'), {
      graph: true,
      notice: t('stash.popped', { ref: LATEST_STASH }),
    })
  }

  const popStash = (ref: string): void => {
    if (!idle() || !hasRepo()) return
    close()
    void run('stash-pop', () => call('stash-pop', { ref }), {
      graph: true,
      notice: t('stash.popped', { ref }),
    })
  }

  const dropStash = (ref: string): void => {
    if (!idle() || !hasRepo()) return
    close()
    setConfirm({ kind: 'dropStash', ref })
  }

  const dropAllStashes = (): void => {
    if (!idle() || !hasRepo()) return
    const count = data.stashes.items.length
    if (count === 0) return
    close()
    setConfirm({ kind: 'dropAllStashes', count })
  }

  const viewStash = (entry: StashEntry): void => {
    close()
    onShowStash(entry)
  }

  const createTag = (): void => {
    if (!idle() || repo === null || repo.unborn === true || repo.headOid === null) return
    close()
    reference.createTag(repo.headOid)
  }

  const deleteTag = (tag: string): void => {
    if (!idle() || !hasRepo()) return
    close()
    setConfirm({ kind: 'deleteTag', tag })
  }

  const deleteRemoteTag = (name: string): void => {
    if (!idle() || !hasRepo()) return
    close()
    openDialog({ kind: 'deleteRemoteTag', remote: name, tag: '' })
  }

  const pushTags = (): void => {
    if (!idle() || !hasRepo()) return
    close()
    void run('push-tags', () => call('push-tags'), {
      graph: true,
      refreshOnFailure: true,
      notice: t('scm.pushedTags'),
    })
  }

  const showOutput = (): void => {
    close()
    onShowOutput()
  }

  const setCloneUrl = (url: string): void => {
    updateDialog((current) => {
      if (current.kind !== 'clone') return current
      return pathEdited.current
        ? { ...current, url }
        : { ...current, url, path: cloneFolderName(url) }
    })
  }

  const setClonePath = (path: string): void => {
    pathEdited.current = true
    updateDialog((current) => (current.kind === 'clone' ? { ...current, path } : current))
  }

  const setName = (name: string): void => {
    updateDialog((current) => {
      if (current.kind !== 'createBranchFrom' && current.kind !== 'renameBranch') return current
      return { ...current, name }
    })
  }

  const setTag = (tag: string): void => {
    updateDialog((current) => (current.kind === 'deleteRemoteTag' ? { ...current, tag } : current))
  }

  const setRef = (ref: string): void => {
    updateDialog((current) => (current.kind === 'checkoutRef' ? { ...current, ref } : current))
  }

  const submitDialog = (): void => {
    if (dialog === null || !idle()) return
    if (dialog.kind === 'clone') {
      const url = dialog.url.trim()
      const path = dialog.path.trim()
      if (url === '' || path === '') return
      void run('clone', () => call('clone', { url, path }), {
        notice: t('scm.cloneDone', { path }),
        after: () => closeDialog(),
      })
      return
    }
    if (dialog.kind === 'checkoutRef') {
      const ref = dialog.ref.trim()
      if (ref === '') return
      void run('checkout-ref', () => call('checkout-ref', { ref }), {
        graph: true,
        notice: t('scm.checkoutDone', { name: ref }),
        after: () => closeDialog(),
      })
      return
    }
    if (dialog.kind === 'createBranchFrom') {
      const name = dialog.name.trim()
      if (name === '') return
      void run(
        'createBranchFrom',
        () => call('create-branch-from', { source: dialog.source, name }),
        {
          graph: true,
          notice: t('menu.branchCreated', { name }),
          after: () => closeDialog(),
        },
      )
      return
    }
    if (dialog.kind === 'renameBranch') {
      const name = dialog.name.trim()
      if (name === '') return
      void run('renameBranch', () => call('rename-branch', { name }), {
        graph: true,
        notice: t('scm.renamedBranch', { name }),
        after: () => closeDialog(),
      })
      return
    }
    const tag = dialog.tag.trim()
    if (tag === '') return
    void run('deleteRemoteTag', () => call('delete-remote-tag', { remote: dialog.remote, tag }), {
      graph: true,
      notice: t('scm.deletedRemoteTag', { name: tag, remote: dialog.remote }),
      after: () => closeDialog(),
    })
  }

  return {
    data,
    reload,
    dialog,
    closeDialog,
    submitDialog,
    setCloneUrl,
    setClonePath,
    setName,
    setTag,
    setRef,
    chooseView,
    chooseSort,
    pull,
    push,
    fetch,
    fetchPrune,
    fetchAll,
    clone,
    checkout,
    checkoutRemote,
    checkoutRef,
    checkoutCommit,
    commit,
    undoCommit,
    abortRebase,
    stageAllChanges,
    unstageAllChanges,
    discardAllChanges,
    sync,
    pullRebase,
    pullFrom,
    pushTo,
    merge,
    rebase,
    createBranch,
    createBranchFrom,
    renameBranch,
    deleteBranch,
    deleteRemoteBranch,
    publish,
    addRemote,
    removeRemote,
    stash,
    stashUntracked,
    stashStaged,
    applyLatestStash,
    applyStash,
    popLatestStash,
    popStash,
    dropStash,
    dropAllStashes,
    viewStash,
    createTag,
    deleteTag,
    deleteRemoteTag,
    pushTags,
    showOutput,
  }
}
