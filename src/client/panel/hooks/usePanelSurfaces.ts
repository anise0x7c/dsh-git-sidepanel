/**
 * Panel surface state: the locally drawn menu, operation prompt and covering
 * card, plus the controls the panel hooks use to open, update and retire them.
 */
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { CommitSummary, OutputChannel } from '../../types/domain.ts'
import type { ConfirmState } from '../confirm.ts'
import { type FocusTarget, resolveFocusOrigin, restoreFocus } from '../focus-origin.ts'
import type { PanelRefs } from '../menu.ts'
import type { ScmDialogState } from '../scm-dialog.ts'
import type { PanelSurfaces, SurfaceEvent } from '../surfaces.ts'
import { transitionSurfaces } from '../surfaces.ts'
import type { ViewPreference } from '../view-preference.ts'
import type { ReferencePrompt } from './useCommitMenuActions.ts'
import type { RemoteDialogState } from './useRemoteActions.ts'

/** A single active operation prompt owns its editable values. */
type Prompt =
  | { readonly kind: 'confirm'; readonly value: ConfirmState }
  | { readonly kind: 'reference'; readonly value: ReferencePrompt }
  | { readonly kind: 'remote'; readonly value: RemoteDialogState }
  | { readonly kind: 'scm'; readonly value: ScmDialogState }
  | { readonly kind: 'picker' }

/** One panel surface state. */
export type PanelSurfaceState = PanelSurfaces<Prompt, CommitSummary, OutputChannel>

/** One event the panel surfaces transition on. */
export type PanelSurfaceEvent = SurfaceEvent<Prompt, CommitSummary, OutputChannel>

/** The active operation prompt, or null. */
export type PanelPromptState = Prompt

type State = PanelSurfaceState
type Event = PanelSurfaceEvent

const INITIAL: State = { menu: null, prompt: null, card: null, channel: 'git', remoteIntent: null }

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
  }
  /** Reference form prompt controls. */
  readonly reference: {
    /** Open a reference form, replacing the current prompt. */
    readonly open: (value: ReferencePrompt) => void
    /** Close the open reference form. */
    readonly close: () => void
    /** Replace the open reference form's fields. */
    readonly update: (
      update: (dialog: ReferencePrompt['dialog']) => ReferencePrompt['dialog'],
    ) => void
    /** Whether this form is still the one the panel shows. */
    readonly isCurrent: (prompt: ReferencePrompt) => boolean
  }
  /** Remote menu and form prompt controls. */
  readonly remote: {
    /** Close the remote overflow menu. */
    readonly closeMenu: () => void
    /** Clear the idle prompts and pending intent before a new remote action. */
    readonly prepare: () => void
    /** Retire the current menu/form/error and return the new intent identity. */
    readonly startIntent: () => symbol
    /** Whether an intent is still the newest one. */
    readonly isCurrentIntent: (intent: symbol) => boolean
    /** Consume an intent once its form or write has been started. */
    readonly finishIntent: (intent: symbol) => void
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
 * @param refs - shared panel refs.
 * @param visible - whether the panel tab is visible.
 * @param views - visibility of the three fixed-order partitions.
 * @returns the surface state and grouped open/close controls.
 */
export function usePanelSurfaces(
  refs: PanelRefs,
  visible: boolean,
  views: ViewPreference,
): PanelSurfaceControls {
  const [state, setState] = useState(INITIAL)
  const latest = useRef(INITIAL)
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
  const dispatch = useCallback(
    (event: Event): void => {
      const previous = latest.current
      const next = transitionSurfaces(previous, event)
      if (previous === next) return
      latest.current = next
      refs.confirm.current = next.prompt?.kind === 'confirm' ? next.prompt.value : null
      if (previous.prompt?.kind === 'confirm' && next.prompt?.kind !== 'confirm') {
        if (next.prompt === null) restoreConfirmFocus()
        else confirmOrigin.current = null
      }
      setState(next)
    },
    [refs, restoreConfirmFocus],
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
      dispatch({ type: 'close-prompt', kind: 'confirm' })
      return
    }
    if (latest.current.prompt?.kind !== 'confirm') {
      confirmOrigin.current = resolveFocusOrigin()
    }
    dispatch({ type: 'open-prompt', prompt: { kind: 'confirm', value } })
  }
  const prepareRemote = (): void => dispatch({ type: 'prepare-remote' })
  const startRemoteIntent = (): symbol => {
    const intent = Symbol('remote prompt')
    dispatch({ type: 'start-remote', intent })
    return intent
  }
  return {
    state,
    dispatch,
    confirm: { open: openConfirm },
    reference: {
      open: (value: ReferencePrompt) =>
        dispatch({ type: 'open-prompt', prompt: { kind: 'reference', value } }),
      close: () => dispatch({ type: 'close-prompt', kind: 'reference' }),
      update: (update: (dialog: ReferencePrompt['dialog']) => ReferencePrompt['dialog']) => {
        const current = latest.current.prompt
        if (current?.kind !== 'reference') return
        dispatch({
          type: 'update-prompt',
          prompt: {
            kind: 'reference',
            value: { ...current.value, dialog: update(current.value.dialog) },
          },
        })
      },
      isCurrent: (prompt: ReferencePrompt) => {
        const current = latest.current.prompt
        return current?.kind === 'reference' && current.value.id === prompt.id
      },
    },
    remote: {
      closeMenu: closeRemoteMenu,
      prepare: prepareRemote,
      startIntent: startRemoteIntent,
      isCurrentIntent: (intent: symbol) => latest.current.remoteIntent === intent,
      finishIntent: (intent: symbol) => dispatch({ type: 'finish-remote', intent }),
      open: (value: RemoteDialogState) =>
        dispatch({ type: 'open-prompt', prompt: { kind: 'remote', value } }),
      close: () => dispatch({ type: 'close-prompt', kind: 'remote' }),
      update: (update: (dialog: RemoteDialogState) => RemoteDialogState) => {
        const current = latest.current.prompt
        if (current?.kind !== 'remote') return
        dispatch({
          type: 'update-prompt',
          prompt: { kind: 'remote', value: update(current.value) },
        })
      },
    },
    scm: {
      open: (value: ScmDialogState) =>
        dispatch({ type: 'open-prompt', prompt: { kind: 'scm', value } }),
      close: () => dispatch({ type: 'close-prompt', kind: 'scm' }),
      update: (update: (dialog: ScmDialogState) => ScmDialogState) => {
        const current = latest.current.prompt
        if (current?.kind !== 'scm') return
        dispatch({ type: 'update-prompt', prompt: { kind: 'scm', value: update(current.value) } })
      },
    },
    commit: { closeMenu: closeCommitMenu },
  }
}
