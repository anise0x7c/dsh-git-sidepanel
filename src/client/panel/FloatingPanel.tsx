/** Shared modal, panel-scoped surface for operation prompts. */

import * as React from 'react'
import { useContext, useId, useLayoutEffect, useRef } from 'react'
import controls from '../styles/controls.module.css'
import { cx } from '../styles/cx.ts'
import forms from '../styles/forms.module.css'
import overlays from '../styles/overlays.module.css'
import { isMenuEscape } from './menu-popover.tsx'

/** Props of the shared floating operation panel. */
export interface FloatingPanelProps {
  /** Localized dialog name. */
  readonly title: string
  /** Optional explanatory copy; empty descriptions have no ARIA reference. */
  readonly description?: string
  /** Localized cancel label. */
  readonly cancelLabel: string
  /** Localized primary action label; omit for a close-only panel. */
  readonly submitLabel?: string
  /** Keep controls focusable but reject interaction during a write. */
  readonly busy: boolean
  /** Whether the current form can be submitted. */
  readonly canSubmit?: boolean
  /** Creation forms focus their own name input instead. */
  readonly focusCancel?: boolean
  /** Optional form fields and progress. */
  readonly children?: React.ReactNode
  readonly progress?: string
  /** Idle-only callbacks; the owning hook retains the operation's busy lock. */
  readonly onCancel: () => void
  /** Run the primary action; required whenever submitLabel is present. */
  readonly onSubmit?: () => void
}

let dialogActivityContext: React.Context<boolean> | null = null

/**
 * Whether the enclosing prompt layer still owns an active prompt. The context
 * is created lazily so registration without React rendering never touches it.
 * @returns the shared dialog activity context.
 */
export function getDialogActivityContext(): React.Context<boolean> {
  if (dialogActivityContext === null) dialogActivityContext = React.createContext(true)
  return dialogActivityContext
}

/** Return whether a key belongs to an in-progress IME composition. */
export function isCompositionKey(event: {
  readonly nativeEvent?: { readonly isComposing?: boolean }
  readonly isComposing?: boolean
  readonly keyCode?: number
}): boolean {
  return (
    event.nativeEvent?.isComposing === true || event.isComposing === true || event.keyCode === 229
  )
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button',
  'input',
  'select',
  'textarea',
  'iframe',
  'object',
  'embed',
  'summary',
  '[contenteditable="true"]',
  '[tabindex]',
].join(', ')

/** Whether an element is hidden from interaction inside the dialog. */
function isHiddenControl(element: HTMLElement, container: HTMLElement): boolean {
  const hidden = element.closest('[hidden], [inert], [aria-hidden="true"]')
  return hidden !== null && container.contains(hidden)
}

/** Whether one element can take focus inside the dialog. */
function isFocusableControl(element: HTMLElement, container: HTMLElement): boolean {
  if (element === container) return false
  if (element.hasAttribute('disabled')) return false
  if ((element as HTMLButtonElement).disabled === true) return false
  if (element.tagName.toLowerCase() === 'input' && (element as HTMLInputElement).type === 'hidden')
    return false
  if (element.hasAttribute('tabindex')) {
    const tabIndex = Number.parseInt(element.getAttribute('tabindex') ?? '', 10)
    if (!Number.isFinite(tabIndex) || tabIndex < 0) return false
  }
  if (isHiddenControl(element, container)) return false
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const style = window.getComputedStyle(element)
    if (style.display === 'none' || style.visibility === 'hidden') return false
  }
  return true
}

/** The dialog's tab-stop controls in DOM order. */
function focusableControls(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((element) =>
    isFocusableControl(element, container),
  )
}

/** Render a bottom-anchored modal prompt with a focus trap and document Escape. */
export function FloatingPanel(props: FloatingPanelProps): React.ReactElement {
  const titleId = useId()
  const descriptionId = useId()
  const composing = useRef(false)
  const active = useContext(getDialogActivityContext())
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const callbacks = useRef({ busy: props.busy, onCancel: props.onCancel })
  useLayoutEffect(() => {
    callbacks.current = { busy: props.busy, onCancel: props.onCancel }
  }, [props.busy, props.onCancel])
  useLayoutEffect(() => {
    if (!active) return undefined
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Tab') {
        if (event.ctrlKey || event.metaKey || event.altKey) return
        const dialog = dialogRef.current
        if (dialog === null) return
        const controls = focusableControls(dialog)
        event.preventDefault()
        if (controls.length === 0) {
          dialog.focus()
          return
        }
        const focused = document.activeElement
        const current = focused instanceof HTMLElement ? controls.indexOf(focused) : -1
        const backward = event.shiftKey
        const next =
          current < 0
            ? backward
              ? controls.length - 1
              : 0
            : (current + (backward ? -1 : 1) + controls.length) % controls.length
        controls[next]?.focus()
        return
      }
      if (event.key !== 'Escape') return
      if (isMenuEscape(event)) return
      event.stopPropagation()
      // Preserve the IME's candidate dismissal without closing the dock.
      if (composing.current || isCompositionKey(event)) return
      event.preventDefault()
      if (callbacks.current.busy) return
      callbacks.current.onCancel()
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [active])
  const hasDescription = props.description !== undefined && props.description.trim() !== ''
  const canSubmit = props.canSubmit !== false
  const submitLabel = props.submitLabel
  const onSubmit = props.onSubmit
  return (
    <div className={overlays.floatingPanelLayer}>
      <div
        ref={dialogRef}
        className={overlays.floatingPanel}
        role='alertdialog'
        aria-modal='true'
        tabIndex={-1}
        aria-label={props.title}
        aria-labelledby={titleId}
        aria-describedby={hasDescription ? descriptionId : undefined}
        aria-busy={props.busy}
        onCompositionStart={() => {
          composing.current = true
        }}
        onCompositionEnd={() => {
          composing.current = false
        }}
      >
        <div className={overlays.floatingPanelBody}>
          <div className={overlays.floatingPanelHeader}>
            <div id={titleId} className={overlays.confirmTitle}>
              {props.title}
            </div>
            {hasDescription ? (
              <div id={descriptionId} className={overlays.confirmDesc}>
                {props.description}
              </div>
            ) : null}
          </div>
          {props.children}
          {props.busy && props.progress ? (
            <div className={forms.dialogHint} role='status'>
              {props.progress}
            </div>
          ) : null}
        </div>
        <div className={overlays.floatingPanelFooter}>
          <button
            type='button'
            className={cx(controls.btn, controls.btnGhost, overlays.footerButton)}
            // biome-ignore lint/a11y/noAutofocus: the prompt deliberately opens with focus on Cancel so keyboard users can dismiss it.
            autoFocus={props.focusCancel !== false}
            aria-disabled={props.busy ? 'true' : undefined}
            onClick={() => {
              if (!props.busy) props.onCancel()
            }}
          >
            {props.cancelLabel}
          </button>
          {submitLabel === undefined || onSubmit === undefined ? null : (
            <button
              type='button'
              className={cx(controls.btn, controls.btnPrimary, overlays.footerButton)}
              disabled={!props.busy && !canSubmit}
              aria-disabled={props.busy || !canSubmit ? 'true' : undefined}
              onClick={() => {
                if (!props.busy && canSubmit) onSubmit()
              }}
            >
              {submitLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
