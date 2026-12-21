/**
 * Source Control menu wiring for one panel: composes the repository-row menu
 * hook with the menu row props the Workspace toolbar and repository rows use.
 */

import type { LocaleBinder } from '../../types/dsh.ts'
import type { PanelRefs } from '../menu.ts'
import type { PanelRequests } from '../panel-requests.ts'
import type { ViewPreference } from '../view-preference.ts'
import type { ScmMenuRowsProps } from '../views/ScmToolbar.tsx'
import type { ChangeViewState } from './useChangeView.ts'
import type { PanelOperationsState } from './usePanelOperations.ts'
import type { PanelRepositoryState } from './usePanelRepository.ts'
import type { PanelSurfaceControls } from './usePanelSurfaces.ts'
import type { RepositoryRowsState } from './useRepositoryRows.ts'
import { useRepositoryRows } from './useRepositoryRows.ts'

/** Inputs of {@link usePanelScm}. */
export interface UsePanelScmOptions {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Shared panel refs. */
  readonly refs: PanelRefs
  /** Repository state and derived rows. */
  readonly repository: PanelRepositoryState
  /** Operation controllers. */
  readonly operations: PanelOperationsState
  /** File view, sort and collapsed folders. */
  readonly changeView: ChangeViewState
  /** Visibility of the three partitions. */
  readonly views: ViewPreference
  /** Shared surface controls. */
  readonly surfaces: PanelSurfaceControls
  /** Guarded request callbacks. */
  readonly requests: PanelRequests
}

/** Repository-row menu state and Source Control menu props. */
export interface PanelScmState {
  /** Repository-row menu and actions. */
  readonly rows: RepositoryRowsState
  /** Props of the Source Control menu rows. */
  readonly menuProps: ScmMenuRowsProps
}

/**
 * Compose the Source Control menu and repository-row controllers.
 * @param options - runtime controllers and request callbacks.
 * @returns repository-row state and the SCM menu row props.
 */
export function usePanelScm(options: UsePanelScmOptions): PanelScmState {
  const { t, refs, repository, operations, changeView, views, surfaces, requests } = options
  const { statusState, repo, repositories, groups, sessionCall } = repository
  const { call, loadFailure } = statusState
  const { prompt } = surfaces.state
  const { menu } = surfaces.state
  const { actions, branch, reference, remote } = operations
  const { busy } = actions
  const { changedRows, stagedRows } = groups
  const { dispatch } = surfaces
  const scmMenuKind = menu === 'workspace' || menu === 'repository' ? menu : null
  const rows = useRepositoryRows({
    t,
    call,
    sessionCall,
    repositoryKey: repositories.selectedRepositoryKey,
    repoId: repositories.selectedRepoId,
    repositoriesVisible: views.repositories,
    refs,
    repo,
    open: scmMenuKind !== null,
    menu,
    busy: busy !== null,
    promptOpen: prompt !== null,
    loadFailed: loadFailure !== null,
    selectRepository: repositories.select,
    repositories: repositories.repositories,
    selectedRepo: repo,
    selectedRemotes: remote.menu.remotes,
    runSync: remote.branch.sync,
    runPublish: remote.branch.publish,
    dispatch,
    onOpenChange: (open) => {
      if (!open) {
        if (scmMenuKind !== null) dispatch({ type: 'close-menu', menu: scmMenuKind })
        return
      }
      if (scmMenuKind !== 'workspace') dispatch({ type: 'toggle-menu', menu: 'workspace' })
    },
    perform: actions.perform,
    requestCommit: requests.requestCommit,
    setConfirm: requests.requestConfirmation,
    onReferencesChanged: branch.resetBranches,
    stageAll: () => {
      void actions.stage(changedRows)
    },
    unstageAll: () => {
      void actions.unstage(stagedRows)
    },
    discardAll: () => requests.requestConfirmation({ kind: 'discardAll', entries: changedRows }),
    onShowOutput: () => {
      actions.setActionFailure(null)
      dispatch({ type: 'show-output' })
    },
    onShowStash: (entry) =>
      dispatch({
        type: 'show-details',
        commit: {
          oid: entry.oid,
          shortOid: entry.oid.slice(0, 7),
          author: entry.author,
          authoredAt: entry.authoredAt,
          refs: '',
          parents: [],
          subject: entry.message,
        },
      }),
    onView: changeView.setView,
    onSort: changeView.setSort,
    remote: {
      publish: remote.branch.publish,
      openAddRemote: remote.form.openAddRemote,
      openRemoveRemote: remote.form.openRemoveRemote,
    },
    reference: {
      createBranch: (oid) => requests.requestReference(() => reference.createBranch(oid)),
      createTag: (oid) => requests.requestReference(() => reference.createTag(oid)),
      deleteBranch: (name) => requests.requestReference(() => reference.deleteBranch(name)),
    },
    dialog: prompt?.kind === 'scm' ? prompt.value : null,
    openDialog: surfaces.scm.open,
    closeDialog: surfaces.scm.close,
    updateDialog: surfaces.scm.update,
    onRepositoryCloned: () => {
      void repositories.reload()
    },
    onRepositoryCreated: (repoId) => {
      void repositories.reload({ prefer: repoId })
    },
  })
  const menuProps: ScmMenuRowsProps = {
    t,
    busy,
    repo,
    view: changeView.view,
    sort: changeView.sort,
    counts: { staged: stagedRows.length, changed: changedRows.length },
    message: actions.message,
    lists: rows.scm.lists,
    reload: rows.scm.reload,
    commands: rows.scm.commands,
  }
  return { rows, menuProps }
}
