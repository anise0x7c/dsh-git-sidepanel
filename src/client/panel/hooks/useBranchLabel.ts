/**
 * The panel's branch label: loading wins before the first status, then the
 * detached and unborn states, then the current branch name.
 */

import { useMemo } from 'react'
import type { LocaleBinder } from '../../types/dsh.ts'
import {
  selectCurrentRepo,
  selectCurrentStatus,
  selectDiscovery,
  selectStatusLoading,
} from '../panel-model.ts'
import { usePanelSelector } from '../panel-store-context.tsx'

/**
 * Resolve the branch label for the selected repository.
 * @param t - locale binder.
 * @returns the localized label, or null outside a repository.
 */
export function useBranchLabel(t: LocaleBinder): string | null {
  const discovery = usePanelSelector(selectDiscovery)
  const repo = usePanelSelector(selectCurrentRepo)
  const status = usePanelSelector(selectCurrentStatus)
  const loading = usePanelSelector(selectStatusLoading)
  return useMemo(() => {
    if (repo === null)
      return (discovery.loading || loading) && status === null ? t('loading') : null
    if (repo.detached === true) return t('branch.detached')
    if (repo.unborn === true) return t('branch.unborn')
    return repo.branch
  }, [discovery.loading, loading, status, repo, t])
}
