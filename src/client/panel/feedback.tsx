/**
 * Empty-state building block.
 *
 * Notifications moved to the plugin's native Toast host; the only surface left
 * here is the centered state that explains what the pane is waiting for.
 */

import * as React from 'react'
import states from '../styles/states.module.css'

/** Props of the centered empty state. */
export interface EmptyStateProps {
  /** Large icon shown above the title. */
  readonly icon?: React.ReactNode
  /** Headline. */
  readonly title: React.ReactNode
  /** Optional description. */
  readonly desc?: React.ReactNode
  /** Optional action control. */
  readonly action?: React.ReactNode
}

/**
 * Render a centered empty state.
 * @param props - empty-state props.
 * @returns the state element.
 */
export function EmptyState(props: EmptyStateProps): React.ReactElement {
  return (
    <div className={states.state}>
      <span className={states.stateIcon}>{props.icon}</span>
      <p className={states.stateTitle}>{props.title}</p>
      {props.desc === undefined ? null : <p className={states.stateDesc}>{props.desc}</p>}
      {props.action === undefined ? null : <div className={states.stateAction}>{props.action}</div>}
    </div>
  )
}
