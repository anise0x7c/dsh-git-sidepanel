import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { CommitSummary, OutputChannel } from '../../types/domain.ts'
import type { ConfirmState } from '../confirm.ts'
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

type State = PanelSurfaces<Prompt, CommitSummary, OutputChannel>
type Event = SurfaceEvent<Prompt, CommitSummary, OutputChannel>

const INITIAL: State = { menu: null, prompt: null, card: null, channel: 'git', remoteIntent: null }

/**
 * Bind pure transitions to one panel; async guards see events before React
 * renders. Hiding a partition closes the transient surfaces it owns.
 */
export function usePanelSurfaces(refs: PanelRefs, visible: boolean, views: ViewPreference) {
  const [state, setState] = useState(INITIAL)
  const latest = useRef(INITIAL)
  const dispatch = useCallback(
    (event: Event): void => {
      const previous = latest.current
      const next = transitionSurfaces(previous, event)
      if (previous === next) return
      latest.current = next
      refs.confirm.current = next.prompt?.kind === 'confirm' ? next.prompt.value : null
      setState(next)
    },
    [refs],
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

  const closeBranchMenu = useCallback(
    () => dispatch({ type: 'close-menu', menu: 'branch' }),
    [dispatch],
  )
  const closeCommitMenu = useCallback(
    () => dispatch({ type: 'close-menu', menu: 'commit' }),
    [dispatch],
  )
  const closeRemoteMenu = useCallback(
    () => dispatch({ type: 'close-menu', menu: 'remote' }),
    [dispatch],
  )
  const prepareRemote = (): void => dispatch({ type: 'prepare-remote' })
  const startRemoteIntent = (): symbol => {
    const intent = Symbol('remote prompt')
    dispatch({ type: 'start-remote', intent })
    return intent
  }

  return {
    state,
    dispatch,
    closeBranchMenu,
    closeCommitMenu,
    closeRemoteMenu,
    prepareRemote,
    startRemoteIntent,
    isCurrentRemoteIntent: (intent: symbol) => latest.current.remoteIntent === intent,
    finishRemoteIntent: (intent: symbol) => dispatch({ type: 'finish-remote', intent }),
    setConfirm: (value: ConfirmState | null) => {
      if (value === null) dispatch({ type: 'close-prompt', kind: 'confirm' })
      else dispatch({ type: 'open-prompt', prompt: { kind: 'confirm', value } })
    },
    openReference: (value: ReferencePrompt) =>
      dispatch({ type: 'open-prompt', prompt: { kind: 'reference', value } }),
    closeReference: () => dispatch({ type: 'close-prompt', kind: 'reference' }),
    updateReference: (update: (dialog: ReferencePrompt['dialog']) => ReferencePrompt['dialog']) => {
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
    isCurrentReference: (prompt: ReferencePrompt) => {
      const current = latest.current.prompt
      return current?.kind === 'reference' && current.value.id === prompt.id
    },
    openRemote: (value: RemoteDialogState) =>
      dispatch({ type: 'open-prompt', prompt: { kind: 'remote', value } }),
    closeRemote: () => dispatch({ type: 'close-prompt', kind: 'remote' }),
    updateRemote: (update: (dialog: RemoteDialogState) => RemoteDialogState) => {
      const current = latest.current.prompt
      if (current?.kind !== 'remote') return
      dispatch({ type: 'update-prompt', prompt: { kind: 'remote', value: update(current.value) } })
    },
    openScm: (value: ScmDialogState) =>
      dispatch({ type: 'open-prompt', prompt: { kind: 'scm', value } }),
    closeScm: () => dispatch({ type: 'close-prompt', kind: 'scm' }),
    updateScm: (update: (dialog: ScmDialogState) => ScmDialogState) => {
      const current = latest.current.prompt
      if (current?.kind !== 'scm') return
      dispatch({ type: 'update-prompt', prompt: { kind: 'scm', value: update(current.value) } })
    },
  }
}
