/**
 * Commands the Workspace header's Source Control menu adds to the shared
 * remote and checkout tables.
 *
 * One declaration per command keeps its guard, its Host request, its refresh
 * flags and its success notice in one place; the menu view only lists rows, and
 * the hook that owns the menu builds its handlers from these tables.
 */

import type {
  ChangeSort,
  ChangeView,
  InitLicense,
  InitObjectFormat,
  RemoteBranchInfo,
  StashEntry,
} from '../../types/domain.ts'
import type { CommitMode } from '../commit-mode.ts'
import type { CheckoutCommandArgs } from './checkout.ts'
import type { NoArgs, PanelCommand } from './context.ts'
import type { RemoteCommandArgs } from './remote.ts'

/** Newest stash selector, used by the latest-stash rows and their notices. */
const LATEST_STASH = 'stash@{0}'

/** Arguments of the commands this menu owns besides the shared tables. */
export interface ScmDeclaredCommandArgs {
  /** Select one file view and close the menu. */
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
  /** Open the Git output card. */
  readonly showOutput: NoArgs
}

/** Arguments of every command the Source Control menu offers. */
export interface ScmCommandArgs
  extends Omit<RemoteCommandArgs, 'fetchAllPrune'>,
    Omit<CheckoutCommandArgs, 'checkoutTracking'>,
    ScmDeclaredCommandArgs,
    ScmBorrowedCommandArgs {}

/** The commands this table declares; the hook adds the borrowed ones. */
export const SCM_COMMANDS: {
  readonly [Key in keyof ScmDeclaredCommandArgs]: PanelCommand<ScmDeclaredCommandArgs[Key]>
} = {
  merge: {
    kind: 'write',
    guard: 'branch',
    name: 'merge',
    send: (call, ref) => call('merge', { ref }),
    graph: true,
    refreshOnFailure: true,
    notice: (t, ref) => t('scm.merged', { ref }),
  },
  rebase: {
    kind: 'write',
    guard: 'branch',
    name: 'rebase',
    send: (call, ref) => call('rebase', { ref }),
    graph: true,
    refreshOnFailure: true,
    notice: (t, ref) => t('scm.rebased', { ref }),
  },
  createBranchFrom: {
    kind: 'form',
    guard: 'repository',
    form: (_context, source) => ({ kind: 'createBranchFrom', source, name: '' }),
  },
  renameBranch: {
    kind: 'form',
    guard: 'named',
    form: (context) => ({
      kind: 'renameBranch',
      branch: context.repo?.branch ?? '',
      name: '',
    }),
  },
  deleteRemoteBranch: {
    kind: 'confirm',
    guard: 'repository',
    confirm: (_context, branch) => ({
      kind: 'deleteRemoteBranch',
      remote: branch.remote,
      branch: branch.branch,
    }),
  },
  undoCommit: {
    kind: 'confirm',
    guard: 'commit',
    confirm: () => ({ kind: 'undoCommit' }),
  },
  abortRebase: {
    kind: 'write',
    guard: 'rebase',
    name: 'rebase-abort',
    send: (call) => call('rebase-abort'),
    graph: true,
    notice: (t) => t('commit.abortRebaseDone'),
  },
  stash: {
    kind: 'write',
    guard: 'repository',
    name: 'stash',
    send: (call) => call('stash'),
    graph: true,
    notice: (t) => t('stash.done'),
  },
  stashUntracked: {
    kind: 'write',
    guard: 'repository',
    name: 'stash',
    send: (call) => call('stash', { includeUntracked: true }),
    graph: true,
    notice: (t) => t('stash.doneUntracked'),
  },
  stashStaged: {
    kind: 'write',
    guard: 'repository',
    name: 'stash',
    send: (call) => call('stash', { staged: true }),
    graph: true,
    notice: (t) => t('stash.doneStaged'),
  },
  applyLatestStash: {
    kind: 'write',
    guard: 'repository',
    name: 'stash-apply',
    send: (call) => call('stash-apply'),
    graph: true,
    notice: (t) => t('stash.applied', { ref: LATEST_STASH }),
  },
  applyStash: {
    kind: 'write',
    guard: 'repository',
    name: 'stash-apply',
    send: (call, ref) => call('stash-apply', { ref }),
    graph: true,
    notice: (t, ref) => t('stash.applied', { ref }),
  },
  popLatestStash: {
    kind: 'write',
    guard: 'repository',
    name: 'stash-pop',
    send: (call) => call('stash-pop'),
    graph: true,
    notice: (t) => t('stash.popped', { ref: LATEST_STASH }),
  },
  popStash: {
    kind: 'write',
    guard: 'repository',
    name: 'stash-pop',
    send: (call, ref) => call('stash-pop', { ref }),
    graph: true,
    notice: (t, ref) => t('stash.popped', { ref }),
  },
  dropStash: {
    kind: 'confirm',
    guard: 'repository',
    confirm: (_context, ref) => ({ kind: 'dropStash', ref }),
  },
  deleteTag: {
    kind: 'confirm',
    guard: 'repository',
    confirm: (_context, tag) => ({ kind: 'deleteTag', tag }),
  },
  deleteRemoteTag: {
    kind: 'form',
    guard: 'repository',
    form: (_context, remote) => ({ kind: 'deleteRemoteTag', remote, tag: '' }),
  },
  clone: {
    kind: 'form',
    guard: 'idle',
    form: () => ({ kind: 'clone', url: '', path: '' }),
  },
  init: {
    kind: 'form',
    guard: 'no-repository',
    form: () => ({
      kind: 'init',
      branch: 'main',
      gitignore: false,
      objectFormat: 'sha1',
      license: 'none',
      readme: false,
      initialCommit: false,
    }),
  },
}

/** Arguments of each Source Control form's submit. */
export interface ScmSubmissionArgs {
  /** Clone into an unused folder inside the Session directory. */
  readonly clone: { readonly url: string; readonly path: string }
  /** Create a repository in the Session working directory. */
  readonly init: {
    readonly branch: string
    readonly gitignore: boolean
    readonly objectFormat: InitObjectFormat
    readonly license: InitLicense
    readonly readme: boolean
    readonly initialCommit: boolean
  }
  /** Check out a typed branch, tag or commit. */
  readonly checkoutRef: { readonly ref: string }
  /** Create a branch from one source ref. */
  readonly createBranchFrom: { readonly source: string; readonly name: string }
  /** Rename the current branch. */
  readonly renameBranch: { readonly name: string }
  /** Delete one tag from one remote. */
  readonly deleteRemoteTag: { readonly remote: string; readonly tag: string }
}

/** What each Source Control form's submit sends once its values are filled. */
export const SCM_SUBMISSIONS: {
  readonly [Key in keyof ScmSubmissionArgs]: PanelCommand<ScmSubmissionArgs[Key]>
} = {
  clone: {
    kind: 'write',
    guard: 'idle',
    name: 'clone',
    ready: (_context, values) => values.url !== '' && values.path !== '',
    send: (call, values) => call('clone', { url: values.url, path: values.path }),
    notice: (t, values) => t('scm.cloneDone', { path: values.path }),
  },
  init: {
    kind: 'write',
    guard: 'idle',
    name: 'init',
    ready: (_context, values) => values.branch !== '',
    send: (call, values) =>
      call('init', {
        branch: values.branch,
        gitignore: values.gitignore,
        objectFormat: values.objectFormat,
        license: values.license,
        readme: values.readme,
        initialCommit: values.initialCommit,
      }),
    graph: true,
    refreshOnFailure: true,
    notice: (t, values) => t('scm.initDone', { branch: values.branch }),
  },
  checkoutRef: {
    kind: 'write',
    guard: 'idle',
    name: 'checkout-ref',
    ready: (_context, values) => values.ref !== '',
    send: (call, values) => call('checkout-ref', { ref: values.ref }),
    graph: true,
    notice: (t, values) => t('scm.checkoutDone', { name: values.ref }),
  },
  createBranchFrom: {
    kind: 'write',
    guard: 'idle',
    name: 'createBranchFrom',
    ready: (_context, values) => values.name !== '',
    send: (call, values) =>
      call('create-branch-from', { source: values.source, name: values.name }),
    graph: true,
    notice: (t, values) => t('menu.branchCreated', { name: values.name }),
  },
  renameBranch: {
    kind: 'write',
    guard: 'idle',
    name: 'renameBranch',
    ready: (_context, values) => values.name !== '',
    send: (call, values) => call('rename-branch', { name: values.name }),
    graph: true,
    notice: (t, values) => t('scm.renamedBranch', { name: values.name }),
  },
  deleteRemoteTag: {
    kind: 'write',
    guard: 'idle',
    name: 'deleteRemoteTag',
    ready: (_context, values) => values.tag !== '',
    send: (call, values) => call('delete-remote-tag', { remote: values.remote, tag: values.tag }),
    graph: true,
    notice: (t, values) => t('scm.deletedRemoteTag', { name: values.tag, remote: values.remote }),
  },
}

/** Handlers the Source Control menu view renders its rows with. */
/** Name of one Source Control menu command. */
export type ScmCommandId = keyof ScmCommandArgs

/** Arguments one command call takes; a command without an argument takes none. */
export type CommandCallArgs<Args> = [Args] extends [NoArgs] ? [args?: undefined] : [args: Args]

/** The Source Control menu's single command entry point. */
export type ScmCommandRunner = <Key extends ScmCommandId>(
  id: Key,
  ...args: CommandCallArgs<ScmCommandArgs[Key]>
) => void
