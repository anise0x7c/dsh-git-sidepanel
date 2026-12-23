/**
 * Remote management and synchronization controls: the graph header's remote
 * commands and overflow-menu state, the remote list cache selectors and the
 * add/remove/publish forms.
 *
 * Remote list state, read lifecycles, busy guards, form validation, completion
 * and refresh order live in the pure model and effect runtimes. This hook
 * selects state, dispatches model intents and keeps the browser-only focus
 * origin contract for the remote form.
 */

import { useLayoutEffect, useRef } from 'react'
import type { Failure, RemoteInfo } from '../../types/domain.ts'
import { type FocusTarget, resolveFocusOrigin, restoreFocus } from '../focus-origin.ts'
import type { PanelRefs } from '../menu.ts'
import type { PanelPrompt } from '../panel-model.ts'
import { selectCurrentRepo, selectRemote, selectSurfaces } from '../panel-model.ts'
import type { PanelRuntime } from '../panel-runtime.ts'
import type { PanelStore } from '../panel-store.ts'
import type { RemoteDialogState } from '../remote-dialog.ts'
import { usePanelSelector } from './usePanelStore.ts'
import { type RemoteFormState, useRemoteForm } from './useRemoteForm.ts'

export type { RemoteDialogKind, RemoteDialogState } from '../remote-dialog.ts'

/** Inputs of {@link useRemoteActions}. */
export interface UseRemoteActionsOptions {
  /** Panel store holding remote state and the open prompt. */
  readonly store: PanelStore
  /** Panel runtime owning write execution and the busy lock. */
  readonly runtime: PanelRuntime
  /** Shared panel refs; only the mounted guard is read for focus restoration. */
  readonly refs: PanelRefs
  /** Ask the panel to close the overflow menu. */
  readonly closeMenu: () => void
}

/** Remote overflow-menu state and its dismissal. */
export interface RemoteMenuState {
  /** Whether the overflow menu is open. */
  readonly menuOpen: boolean
  /** Configured remotes, or null before the current repository has loaded them. */
  readonly remotes: readonly RemoteInfo[] | null
  /** Whether the remote list is loading for the current repository. */
  readonly remotesLoading: boolean
  /** Failed remote-list read for the current repository. */
  readonly remotesFailure: Failure | null
  /** Close the overflow menu. */
  readonly closeMenu: () => void
}

/** Remote branch commands offered by the header and the Source Control menu. */
export interface RemoteBranchActions {
  /** Whether the current branch can start a remote operation. */
  readonly canUseBranch: boolean
  /** Whether the current branch tracks an upstream. */
  readonly hasUpstream: boolean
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
}

/** Remote add/remove/publish form state and its handlers. */
export interface RemoteFormActions extends RemoteFormState {
  /** Open add/remove/publish form, or null. */
  readonly dialog: RemoteDialogState | null
  /** Open the Add Remote form. */
  readonly openAddRemote: () => void
  /** Read the remotes, then open the Remove Remote form. */
  readonly openRemoveRemote: () => void
}

/** Remote menu, branch command and form state and handlers. */
export interface RemoteActionsState {
  /** Overflow-menu open state and cached remotes. */
  readonly menu: RemoteMenuState
  /** Branch-level remote commands. */
  readonly branch: RemoteBranchActions
  /** Add/remove/publish form state and handlers. */
  readonly form: RemoteFormActions
}

/**
 * Bind the remote controls to the panel model. The model supersedes pending
 * intents, validates the form, holds the busy lock and requests refreshes; this
 * hook only remembers which control opened the form so focus can return there.
 * @param options - store, runtime, refs and menu dismissal.
 * @returns remote state and handlers.
 */
export function useRemoteActions(options: UseRemoteActionsOptions): RemoteActionsState {
  const { store, runtime, refs, closeMenu } = options
  const surfaces = usePanelSelector(store, selectSurfaces)
  const remote = usePanelSelector(store, selectRemote)
  const repo = usePanelSelector(store, selectCurrentRepo)
  const prompt = surfaces.prompt
  const dialog = prompt?.kind === 'remote' ? prompt.value : null

  // Focus origin is DOM-only state: capture the control that started a request
  // and associate it with the prompt that actually opens from that click.
  const formOrigin = useRef<FocusTarget | null>(null)
  const promptOrigin = useRef<{ readonly id: symbol; readonly origin: FocusTarget | null } | null>(
    null,
  )
  const previousPrompt = useRef<PanelPrompt | null>(prompt)
  useLayoutEffect(() => {
    const previous = previousPrompt.current
    previousPrompt.current = prompt
    if (prompt?.kind === 'remote' && (previous?.kind !== 'remote' || previous.id !== prompt.id)) {
      promptOrigin.current = { id: prompt.id, origin: formOrigin.current }
      formOrigin.current = null
    }
    if (previous?.kind !== 'remote') return
    const owned = promptOrigin.current
    if (owned === null || owned.id !== previous.id) return
    if (prompt === null) {
      promptOrigin.current = null
      restoreFocus(owned.origin, () => refs.mounted.current)
    } else if (prompt.kind !== 'remote' || prompt.id !== previous.id) {
      // A newer prompt owns focus; never restore this one over it.
      promptOrigin.current = null
    }
  }, [prompt, refs])

  const captureOrigin = (): void => {
    formOrigin.current = resolveFocusOrigin()
  }
  const requestCommand = (command: 'fetch' | 'pull' | 'pull-rebase' | 'push' | 'sync'): void => {
    void runtime.writes.request({ type: 'remote/command-requested', command })
  }
  const form = useRemoteForm(store, runtime)

  const canUseBranch = repo !== null && repo.detached !== true && repo.unborn !== true
  const hasUpstream = repo?.upstream !== null && repo?.upstream !== undefined

  const openAddRemote = (): void => {
    captureOrigin()
    void runtime.writes.request({ type: 'remote/add-requested' })
  }
  const publish = (): void => {
    captureOrigin()
    void runtime.writes.request({ type: 'remote/publish-requested' })
  }
  const openRemoveRemote = (): void => {
    captureOrigin()
    void runtime.writes.request({ type: 'remote/remove-requested' })
  }

  return {
    menu: {
      menuOpen: surfaces.menu === 'remote',
      remotes: remote.remotes,
      remotesLoading: remote.loading,
      remotesFailure: remote.failure,
      closeMenu,
    },
    branch: {
      canUseBranch,
      hasUpstream,
      fetch: () => requestCommand('fetch'),
      pull: () => requestCommand('pull'),
      pullRebase: () => requestCommand('pull-rebase'),
      push: () => requestCommand('push'),
      sync: () => requestCommand('sync'),
      publish,
    },
    form: {
      ...form,
      dialog,
      openAddRemote,
      openRemoveRemote,
    },
  }
}
