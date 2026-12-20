/**
 * Icon button used by the panel toolbar and section headers.
 */

import * as React from 'react'
import classes from '../styles/controls.module.css'
import { cx } from '../styles/cx.ts'

/** Props of the shared icon button. */
export interface IconButtonProps {
  /** Accessible label. */
  readonly label: string
  /** Tooltip; defaults to the label. */
  readonly title?: string
  /** Disable the control. */
  readonly disabled?: boolean
  /** Tab order position; omitted keeps the native button order. */
  readonly tabIndex?: number
  /** Mark the control as spinning, for the refresh control. */
  readonly spinning?: boolean
  /** Activation handler. */
  readonly onClick?: React.MouseEventHandler<HTMLButtonElement>
  /** Icon element. */
  readonly children?: React.ReactNode
  /** Extra class for a control variant, such as the compact row action. */
  readonly className?: string
}

/**
 * Render the shared icon button.
 * @param props - button props.
 * @returns the button element.
 */
export function IconButton(props: IconButtonProps): React.ReactElement {
  return (
    <button
      type='button'
      className={cx(classes.iconBtn, props.className)}
      aria-label={props.label}
      title={props.title ?? props.label}
      disabled={props.disabled === true}
      {...(props.tabIndex === undefined ? {} : { tabIndex: props.tabIndex })}
      onClick={props.onClick}
      data-spinning={props.spinning === true ? 'true' : undefined}
    >
      {props.children}
    </button>
  )
}
