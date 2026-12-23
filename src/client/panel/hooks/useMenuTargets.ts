/**
 * Captured menu target factories for one panel render. The bindings follow the
 * current busy lock and repository root, and one panel builds them once.
 */

import { useMemo } from 'react'
import { createMenuTargets, type MenuTargetFactories } from '../menu.ts'
import { selectBusyName, selectRepoRoot } from '../panel-model.ts'
import { usePanelSelector } from '../panel-store-context.tsx'

/**
 * Build the menu target factories for the current panel state.
 * @param sessionId - Session the panel is bound to.
 * @param panelId - Per-panel id generated once for this panel.
 * @returns factories for the panel's rows and sections.
 */
export function useMenuTargets(sessionId: string, panelId: string): MenuTargetFactories {
  const busy = usePanelSelector(selectBusyName)
  const repoRoot = usePanelSelector(selectRepoRoot)
  return useMemo(
    () =>
      createMenuTargets({
        sessionId,
        panelId,
        busy,
        ...(repoRoot === undefined ? {} : { cwd: repoRoot }),
        cwdFor: (repoKey) => repoKey,
      }),
    [sessionId, panelId, busy, repoRoot],
  )
}
