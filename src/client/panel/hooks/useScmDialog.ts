/**
 * The Source Control menu's forms.
 *
 * The form state lives only in `surfaces.prompt`; the pure model decides field
 * updates, busy guards, validation, Host commands and completion policy. This
 * hook binds field edits, submit and cancel to model events and the write
 * runtime, remembers where focus came from, and keeps the clone folder's
 * URL-follow lifecycle. Closing follows the prompt's identity so a replacing
 * form keeps its own focus.
 */

import { useEffect, useLayoutEffect, useRef } from 'react'
import { type FocusTarget, resolveFocusOrigin, restoreFocus } from '../focus-origin.ts'
import type { PanelRefs } from '../menu.ts'
import type { PanelPrompt } from '../panel-model.ts'
import { selectSurfaces } from '../panel-model.ts'
import type { PanelRuntime } from '../panel-runtime.ts'
import type { PanelStore } from '../panel-store.ts'
import type { InitDialogValues, ScmDialogState } from '../scm-dialog.ts'
import { usePanelSelector } from './usePanelStore.ts'

/** Inputs of {@link useScmDialog}. */
export interface UseScmDialogOptions {
  /** Panel store owning the open form prompt and its values. */
  readonly store: PanelStore
  /** Panel runtime owning write execution and the shared busy lock. */
  readonly runtime: PanelRuntime
  /** Shared panel refs; only the mounted guard is read for focus restoration. */
  readonly refs: Pick<PanelRefs, 'mounted'>
}

/** The prompt-layer subset of the Source Control menu. */
export interface ScmFormState {
  /** Open form, or null. */
  readonly dialog: ScmDialogState | null
  /** Remember the focused control that will open the next Source Control form. */
  readonly captureOrigin: () => void
  /** Close the open form without running Git. */
  readonly closeDialog: () => void
  /** Submit the open form through the model's busy-locked write transition. */
  readonly submitDialog: () => void
  /** Edit the clone URL; an untouched folder follows its suggested name. */
  readonly setCloneUrl: (url: string) => void
  /** Edit the clone folder and stop following the URL. */
  readonly setClonePath: (path: string) => void
  /** Edit one New Repository form field. */
  readonly setInit: (patch: Partial<InitDialogValues>) => void
  /** Edit the create-branch-from or rename-branch name. */
  readonly setName: (name: string) => void
  /** Edit the tag of the Delete Remote Tag form. */
  readonly setTag: (tag: string) => void
  /** Edit the ref of the Checkout Commit form. */
  readonly setRef: (ref: string) => void
}

/**
 * Own the Source Control menu's form bindings.
 * @param options - store, runtime, focus guard and the surface's form opener.
 * @returns the open form and its bindings.
 */
export function useScmDialog(options: UseScmDialogOptions): ScmFormState {
  const { store, runtime, refs } = options
  const surfaces = usePanelSelector(store, selectSurfaces)
  const anyPrompt = surfaces.prompt
  const scmPrompt = anyPrompt?.kind === 'scm' ? anyPrompt : null
  const dialog = scmPrompt?.value ?? null
  // The clone folder follows the URL until the user edits the folder itself.
  const pathEdited = useRef(false)

  // Focus origin is DOM-only state: capture the control that started a form
  // request and associate it with the prompt that actually opens, so a newer
  // form never inherits a closed one's return focus target.
  const pendingOrigin = useRef<FocusTarget | null>(null)
  const promptOrigin = useRef<{ readonly id: symbol; readonly origin: FocusTarget | null } | null>(
    null,
  )
  const previousPrompt = useRef<PanelPrompt | null>(anyPrompt)
  useLayoutEffect(() => {
    const previous = previousPrompt.current
    previousPrompt.current = anyPrompt
    if (scmPrompt !== null && (previous?.kind !== 'scm' || previous.id !== scmPrompt.id)) {
      promptOrigin.current = { id: scmPrompt.id, origin: pendingOrigin.current }
      pendingOrigin.current = null
    }
    if (previous?.kind !== 'scm') return
    const owned = promptOrigin.current
    if (owned === null || owned.id !== previous.id) return
    if (anyPrompt === null) {
      promptOrigin.current = null
      restoreFocus(owned.origin, () => refs.mounted.current)
    } else if (anyPrompt.kind !== 'scm' || anyPrompt.id !== previous.id) {
      // A newer prompt owns focus; never restore this one over it.
      promptOrigin.current = null
    }
  }, [anyPrompt, scmPrompt, refs])

  // Leaving the clone form re-arms the URL-to-folder suggestion for next time.
  const dialogKind = dialog === null ? null : dialog.kind
  useEffect(() => {
    if (dialogKind !== 'clone') pathEdited.current = false
  }, [dialogKind])

  const captureOrigin = (): void => {
    pendingOrigin.current = resolveFocusOrigin()
  }

  const closeDialog = (): void => {
    store.dispatch({ type: 'scm/close-requested' })
  }

  const submitDialog = (): void => {
    void runtime.writes.request({ type: 'scm/submit-requested' })
  }

  const setCloneUrl = (url: string): void => {
    store.dispatch({
      type: 'scm/clone-url-set',
      url,
      followPath: !pathEdited.current,
    })
  }

  const setClonePath = (path: string): void => {
    pathEdited.current = true
    store.dispatch({ type: 'scm/clone-path-set', path })
  }

  const setInit = (patch: Partial<InitDialogValues>): void => {
    store.dispatch({ type: 'scm/init-set', patch })
  }

  const setName = (name: string): void => {
    store.dispatch({ type: 'scm/name-set', name })
  }

  const setTag = (tag: string): void => {
    store.dispatch({ type: 'scm/tag-set', tag })
  }

  const setRef = (ref: string): void => {
    store.dispatch({ type: 'scm/ref-set', ref })
  }

  return {
    dialog,
    captureOrigin,
    closeDialog,
    submitDialog,
    setCloneUrl,
    setClonePath,
    setInit,
    setName,
    setTag,
    setRef,
  }
}
