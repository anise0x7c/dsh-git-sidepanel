/**
 * Remote management and synchronization: the commit graph header's overflow
 * menu, the remote list cache, the add/remove/publish forms, and the
 * fetch/pull/push/sync commands. The panel owns the menu and form state; the
 * list cache, the read-then-act intents and the shared command table own the
 * rest.
 */

import type { Dispatch, SetStateAction } from 'react'
import type {
  Failure,
  RemoteInfo,
  RepositoryCall,
  RepositoryStatus,
  SessionCall,
} from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { CommandContext, CommandSurface } from '../commands/context.ts'
import { REMOTE_COMMANDS } from '../commands/remote.ts'
import { runCommand } from '../commands/run.ts'
import type { PanelRefs } from '../menu.ts'
import type { RemoteDialogState } from '../remote-dialog.ts'
import type { Perform } from './useChangeActions.ts'
import { useRemoteForm } from './useRemoteForm.ts'
import { useRemoteIntents } from './useRemoteIntents.ts'
import { useRemoteList } from './useRemoteList.ts'

export type { RemoteDialogKind, RemoteDialogState } from '../remote-dialog.ts'

/** Inputs of {@link useRemoteActions}. */
export interface UseRemoteActionsOptions {
  /** Panel RPC caller. */
  readonly call: RepositoryCall
  /** Session-addressed RPC caller for command contexts. */
  readonly sessionCall: SessionCall
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Shared panel refs. */
  readonly refs: PanelRefs
  /** Repository summary, or null outside a repository. */
  readonly repo: RepositoryStatus | null
  /** Selected repository identity. */
  readonly repoId: string | null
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
 * they succeed.
 * @param options - hook inputs.
 * @returns remote state and handlers.
 */
export function useRemoteActions(options: UseRemoteActionsOptions): RemoteActionsState {
  const {
    call,
    sessionCall,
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
  const list = useRemoteList({ call, refs, t, repo, repoId: options.repoId, menuOpen })
  const intents = useRemoteIntents({
    call,
    t,
    refs,
    repo,
    perform,
    remotes: list.remotes,
    readRemotes: list.readRemotes,
    generation: list.generation,
    startIntent,
    isCurrentIntent,
    finishIntent,
    setActionFailure,
    openDialog,
    closeDialog,
  })
  const form = useRemoteForm({
    call,
    t,
    refs,
    perform,
    dialog,
    closeDialog,
    updateDialog,
    loadRemotes: list.loadRemotes,
    runPublish: intents.runPublish,
  })

  const canUseBranch = repo !== null && repo.detached !== true && repo.unborn !== true
  const hasUpstream = repo?.upstream !== null && repo?.upstream !== undefined

  const context: CommandContext = { call, sessionCall, t, repo, refs }
  const surface: CommandSurface = {
    prepare: () => {
      closeMenu()
      clearForAction()
    },
    perform,
  }

  const openAddRemote = (): void => {
    if (refs.busy.current !== null) return
    closeMenu()
    clearForAction()
    openDialog({ kind: 'add', name: '', url: '' })
  }

  return {
    menuOpen,
    remotes: list.remotes,
    remotesLoading: list.remotesLoading,
    remotesFailure: list.remotesFailure,
    dialog,
    canUseBranch,
    hasUpstream,
    closeMenu,
    closeDialog,
    fetch: () => {
      runCommand(REMOTE_COMMANDS.fetchAllPrune, context, surface, undefined)
    },
    pull: () => {
      runCommand(REMOTE_COMMANDS.pull, context, surface, undefined)
    },
    pullRebase: () => {
      runCommand(REMOTE_COMMANDS.pullRebase, context, surface, undefined)
    },
    push: () => {
      runCommand(REMOTE_COMMANDS.push, context, surface, undefined)
    },
    sync: () => {
      runCommand(REMOTE_COMMANDS.sync, context, surface, undefined)
    },
    publish: intents.publish,
    openAddRemote,
    openRemoveRemote: intents.openRemoveRemote,
    setName: form.setName,
    setUrl: form.setUrl,
    submitDialog: form.submitDialog,
    loadRemotes: list.loadRemotes,
  }
}
