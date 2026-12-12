import * as React from 'react'
import { DETAILS_MOTION_MS, PROMPT_MOTION_MS } from '../../constants.ts'
import { cx } from '../../styles/cx.ts'
import foundation from '../../styles/foundation.module.css'
import overlays from '../../styles/overlays.module.css'
import { useSurfacePresence } from '../hooks/useSurfacePresence.ts'
import { inertValue } from '../inert.ts'
import outputStyles from './OutputPanel.module.css'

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
      <div
        className={cx(
          foundation.scroll,
          overlays.commitCard,
          output ? outputStyles.outputCard : '',
        )}
      >
        {card}
      </div>
    ),
    DETAILS_MOTION_MS,
  )
  return (
    <div className={foundation.stage}>
      <div className={foundation.content} {...(presence.mounted ? INACTIVE : {})}>
        {children}
      </div>
      {presence.node === null ? null : (
        <div
          className={overlays.commitMotion}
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
      className={overlays.promptMotion}
      data-phase={presence.phase}
      {...(prompt === null ? INACTIVE : {})}
    >
      {presence.node}
    </div>
  )
}
