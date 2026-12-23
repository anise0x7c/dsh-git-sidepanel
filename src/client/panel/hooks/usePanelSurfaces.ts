/**
 * Panel surface state: the locally drawn menu, operation prompt and covering
 * card, plus the controls the panel hooks use to open, update and retire them.
 * The state lives in the panel store; focus origin stays with the mounted hook.
 */
import { useCallback, useLayoutEffect, useRef } from 'react'
import type { ConfirmState } from '../confirm.ts'
import { type FocusTarget, resolveFocusOrigin, restoreFocus } from '../focus-origin.ts'
import type { PanelRefs } from '../menu.ts'
import type { PanelPrompt, PanelSurfaceEvent, PanelSurfaceState } from '../panel-model.ts'
import { canStartWrite, selectSurfaces } from '../panel-model.ts'
import type { PanelStore } from '../panel-store.ts'
import type { ScmDialogState } from '../scm-dialog.ts'
import type { ViewPreference } from '../view-preference.ts'
import { usePanelSelector } from './usePanelStore.ts'
import type { RemoteDialogState } from './useRemoteActions.ts'

export type { PanelSurfaceEvent, PanelSurfaceState }
export type PanelPromptState = PanelPrompt

type State = PanelSurfaceState
type Event = PanelSurfaceEvent

/** Open, update and close controls grouped by the surface they own. */
export interface PanelSurfaceControls {
  /** Current surface state. */
  readonly state: State
  /** Dispatch one transition event. */
  readonly dispatch: (event: Event) => void
  /** Confirmation prompt controls. */
  readonly confirm: {
    /** Open a confirmation, or close the open one with null. */
    readonly open: (value: ConfirmState | null) => void
    /** Remember the focused control that will open the next confirmation. */
    readonly capture: () => void
  }
  /** Remote menu and form prompt controls. */
  readonly remote: {
    /** Close the remote overflow menu. */
    readonly closeMenu: () => void
    /** Open a remote form prompt. */
    readonly open: (value: RemoteDialogState) => void
    /** Close the open remote form without running Git. */
    readonly close: () => void
    /** Replace the open remote form's fields. */
    readonly update: (update: (dialog: RemoteDialogState) => RemoteDialogState) => void
  }
  /** Source Control form prompt controls. */
  readonly scm: {
    /** Open a Source Control form. */
    readonly open: (value: ScmDialogState) => void
    /** Close the open Source Control form. */
    readonly close: () => void
    /** Replace the open Source Control form's fields. */
    readonly update: (update: (dialog: ScmDialogState) => ScmDialogState) => void
  }
  /** Commit action menu controls. */
  readonly commit: {
    /** Close the commit action menu. */
    readonly closeMenu: () => void
  }
}

/**
 * Bind pure transitions to one panel; async guards see events before React
 * renders. Hiding a partition closes the transient surfaces it owns.
 * @param store - panel store holding the surface state.
 * @param refs - shared panel refs.
 * @param visible - whether the panel tab is visible.
 * @param views - visibility of the three fixed-order partitions.
 * @returns the surface state and grouped open/close controls.
 */
export function usePanelSurfaces(
  store: PanelStore,
  refs: PanelRefs,
  visible: boolean,
  views: ViewPreference,
): PanelSurfaceControls {
  const state = usePanelSelector(store, selectSurfaces)
  const confirmOrigin = useRef<FocusTarget | null>(null)
  /**
   * Return focus to the control that opened a confirmation once that prompt
   * closes, unless the control has already left the document.
   */
  const restoreConfirmFocus = useCallback((): void => {
    const origin = confirmOrigin.current
    confirmOrigin.current = null
    restoreFocus(origin, () => refs.mounted.current)
  }, [refs])
  const previousPrompt = useRef<PanelPrompt | null>(state.prompt)
  useLayoutEffect(() => {
    const previous = previousPrompt.current
    previousPrompt.current = state.prompt
    if (previous?.kind === 'confirm' && state.prompt?.kind !== 'confirm') {
      if (state.prompt === null) restoreConfirmFocus()
      else confirmOrigin.current = null
    }
    // The picker's trigger regains focus when the picker closes without a
    // menu, prompt or card taking focus instead.
    if (
      previous?.kind === 'picker' &&
      state.prompt === null &&
      state.menu === null &&
      state.card === null
    ) {
      queueMicrotask(() => refs.pickerTrigger.current?.focus())
    }
  }, [state.prompt, state.menu, state.card, restoreConfirmFocus, refs])
  const dispatch = useCallback(
    (event: Event): void => {
      store.dispatch({ type: 'surfaces/event', event })
    },
    [store],
  )
  useLayoutEffect(() => {
    if (!visible) dispatch({ type: 'retire-remote' })
  }, [visible, dispatch])
  useLayoutEffect(() => {
    if (views.graph) return
    dispatch({ type: 'close-card', kind: 'details' })
    dispatch({ type: 'close-menu', menu: 'remote' })
    dispatch({ type: 'close-prompt', kind: 'reference' })
    dispatch({ type: 'close-prompt', kind: 'remote' })
  }, [views.graph, dispatch])
  useLayoutEffect(() => {
    if (views.workspace) return
    dispatch({ type: 'close-menu', menu: 'workspace' })
    dispatch({ type: 'close-menu', menu: 'commit' })
    dispatch({ type: 'close-prompt', kind: 'confirm' })
    dispatch({ type: 'close-prompt', kind: 'scm' })
  }, [views.workspace, dispatch])
  useLayoutEffect(() => {
    if (views.repositories) return
    dispatch({ type: 'close-menu', menu: 'repository' })
  }, [views.repositories, dispatch])

  const closeCommitMenu = useCallback(
    () => dispatch({ type: 'close-menu', menu: 'commit' }),
    [dispatch],
  )
  const closeRemoteMenu = useCallback(
    () => dispatch({ type: 'close-menu', menu: 'remote' }),
    [dispatch],
  )
  const openConfirm = (value: ConfirmState | null): void => {
    if (value === null) {
      store.dispatch({ type: 'changes/confirm-requested', confirm: null })
      return
    }
    if (!canStartWrite(store.getState())) return
    if (store.getState().surfaces.prompt?.kind !== 'confirm') {
      confirmOrigin.current = resolveFocusOrigin()
    }
    store.dispatch({ type: 'changes/confirm-requested', confirm: value })
  }
  const captureConfirm = (): void => {
    confirmOrigin.current = resolveFocusOrigin()
  }
  return {
    state,
    dispatch,
    confirm: { open: openConfirm, capture: captureConfirm },
    remote: {
      closeMenu: closeRemoteMenu,
      open: (value: RemoteDialogState) =>
        dispatch({
          type: 'open-prompt',
          prompt: { kind: 'remote', value, id: Symbol('remote prompt') },
        }),
      close: () => dispatch({ type: 'close-prompt', kind: 'remote' }),
      update: (update: (dialog: RemoteDialogState) => RemoteDialogState) => {
        const current = store.getState().surfaces.prompt
        if (current?.kind !== 'remote') return
        dispatch({
          type: 'update-prompt',
          prompt: {
            kind: 'remote',
            value: update(current.value),
            id: current.id,
          },
        })
      },
    },
    scm: {
      open: (value: ScmDialogState) =>
        dispatch({
          type: 'open-prompt',
          prompt: { kind: 'scm', value, id: Symbol('scm prompt') },
        }),
      close: () => dispatch({ type: 'close-prompt', kind: 'scm' }),
      update: (update: (dialog: ScmDialogState) => ScmDialogState) => {
        const current = store.getState().surfaces.prompt
        if (current?.kind !== 'scm') return
        dispatch({
          type: 'update-prompt',
          prompt: {
            kind: 'scm',
            value: update(current.value),
            id: current.id,
          },
        })
      },
    },
    commit: { closeMenu: closeCommitMenu },
  }
}
