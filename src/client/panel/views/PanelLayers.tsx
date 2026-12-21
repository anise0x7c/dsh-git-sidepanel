import * as React from 'react'
import { useLayoutEffect, useRef } from 'react'
import { DETAILS_MOTION_MS, PROMPT_MOTION_MS } from '../../constants.ts'
import { cx } from '../../styles/cx.ts'
import foundation from '../../styles/foundation.module.css'
import overlays from '../../styles/overlays.module.css'
import { getDialogActivityContext } from '../FloatingPanel.tsx'
import { promptActivityChanged } from '../focus-origin.ts'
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
  const active = prompt !== null
  const layer = useRef<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    if (!active) {
      promptActivityChanged()
      return undefined
    }
    const node = layer.current
    const root = node?.parentElement ?? null
    if (node === null || root === null) {
      promptActivityChanged()
      return undefined
    }
    const saved: Array<{
      readonly element: Element
      readonly inert: string | null
      readonly ariaHidden: string | null
    }> = []
    for (const sibling of Array.from(root.children)) {
      if (sibling === node) continue
      saved.push({
        element: sibling,
        inert: sibling.getAttribute('inert'),
        ariaHidden: sibling.getAttribute('aria-hidden'),
      })
      sibling.setAttribute('inert', '')
      sibling.setAttribute('aria-hidden', 'true')
    }
    promptActivityChanged()
    return () => {
      for (const { element, inert, ariaHidden } of saved) {
        if (inert === null) element.removeAttribute('inert')
        else element.setAttribute('inert', inert)
        if (ariaHidden === null) element.removeAttribute('aria-hidden')
        else element.setAttribute('aria-hidden', ariaHidden)
      }
    }
  }, [active])
  if (presence.node === null) return null
  const ActivityContext = getDialogActivityContext()
  return (
    <ActivityContext.Provider value={active}>
      <div
        ref={layer}
        className={overlays.promptMotion}
        data-phase={presence.phase}
        {...(active ? {} : INACTIVE)}
      >
        {presence.node}
      </div>
    </ActivityContext.Provider>
  )
}
