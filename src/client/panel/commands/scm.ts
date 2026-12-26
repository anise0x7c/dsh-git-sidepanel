/**
 * Type vocabulary of the Source Control menu's commands.
 *
 * The pure model owns every guard, notice, refresh policy and prompt opening;
 * the menu hook only maps a row id and its argument to a model event. Keeping
 * the argument types here lets the presentational menu rows type-check their
 * runner without importing React or a request layer.
 */

import type { ChangeSort, ChangeView, RemoteBranchInfo, StashEntry } from '../../types/domain.ts'
import type { CommitMode } from '../commit-mode.ts'

/** Argument type of a command that takes none. */
// biome-ignore lint/suspicious/noConfusingVoidType: `void` keeps a no-argument command callable without one.
export type NoArgs = void

/** Arguments of the commands the Source Control menu shares with remote actions. */
export interface RemoteCommandArgs {
  /** Fetch from every configured remote and prune stale refs. */
  readonly fetch: NoArgs
  /** Fetch and prune stale remote-tracking refs. */
  readonly fetchPrune: NoArgs
  /** Fetch from all remotes. */
  readonly fetchAll: NoArgs
  /** Merge the upstream into the current branch. */
  readonly pull: NoArgs
  /** Rebase the current branch onto its upstream. */
  readonly pullRebase: NoArgs
  /** Push the current branch to its upstream. */
  readonly push: NoArgs
  /** Pull by merging and then push. */
  readonly sync: NoArgs
  /** Pull one remote branch. */
  readonly pullFrom: RemoteBranchInfo
  /** Push the current branch to one configured remote. */
  readonly pushTo: string
  /** Push every tag. */
  readonly pushTags: NoArgs
}

/** Arguments of the commands the Source Control menu shares with checkout. */
export interface CheckoutCommandArgs {
  /** Check out one local branch. */
  readonly checkout: string
  /** Check out a local branch tracking one remote branch, from a listed row. */
  readonly checkoutRemote: RemoteBranchInfo
  /** Check out a local branch tracking one remote branch, from the picker. */
  readonly checkoutTracking: { readonly remote: string; readonly branch: string }
  /** Check out any ref, leaving a detached HEAD when it is not a local branch. */
  readonly checkoutRef: string
  /** Open the form that checks out a typed branch, tag or commit. */
  readonly checkoutCommit: NoArgs
}

/** Arguments of the commands this menu declares besides the shared tables. */
export interface ScmDeclaredCommandArgs {
  /** Merge one reference into the current branch. */
  readonly merge: string
  /** Rebase the current branch onto one reference. */
  readonly rebase: string
  /** Open the Create Branch from form for one source ref. */
  readonly createBranchFrom: string
  /** Open the Rename Branch form. */
  readonly renameBranch: NoArgs
  /** Ask before deleting one remote branch. */
  readonly deleteRemoteBranch: RemoteBranchInfo
  /** Ask before undoing the last commit. */
  readonly undoCommit: NoArgs
  /** Abort the in-progress rebase. */
  readonly abortRebase: NoArgs
  /** Ask before aborting the in-progress merge. */
  readonly abortMerge: NoArgs
  /** Stash the working changes. */
  readonly stash: NoArgs
  /** Stash the working changes, including untracked files. */
  readonly stashUntracked: NoArgs
  /** Stash only the staged changes. */
  readonly stashStaged: NoArgs
  /** Apply the newest stash. */
  readonly applyLatestStash: NoArgs
  /** Apply one stash. */
  readonly applyStash: string
  /** Pop the newest stash. */
  readonly popLatestStash: NoArgs
  /** Pop one stash. */
  readonly popStash: string
  /** Ask before dropping one stash. */
  readonly dropStash: string
  /** Ask before deleting one local tag. */
  readonly deleteTag: string
  /** Open the Delete Remote Tag form for one remote. */
  readonly deleteRemoteTag: string
  /** Open the clone form. */
  readonly clone: NoArgs
  /** Open the New Repository form. */
  readonly init: NoArgs
}

/** Arguments of the commands the menu borrows from the hooks that own them. */
export interface ScmBorrowedCommandArgs {
  /** Select one file view and close the menu. */
  readonly chooseView: ChangeView
  /** Select one sort order and close the menu. */
  readonly chooseSort: ChangeSort
  /** Run one commit variant. */
  readonly commit: CommitMode
  /** Stage every unstaged change. */
  readonly stageAllChanges: NoArgs
  /** Unstage every staged change. */
  readonly unstageAllChanges: NoArgs
  /** Ask before discarding every unstaged change. */
  readonly discardAllChanges: NoArgs
  /** Create a branch at HEAD and check it out. */
  readonly createBranch: NoArgs
  /** Ask before deleting one local branch. */
  readonly deleteBranch: string
  /** Start the publish flow. */
  readonly publish: NoArgs
  /** Open the Add Remote form. */
  readonly addRemote: NoArgs
  /** Read the remotes and open the Remove Remote form. */
  readonly removeRemote: NoArgs
  /** Ask before dropping every stash. */
  readonly dropAllStashes: NoArgs
  /** Show one stash commit in the details card. */
  readonly viewStash: StashEntry
  /** Open the Create Tag form at HEAD. */
  readonly createTag: NoArgs
}

/** Arguments of every command the Source Control menu offers. */
export interface ScmCommandArgs
  extends Omit<RemoteCommandArgs, never>,
    Omit<CheckoutCommandArgs, 'checkoutTracking'>,
    ScmDeclaredCommandArgs,
    ScmBorrowedCommandArgs {}

/** Name of one Source Control menu command. */
export type ScmCommandId = keyof ScmCommandArgs

/** Arguments one command call takes; a command without an argument takes none. */
export type CommandCallArgs<Args> = [Args] extends [NoArgs] ? [args?: undefined] : [args: Args]

/** The Source Control menu's single command entry point. */
export type ScmCommandRunner = <Key extends ScmCommandId>(
  id: Key,
  ...args: CommandCallArgs<ScmCommandArgs[Key]>
) => void
