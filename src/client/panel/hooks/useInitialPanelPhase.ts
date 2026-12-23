/**
 * The panel's initial body phase: discovery failure, loading, missing
 * repository, or the split's own loading/failure/no-repository branches.
 */

import { useMemo } from 'react'
import {
  selectCurrentRepo,
  selectCurrentStatus,
  selectDiscovery,
  selectLoadFailure,
  selectRepoId,
  selectStatusLoading,
} from '../panel-model.ts'
import { usePanelSelector } from '../panel-store-context.tsx'
import { type InitialPanelPhase, initialPanelPhase } from '../views/InitialPanelState.tsx'

/**
 * Derive the initial-load phase for the panel body.
 * @returns the phase, or null when the split owns the body.
 */
export function useInitialPanelPhase(): InitialPanelPhase | null {
  const discovery = usePanelSelector(selectDiscovery)
  const repoId = usePanelSelector(selectRepoId)
  const status = usePanelSelector(selectCurrentStatus)
  const repo = usePanelSelector(selectCurrentRepo)
  const loading = usePanelSelector(selectStatusLoading)
  const failure = usePanelSelector(selectLoadFailure)
  return useMemo(() => {
    const discoveryFailure =
      discovery.failure !== null && discovery.repositories.length === 0 && repoId === null
    if (repoId === null) {
      if (discoveryFailure)
        return { kind: 'failure', failure: discovery.failure } as InitialPanelPhase
      return discovery.sessionDirectory === null || discovery.loading
        ? { kind: 'loading' }
        : { kind: 'no-repository' }
    }
    return initialPanelPhase({
      loading,
      hasStatus: status !== null,
      hasRepository: repo !== null,
      failure,
    })
  }, [discovery, repoId, status, repo, loading, failure])
}
