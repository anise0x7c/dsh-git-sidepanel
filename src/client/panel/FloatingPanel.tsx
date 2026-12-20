/** Shared nonmodal, panel-scoped surface for operation prompts. */

import * as React from 'react'
import { useId, useRef } from 'react'
import controls from '../styles/controls.module.css'
import { cx } from '../styles/cx.ts'
import forms from '../styles/forms.module.css'
import overlays from '../styles/overlays.module.css'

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

/** Return whether a key belongs to an in-progress IME composition. */
export function isCompositionKey(event: React.KeyboardEvent<HTMLElement>): boolean {
  return event.nativeEvent?.isComposing === true || event.keyCode === 229
}

/** Render a bottom-anchored prompt without a modal backdrop or focus trap. */
export function FloatingPanel(props: FloatingPanelProps): React.ReactElement {
  const titleId = useId()
  const descriptionId = useId()
  const composing = useRef(false)
  const hasDescription = props.description !== undefined && props.description.trim() !== ''
  const canSubmit = props.canSubmit !== false
  const submitLabel = props.submitLabel
  const onSubmit = props.onSubmit
  return (
    <div className={overlays.floatingPanelLayer}>
      <div
        className={overlays.floatingPanel}
        role='alertdialog'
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
        onKeyDown={(event: React.KeyboardEvent<HTMLElement>) => {
          if (event.key !== 'Escape') return
          event.stopPropagation()
          // Preserve the IME's candidate dismissal without closing the dock.
          if (composing.current || isCompositionKey(event)) return
          event.preventDefault()
          if (!props.busy) props.onCancel()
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
