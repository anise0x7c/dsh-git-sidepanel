import * as React from 'react'
import { DETAILS_MOTION_MS, PROMPT_MOTION_MS } from '../../constants.ts'
import { useSurfacePresence } from '../hooks/useSurfacePresence.ts'
import { inertValue } from '../inert.ts'

const INERT = inertValue(React.version)
const INACTIVE = { 'aria-hidden': 'true', inert: INERT } as const

interface PanelStageProps {
  readonly children: React.ReactNode
  readonly card: React.ReactElement | null
  readonly output: boolean
}

/** Keep the split and editor mounted below the card, including during its exit. */
export function PanelStage({ children, card, output }: PanelStageProps): React.ReactElement {
  const presence = useSurfacePresence(
    card === null ? null : (
      <div className={`dshgg-scroll dshgg-commitCard${output ? ' dshgg-outputCard' : ''}`}>
        {card}
      </div>
    ),
    DETAILS_MOTION_MS,
  )
  return (
    <div className='dshgg-stage'>
      <div className='dshgg-content' {...(presence.mounted ? INACTIVE : {})}>
        {children}
      </div>
      {presence.node === null ? null : (
        <div
          className='dshgg-commitMotion'
          data-phase={presence.phase}
          {...(card === null ? INACTIVE : {})}
        >
          {presence.node}
        </div>
      )}
    </div>
  )
}

/** The last prompt stays visible, but cannot take input while leaving. */
export function PromptLayer({ prompt }: { readonly prompt: React.ReactElement | null }) {
  const presence = useSurfacePresence(prompt, PROMPT_MOTION_MS)
  if (presence.node === null) return null
  return (
    <div
      className='dshgg-promptMotion'
      data-phase={presence.phase}
      {...(prompt === null ? INACTIVE : {})}
    >
      {presence.node}
    </div>
  )
}
