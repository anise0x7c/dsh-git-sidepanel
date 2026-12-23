import { useCallback } from 'react'
import { DIFF_KIND } from '../../constants.ts'
import type { ChangeEntry, CommitFileRow, CommitSummary } from '../../types/domain.ts'
import type { SidebarRightTabActions } from '../../types/dsh.ts'
import { changeRowLetter } from '../change-groups.ts'

/** Diff-tab openers derived for the current repository. */
export interface PanelDiffActions {
  /** Open one working-tree or staged file's diff. */
  readonly openDiff: (entry: ChangeEntry, mode: 'staged' | 'changes') => void
  /** Open one file listed under an expanded commit. */
  readonly openFileAtCommit: (
    commit: Pick<CommitSummary, 'oid' | 'shortOid'>,
    entry: CommitFileRow,
  ) => void
}

/**
 * Build the Host tab commands for worktree and historical diffs. Every tab
 * carries the Host identity it was opened from and the stable canonical root
 * that identifies the originating repository across Host identity changes;
 * the display root stays beside them only for copy actions.
 * @param actions - the tab's navigation actions.
 * @param repoId - selected Host-assigned repository identity.
 * @param repositoryKey - stable canonical root of the selected repository.
 * @param repoRoot - display-only repository root.
 * @returns the two diff openers.
 */
export function usePanelDiffTabs(
  actions: SidebarRightTabActions,
  repoId: string,
  repositoryKey: string | null,
  repoRoot: string | undefined,
): PanelDiffActions {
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
          ...(repositoryKey === null ? {} : { repositoryKey }),
          cwd: repoRoot,
        },
      })
    },
    [actions, repoId, repositoryKey, repoRoot],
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
          ...(repositoryKey === null ? {} : { repositoryKey }),
          cwd: repoRoot,
        },
      })
    },
    [actions, repoId, repositoryKey, repoRoot],
  )
  return { openDiff, openFileAtCommit }
}
