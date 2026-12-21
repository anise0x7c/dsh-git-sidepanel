/**
 * Panel mutation and operation hooks composed for one render: change actions,
 * the branch picker, reference forms, remote controls and the commit menu.
 * GitPanel wires the returned controllers into its views once.
 */

import type { Notify } from '../../toast/notify.ts'
import type {
  ChangeEntry,
  RepositoryCall,
  RepositoryStatus,
  SessionCall,
} from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { PanelRefs } from '../menu.ts'
import type { PanelMenuKind } from '../surfaces.ts'
import type { BranchesState } from './useBranches.ts'
import { useBranches } from './useBranches.ts'
import type { ChangeActionsState } from './useChangeActions.ts'
import { useChangeActions } from './useChangeActions.ts'
import type { CommitActionMenuState } from './useCommitActionMenu.ts'
import { useCommitActionMenu } from './useCommitActionMenu.ts'
import type { CommitMenuActionsState } from './useCommitMenuActions.ts'
import { useCommitMenuActions } from './useCommitMenuActions.ts'
import type { PanelSurfaceControls } from './usePanelSurfaces.ts'
import type { RemoteActionsState } from './useRemoteActions.ts'
import { useRemoteActions } from './useRemoteActions.ts'

/** Inputs of {@link usePanelOperations}. */
export interface UsePanelOperationsOptions {
  /** Repository-scoped RPC caller. */
  readonly call: RepositoryCall
  /** Session-addressed RPC caller for remote and picker flows. */
  readonly sessionCall: SessionCall
  /** Stable selected repository key, or null when none is selected. */
  readonly repositoryKey: string | null
  /** Current Host-assigned identity for the picker, or null when none. */
  readonly repoId: string | null
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Shared panel refs. */
  readonly refs: PanelRefs
  /** Repository summary, or null outside a repository. */
  readonly repo: RepositoryStatus | null
  /** All changed files from the latest status. */
  readonly files: readonly ChangeEntry[]
  /** Staged files from the latest status. */
  readonly stagedFiles: readonly ChangeEntry[]
  /** Silent status refresh owned by the repository hook. */
  readonly loadStatus: (options?: { readonly silent?: boolean }) => Promise<void>
  /** History refresh owned by the repository hook. */
  readonly loadGraph: () => Promise<void>
  /** Host Toast delivery. */
  readonly notify: Notify
  /** Currently open menu, if any. */
  readonly menu: PanelMenuKind | null
  /** Whether the toolbar picker prompt is open. */
  readonly pickerOpen: boolean
  /** Close the toolbar picker prompt. */
  readonly closePicker: () => void
  /** Select one repository from the toolbar picker. */
  readonly selectRepository: (repoId: string) => void
  /** Shared surface state and grouped controls. */
  readonly surfaces: PanelSurfaceControls
}

/** Controllers composed for the panel's mutation and operation surfaces. */
export interface PanelOperationsState {
  /** Change actions, draft and suggestion. */
  readonly actions: ChangeActionsState
  /** Branch picker state and handlers. */
  readonly branch: BranchesState
  /** Commit reference forms and mutations. */
  readonly reference: CommitMenuActionsState
  /** Remote menu, branch commands and forms. */
  readonly remote: RemoteActionsState
  /** Commit action menu dismissal wrapper. */
  readonly commitMenu: CommitActionMenuState
}

/**
 * Compose the panel's action, picker, reference, remote and commit-menu hooks.
 * @param options - repository data, callers, refs and surface controls.
 * @returns the composed operation controllers.
 */
export function usePanelOperations(options: UsePanelOperationsOptions): PanelOperationsState {
  const {
    call,
    sessionCall,
    repositoryKey,
    repoId,
    t,
    refs,
    repo,
    files,
    stagedFiles,
    loadStatus,
    loadGraph,
    notify,
    menu,
    pickerOpen,
    closePicker,
    selectRepository,
    surfaces,
  } = options
  const actions = useChangeActions({
    call,
    repositoryKey,
    t,
    refs,
    files,
    stagedFiles,
    loadStatus,
    loadGraph,
    notify,
    setConfirm: surfaces.confirm.open,
  })
  const { busy, message, perform, setActionFailure } = actions
  const branch = useBranches({
    call,
    sessionCall,
    t,
    refs,
    repo,
    repoId,
    repositoryKey,
    perform,
    open: pickerOpen,
    closePicker,
    selectRepository,
  })
  const reference = useCommitMenuActions({
    call,
    t,
    refs,
    perform,
    onReferencesChanged: branch.resetBranches,
    prompt: surfaces.state.prompt?.kind === 'reference' ? surfaces.state.prompt.value : null,
    openPrompt: surfaces.reference.open,
    closePrompt: surfaces.reference.close,
    updateDialog: surfaces.reference.update,
    isCurrentPrompt: surfaces.reference.isCurrent,
  })
  const remote = useRemoteActions({
    call,
    sessionCall,
    repositoryKey,
    t,
    refs,
    repo,
    perform,
    setActionFailure,
    menuOpen: menu === 'remote',
    closeMenu: surfaces.remote.closeMenu,
    dialog: surfaces.state.prompt?.kind === 'remote' ? surfaces.state.prompt.value : null,
    openDialog: surfaces.remote.open,
    closeDialog: surfaces.remote.close,
    updateDialog: surfaces.remote.update,
    clearForAction: () => {
      surfaces.remote.prepare()
      setActionFailure(null)
    },
    startIntent: () => {
      setActionFailure(null)
      return surfaces.remote.startIntent()
    },
    isCurrentIntent: surfaces.remote.isCurrentIntent,
    finishIntent: surfaces.remote.finishIntent,
  })
  const commitMenu = useCommitActionMenu({
    enabled: busy === null && message.trim() !== '',
    open: menu === 'commit',
    closeMenu: surfaces.commit.closeMenu,
  })
  return { actions, branch, reference, remote, commitMenu }
}
