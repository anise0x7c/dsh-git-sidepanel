/**
 * Empty-state building block.
 *
 * Notifications moved to the plugin's native Toast host; the only surface left
 * here is the centered state that explains what the pane is waiting for.
 */

import * as React from 'react'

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
    <div className='dshgg-state'>
      <span className='dshgg-stateIcon'>{props.icon}</span>
      <p className='dshgg-stateTitle'>{props.title}</p>
      {props.desc === undefined ? null : <p className='dshgg-stateDesc'>{props.desc}</p>}
      {props.action === undefined ? null : <div className='dshgg-stateAction'>{props.action}</div>}
    </div>
  )
}
