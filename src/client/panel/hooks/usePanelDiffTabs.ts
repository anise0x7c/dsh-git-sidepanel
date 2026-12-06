import { useCallback } from 'react'
import { DIFF_KIND } from '../../constants.ts'
import type { ChangeEntry, CommitFileRow, CommitSummary } from '../../types/domain.ts'
import type { SidebarRightTabActions } from '../../types/dsh.ts'
import { changeRowLetter } from '../change-groups.ts'

/** Build the Host tab commands for worktree and historical diffs. */
export function usePanelDiffTabs(actions: SidebarRightTabActions, repoRoot: string | undefined) {
  const openDiff = useCallback(
    (entry: ChangeEntry, mode: 'staged' | 'changes'): void => {
      actions.openTab(DIFF_KIND, {
        params: {
          path: entry.path,
          staged: mode === 'staged',
          untracked: entry.untracked === true,
          status: changeRowLetter(entry, mode),
          origPath: entry.origPath,
          cwd: repoRoot,
        },
      })
    },
    [actions, repoRoot],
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
          cwd: repoRoot,
        },
      })
    },
    [actions, repoRoot],
  )
  return { openDiff, openFileAtCommit }
}
