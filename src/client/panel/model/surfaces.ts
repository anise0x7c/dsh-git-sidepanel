/**
 * Panel surface and prompt transition.
 */

import { transitionSurfaces } from '../surfaces.ts'
import { lazyBranchRead } from './branches.ts'
import type { PanelEffect, TransitionResult } from './effects.ts'
import type { SurfacesEvent } from './events.ts'
import type { PanelState } from './state.ts'

/**
 * Apply one surface event and start any lazy read the new surface needs.
 */
export function transitionSurfacesEvent(state: PanelState, event: SurfacesEvent): TransitionResult {
  switch (event.type) {
    case 'surfaces/event': {
      const surfaceEvent = event.event
      if (
        state.changes.busy !== null &&
        ((surfaceEvent.type === 'close-prompt' &&
          (surfaceEvent.kind === 'reference' || surfaceEvent.kind === 'scm')) ||
          (surfaceEvent.type === 'update-prompt' &&
            (surfaceEvent.prompt.kind === 'reference' || surfaceEvent.prompt.kind === 'scm')) ||
          (surfaceEvent.type === 'open-prompt' &&
            (surfaceEvent.prompt.kind === 'reference' || surfaceEvent.prompt.kind === 'scm')))
      ) {
        return { state, effects: [] }
      }
      const surfaces = transitionSurfaces(state.surfaces, surfaceEvent)
      if (surfaces === state.surfaces) return { state, effects: [] }
      const effects: PanelEffect[] = []
      const openedRemote =
        surfaceEvent.type === 'toggle-menu' &&
        surfaceEvent.menu === 'remote' &&
        state.surfaces.menu !== 'remote' &&
        surfaces.menu === 'remote'
      const key = state.repository.key
      const epoch = state.repository.epoch
      const remoteFresh =
        state.remote.generation === epoch &&
        (state.remote.remotes !== null ||
          state.remote.failure !== null ||
          state.remote.loading === true)
      if (openedRemote && key !== null && state.repository.repoId !== null && !remoteFresh) {
        effects.push({
          type: 'read-remotes',
          scope: { repoKey: key, repoId: state.repository.repoId, epoch, operationId: null },
          mode: 'ensure',
        })
      }
      const next: PanelState = { ...state, surfaces }
      if (state.surfaces.prompt?.kind !== 'picker' && surfaces.prompt?.kind === 'picker') {
        effects.push(...lazyBranchRead(next))
      }
      return { state: next, effects }
    }
  }
}
