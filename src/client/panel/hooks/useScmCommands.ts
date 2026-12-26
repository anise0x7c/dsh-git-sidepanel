/**
 * The Source Control menu's commands.
 *
 * Every row maps to a pure model event: writes, confirmations, forms, commits
 * and remote actions are guarded and decided by the model. This hook only
 * captures browser focus origins, translates a row id and its argument into
 * the event, and keeps the view/sort/stash-view delegates that do not run Git.
 */

import type { ChangeSort, ChangeView, RemoteBranchInfo, StashEntry } from '../../types/domain.ts'
import type {
  CommandCallArgs,
  ScmCommandArgs,
  ScmCommandId,
  ScmCommandRunner,
} from '../commands/scm.ts'
import type { CommitMode } from '../commit-mode.ts'
import { resolveFocusOrigin } from '../focus-origin.ts'
import type { ScmMenuCommand } from '../panel-model.ts'
import type { PanelRuntime } from '../panel-runtime.ts'

/** Remote commands the menu borrows from the remote action hook. */
export type ScmRemoteActions = {
  /** Start the publish flow. */
  readonly publish: () => void
  /** Open the Add Remote form. */
  readonly openAddRemote: () => void
  /** Read the remotes and open the Remove Remote form. */
  readonly openRemoveRemote: () => void
}

/** Inputs of {@link useScmCommands}. */
export interface UseScmCommandsOptions {
  /** Panel runtime owning the store, write execution and busy lock. */
  readonly runtime: PanelRuntime
  /** Ask the panel to close the toolbar menu for a non-Git delegate. */
  readonly close: () => void
  /** Run one commit variant through the model's commit intent. */
  readonly requestCommit: (mode: CommitMode) => void
  /** Open the details card for one stash commit. */
  readonly onShowStash: (entry: StashEntry) => void
  /** Switch every change group to one file view. */
  readonly onView: (view: ChangeView) => void
  /** Change the change-list order. */
  readonly onSort: (sort: ChangeSort) => void
  /** Remote commands owned by `useRemoteActions`. */
  readonly remote: ScmRemoteActions
  /** Stashes the menu has read, counted for the drop-all confirmation. */
  readonly stashCount: number
  /** Remember the control that will open the next Source Control form. */
  readonly captureFormOrigin: () => void
  /** Remember the control that will open the next confirmation. */
  readonly captureConfirmOrigin: () => void
}

/** The Source Control menu's command entry point. */
export interface ScmCommandsState {
  /** Run one menu command by name. */
  readonly run: ScmCommandRunner
}

/**
 * Own the Source Control menu's commands.
 * @param options - hook inputs.
 * @returns the menu's single command entry point.
 */
export function useScmCommands(options: UseScmCommandsOptions): ScmCommandsState {
  const {
    runtime,
    close,
    requestCommit,
    onShowStash,
    onView,
    onSort,
    remote,
    stashCount,
    captureFormOrigin,
    captureConfirmOrigin,
  } = options

  const dispatchScm = (command: ScmMenuCommand): void => {
    void runtime.writes.request({ type: 'scm/command-requested', command })
  }
  const dispatchRemote = (
    event: Parameters<typeof runtime.writes.request>[0] & {
      readonly type: 'remote/command-requested'
    },
  ): void => {
    void runtime.writes.request(event)
  }

  const run = <Key extends ScmCommandId>(
    id: Key,
    ...args: CommandCallArgs<ScmCommandArgs[Key]>
  ): void => {
    const arg = args[0]
    switch (id as ScmCommandId) {
      case 'chooseView':
        close()
        onView(arg as ChangeView)
        return
      case 'chooseSort':
        close()
        onSort(arg as ChangeSort)
        return
      case 'viewStash':
        close()
        onShowStash(arg as StashEntry)
        return
      case 'commit':
        requestCommit(arg as CommitMode)
        return
      case 'fetch':
        dispatchRemote({ type: 'remote/command-requested', command: 'fetch' })
        return
      case 'fetchPrune':
        dispatchRemote({ type: 'remote/command-requested', command: 'fetch-prune' })
        return
      case 'fetchAll':
        dispatchRemote({ type: 'remote/command-requested', command: 'fetch-all' })
        return
      case 'pull':
        dispatchRemote({ type: 'remote/command-requested', command: 'pull' })
        return
      case 'pullRebase':
        dispatchRemote({ type: 'remote/command-requested', command: 'pull-rebase' })
        return
      case 'push':
        dispatchRemote({ type: 'remote/command-requested', command: 'push' })
        return
      case 'sync':
        dispatchRemote({ type: 'remote/command-requested', command: 'sync' })
        return
      case 'pullFrom': {
        const branch = arg as RemoteBranchInfo
        dispatchRemote({
          type: 'remote/command-requested',
          command: 'pull-from',
          remote: branch.remote,
          branch: branch.branch,
          name: branch.name,
        })
        return
      }
      case 'pushTo':
        dispatchRemote({
          type: 'remote/command-requested',
          command: 'push-to',
          remote: arg as string,
        })
        return
      case 'pushTags':
        dispatchRemote({ type: 'remote/command-requested', command: 'push-tags' })
        return
      case 'publish':
        remote.publish()
        return
      case 'addRemote':
        remote.openAddRemote()
        return
      case 'removeRemote':
        remote.openRemoveRemote()
        return
      case 'merge':
        dispatchScm({ kind: 'merge', ref: arg as string })
        return
      case 'rebase':
        dispatchScm({ kind: 'rebase', ref: arg as string })
        return
      case 'abortRebase':
        dispatchScm({ kind: 'abort-rebase' })
        return
      case 'abortMerge':
        captureConfirmOrigin()
        dispatchScm({ kind: 'abort-merge' })
        return
      case 'stash':
        dispatchScm({ kind: 'stash' })
        return
      case 'stashUntracked':
        dispatchScm({ kind: 'stash-untracked' })
        return
      case 'stashStaged':
        dispatchScm({ kind: 'stash-staged' })
        return
      case 'applyLatestStash':
        dispatchScm({ kind: 'apply-latest-stash' })
        return
      case 'applyStash':
        dispatchScm({ kind: 'apply-stash', ref: arg as string })
        return
      case 'popLatestStash':
        dispatchScm({ kind: 'pop-latest-stash' })
        return
      case 'popStash':
        dispatchScm({ kind: 'pop-stash', ref: arg as string })
        return
      case 'checkout':
        dispatchScm({ kind: 'checkout', branch: arg as string })
        return
      case 'checkoutRemote': {
        const branch = arg as RemoteBranchInfo
        dispatchScm({
          kind: 'checkout-remote',
          remote: branch.remote,
          branch: branch.branch,
          name: branch.name,
        })
        return
      }
      case 'checkoutRef':
        dispatchScm({ kind: 'checkout-ref', ref: arg as string })
        return
      case 'stageAllChanges':
        dispatchScm({ kind: 'stage-all' })
        return
      case 'unstageAllChanges':
        dispatchScm({ kind: 'unstage-all' })
        return
      case 'discardAllChanges':
        captureConfirmOrigin()
        dispatchScm({ kind: 'discard-all' })
        return
      case 'deleteRemoteBranch': {
        const branch = arg as RemoteBranchInfo
        captureConfirmOrigin()
        dispatchScm({
          kind: 'delete-remote-branch',
          remote: branch.remote,
          branch: branch.branch,
        })
        return
      }
      case 'undoCommit':
        captureConfirmOrigin()
        dispatchScm({ kind: 'undo-commit' })
        return
      case 'dropStash':
        captureConfirmOrigin()
        dispatchScm({ kind: 'drop-stash', ref: arg as string })
        return
      case 'dropAllStashes':
        captureConfirmOrigin()
        dispatchScm({ kind: 'drop-all-stashes', count: stashCount })
        return
      case 'deleteTag':
        captureConfirmOrigin()
        dispatchScm({ kind: 'delete-tag', tag: arg as string })
        return
      case 'clone':
        captureFormOrigin()
        dispatchScm({ kind: 'clone' })
        return
      case 'init':
        captureFormOrigin()
        dispatchScm({ kind: 'init' })
        return
      case 'checkoutCommit':
        captureFormOrigin()
        dispatchScm({ kind: 'checkout-commit' })
        return
      case 'createBranchFrom':
        captureFormOrigin()
        dispatchScm({ kind: 'create-branch-from', source: arg as string })
        return
      case 'renameBranch':
        captureFormOrigin()
        dispatchScm({ kind: 'rename-branch' })
        return
      case 'deleteRemoteTag':
        captureFormOrigin()
        dispatchScm({ kind: 'delete-remote-tag', remote: arg as string })
        return
      case 'createBranch':
        dispatchScm({ kind: 'create-branch', invoker: resolveFocusOrigin() })
        return
      case 'createTag':
        dispatchScm({ kind: 'create-tag', invoker: resolveFocusOrigin() })
        return
      case 'deleteBranch':
        dispatchScm({
          kind: 'delete-branch',
          branch: arg as string,
          invoker: resolveFocusOrigin(),
        })
        return
    }
  }

  return { run }
}
