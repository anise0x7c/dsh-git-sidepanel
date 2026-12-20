import { useCallback } from 'react'
import { DIFF_KIND } from '../../constants.ts'
import type { ChangeEntry, CommitFileRow, CommitSummary } from '../../types/domain.ts'
import type { SidebarRightTabActions } from '../../types/dsh.ts'
import { changeRowLetter } from '../change-groups.ts'

/**
 * Build the Host tab commands for worktree and historical diffs. Every tab
 * carries the repository identity it was opened from; the display root stays
 * beside it only for copy actions.
 * @param actions - the tab's navigation actions.
 * @param repoId - selected Host-assigned repository identity.
 * @param repoRoot - display-only repository root.
 * @returns the two diff openers.
 */
export function usePanelDiffTabs(
  actions: SidebarRightTabActions,
  repoId: string,
  repoRoot: string | undefined,
) {
  const openDiff = useCallback(
    (entry: ChangeEntry, mode: 'staged' | 'changes'): void => {
      // A collapsed untracked folder has no single file diff to open.
      if (entry.untrackedDirectory === true) return
      actions.openTab(DIFF_KIND, {
        params: {
          path: entry.path,
          staged: mode === 'staged',
          untracked: entry.untracked === true,
          status: changeRowLetter(entry, mode),
          origPath: entry.origPath,
          repoId,
          cwd: repoRoot,
        },
      })
    },
    [actions, repoId, repoRoot],
  )
  const openFileAtCommit = useCallback(
    (commit: Pick<CommitSummary, 'oid' | 'shortOid'>, entry: CommitFileRow): void => {
      actions.openTab(DIFF_KIND, {
        params: {
          path: entry.path,
          commit: commit.oid,
          shortOid: commit.shortOid,
          status: entry.letter,
          origPath: entry.origPath,
          repoId,
          cwd: repoRoot,
        },
      })
    },
    [actions, repoId, repoRoot],
  )
  return { openDiff, openFileAtCommit }
}
