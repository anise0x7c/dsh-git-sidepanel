/**
 * Shared type vocabulary for the Source Control menu rows. The menu is split
 * across small presentation modules that all consume one row context.
 */

import type * as React from 'react'
import type {
  BranchInfo,
  ChangeSort,
  ChangeView,
  RemoteBranchInfo,
  RemoteInfo,
  RepositoryStatus,
  StashEntry,
} from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { CommitMode } from '../commit-mode.ts'
import type { ScmCommandsState } from '../hooks/useScmCommands.ts'
import type { ScmListState, ScmMenuData } from '../scm-lists.ts'
import type { ScmAvailability, ScmCounts } from '../scm-menu.ts'

/** Props of the Source Control menu rows. */
export interface ScmMenuRowsProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Current busy operation name, or null. */
  readonly busy: string | null
  /** Repository summary, or null outside a repository. */
  readonly repo: RepositoryStatus | null
  /** File view every change group renders. */
  readonly view: ChangeView
  /** Change-list order every group renders. */
  readonly sort: ChangeSort
  /** Staged and unstaged counts. */
  readonly counts: ScmCounts
  /** Commit-message draft. */
  readonly message: string
  /** Lazy lists, loading flags and failures per submenu. */
  readonly lists: ScmMenuData
  /** Re-read every menu list; failed submenus offer this through their note. */
  readonly reload: () => void
  /** The menu's command entry point. */
  readonly commands: ScmCommandsState
  /**
   * Whether the Workspace-only View & Sort group is included; a repository
   * row's menu leaves it out because view and order belong to Workspace.
   */
  readonly includeViewSort?: boolean
}

/** Row builders shared by the menu groups. */
export interface ScmRowHelpers {
  /** Build one regular menu row. */
  readonly item: (
    key: string,
    label: string,
    onSelect: () => void,
    disabled: boolean,
  ) => React.ReactElement
  /** Build one checked menu row. */
  readonly checkedItem: (
    key: string,
    label: string,
    checked: boolean,
    onSelect: () => void,
  ) => React.ReactElement
  /** Build one commit-mode row gated by the availability rules. */
  readonly commitItem: (mode: CommitMode, label: string) => React.ReactElement
  /** Build one stash row gated by the repository and busy state. */
  readonly stashItem: (
    key: string,
    label: string,
    onSelect: () => void,
    disabled: boolean,
  ) => React.ReactElement
}

/** Everything one menu group builder reads from the current panel render. */
export interface ScmMenuRowContext extends ScmRowHelpers {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** File view every change group renders. */
  readonly view: ChangeView
  /** Change-list order every group renders. */
  readonly sort: ChangeSort
  /** Lazy lists, loading flags and failures per submenu. */
  readonly data: ScmMenuData
  /** The menu's command entry point. */
  readonly commands: ScmCommandsState
  /** Derived availability flags. */
  readonly availability: ScmAvailability
  /** Re-read every menu list. */
  readonly retry: () => void
  /** Whether a branch action is blocked by busy or missing branch. */
  readonly branchBlocked: boolean
  /** Whether a pull/push action lacks a usable branch or upstream. */
  readonly remoteBlocked: boolean
}

/** Inputs of one remote-tracking branch picker. */
export interface ScmRemoteBranchOptions {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Remote-tracking branches. */
  readonly list: ScmListState<RemoteBranchInfo>
  /** Disable every row. */
  readonly disabled: boolean
  /** Re-read every menu list. */
  readonly onRetry: () => void
  /** Run the group's command on the chosen remote branch. */
  readonly onPick: (branch: RemoteBranchInfo) => void
}

/** Inputs of one remote-name picker. */
export interface ScmRemoteListOptions {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Configured remotes. */
  readonly list: ScmListState<RemoteInfo>
  /** Disable every row. */
  readonly disabled: boolean
  /** Re-read every menu list. */
  readonly onRetry: () => void
  /** Run the group's command on the chosen remote name. */
  readonly onPick: (remote: string) => void
}

/** Inputs of one stash picker. */
export interface ScmStashListOptions {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Stash entries, newest first. */
  readonly list: ScmListState<StashEntry>
  /** Disable every row. */
  readonly disabled: boolean
  /** Re-read every menu list. */
  readonly onRetry: () => void
  /** Run the group's command on the chosen stash. */
  readonly onPick: (entry: StashEntry) => void
}

/** Inputs of one tag picker. */
export interface ScmTagListOptions {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Tag names. */
  readonly list: ScmListState<string>
  /** Disable every row. */
  readonly disabled: boolean
  /** Re-read every menu list. */
  readonly onRetry: () => void
  /** Run the group's command on the chosen tag. */
  readonly onPick: (tag: string) => void
}

/** Inputs of a local-only branch picker. */
export interface ScmLocalBranchOptions {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Local branches. */
  readonly list: ScmListState<BranchInfo>
  /** Hide the checked-out branch. */
  readonly excludeCurrent: boolean
  /** Disable every row. */
  readonly disabled: boolean
  /** Re-read every menu list. */
  readonly onRetry: () => void
  /** Run the group's command on the chosen branch. */
  readonly onPick: (branch: string) => void
}

/** Inputs of the merged local/remote reference picker. */
export interface ScmRefOptions {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Local branches. */
  readonly branches: ScmListState<BranchInfo>
  /** Remote-tracking branches. */
  readonly remoteBranches: ScmListState<RemoteBranchInfo>
  /** Hide the checked-out local branch. */
  readonly excludeCurrent: boolean
  /** Disable every row. */
  readonly disabled: boolean
  /** Re-read every menu list. */
  readonly onRetry: () => void
  /** Run the group's command on the chosen ref name. */
  readonly onPick: (ref: string) => void
}

/** Inputs of the create-branch-from reference picker. */
export interface ScmCreateFromOptions {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Local branches. */
  readonly branches: ScmListState<BranchInfo>
  /** Remote-tracking branches. */
  readonly remoteBranches: ScmListState<RemoteBranchInfo>
  /** Tag names, listed after the branch refs under their own heading. */
  readonly tags: ScmListState<string>
  /** Disable every row; choosing one only opens the form. */
  readonly originate: boolean
  /** Re-read every menu list. */
  readonly onRetry: () => void
  /** Open the Create Branch from form for the chosen ref. */
  readonly onPick: (ref: string) => void
}
