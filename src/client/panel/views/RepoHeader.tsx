/**
 * Panel toolbar: the repository and branch pickers with their dropdowns, and
 * the refresh control.
 */

import * as React from 'react'
import {
  ArchiveIcon,
  ChevronDownIcon,
  GitBranchIcon,
  RefreshIcon,
  RepoIcon,
  RepoSelectedIcon,
  WorktreeIcon,
} from '../../icons.tsx'
import chrome from '../../styles/chrome.module.css'
import { cx } from '../../styles/cx.ts'
import foundation from '../../styles/foundation.module.css'
import menus from '../../styles/menus.module.css'
import type {
  BranchInfo,
  Failure,
  RemoteBranchInfo,
  RepositoryEntry,
  RepositoryStatus,
} from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import { BranchMenu } from '../BranchMenu.tsx'
import { IconButton } from '../controls.tsx'
import { MenuItem, MenuSeparator, MoreActionsMenu, useMenuDismiss } from '../menu-popover.tsx'
import { RepoMenu } from '../RepoMenu.tsx'
import type { ViewName, ViewPreference } from '../view-preference.ts'
import { SyncStatus } from './SyncStatus.tsx'

/** Props of the panel toolbar. */
export interface RepoHeaderProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Ref for the picker wrapper (outside-click dismissal). */
  readonly wrapRef: React.RefObject<HTMLDivElement | null>
  /** Repository record, or null. */
  readonly repo: RepositoryStatus | null
  /** Discovered repositories in display order. */
  readonly repositories: readonly RepositoryEntry[]
  /** Selected Host-assigned identity, or null. */
  readonly selectedRepoId: string | null
  /** Repository discovery loading state. */
  readonly repoLoading: boolean
  /** Failed repository discovery, if any. */
  readonly repoFailure: Failure | null
  /** Whether repository discovery left the list incomplete. */
  readonly repoTruncated: boolean
  /** Whether the repository picker is open. */
  readonly repoMenu: boolean
  /** Open or close the repository picker. */
  readonly onToggleRepoMenu: () => void
  /** Close the repository picker. */
  readonly onCloseRepoMenu: () => void
  /** Switch to one discovered repository. */
  readonly onSelectRepository: (repoId: string) => void
  /** Retry repository discovery. */
  readonly onRetryRepositories: () => void
  /** Resolved branch label. */
  readonly branchLabel: string | null
  /** Commits ahead of upstream. */
  readonly ahead: number
  /** Commits behind upstream. */
  readonly behind: number
  /** Current busy operation name or null. */
  readonly busy: string | null
  /** Whether the panel is loading repository data or running an operation. */
  readonly progress: boolean
  /** Whether the picker is open. */
  readonly branchMenu: boolean
  /** Local branch list. */
  readonly branches: readonly BranchInfo[] | null
  /** Remote-tracking branch list. */
  readonly remoteBranches: readonly RemoteBranchInfo[] | null
  /** Branch list loading. */
  readonly branchLoading: boolean
  /** Branch list failure. */
  readonly branchFailure: Failure | null
  /** Open or close the picker. */
  readonly onToggleMenu: () => void
  /** Check out a local branch. */
  readonly onPickBranch: (name: string) => void
  /** Check out a local branch for one remote-tracking branch. */
  readonly onPickRemote: (remote: string, branch: string) => void
  /** Retry the branch list. */
  readonly onRetryBranches: () => void
  /** Refresh status and history. */
  readonly onRefresh: () => void
  /** Open the output card. */
  readonly onShowOutput: () => void
  /** Whether the toolbar's More actions menu is open. */
  readonly toolbarMenu: boolean
  /** Open or close the toolbar's More actions menu. */
  readonly onToggleToolbarMenu: () => void
  /** Dismiss the toolbar without affecting another menu. */
  readonly onCloseToolbarMenu: () => void
  /** Visibility of the three fixed-order partitions. */
  readonly views: ViewPreference
  /** Toggle one partition's visibility. */
  readonly onToggleView: (name: ViewName) => void
}

/**
 * Render the panel toolbar.
 * @param props - toolbar props.
 * @returns toolbar element.
 */
export function RepoHeader(props: RepoHeaderProps): React.ReactElement {
  const t = props.t
  const repo = props.repo
  const selectedEntry = props.repositories.find((entry) => entry.repoId === props.selectedRepoId)
  useMenuDismiss({
    open: props.repoMenu,
    wrapRef: props.wrapRef,
    onClose: props.onCloseRepoMenu,
  })
  const repoDisabled =
    props.busy !== null || (props.repositories.length === 0 && props.repoFailure === null)
  const repoTitle =
    selectedEntry === undefined
      ? t('noRepo.title')
      : `${selectedEntry.name} \u00b7 ${t('repositories.picker')}`
  return (
    <div className={chrome.toolbar}>
      <div className={chrome.repoWrap} ref={props.wrapRef}>
        <button
          type='button'
          className={chrome.repoChip}
          onClick={props.onToggleRepoMenu}
          disabled={repoDisabled}
          aria-haspopup='menu'
          aria-expanded={props.repoMenu}
          aria-label={selectedEntry?.name ?? t('noRepo.title')}
          title={repoTitle}
        >
          {selectedEntry === undefined ? (
            <RepoIcon size={14} />
          ) : selectedEntry.kind === 'submodule' ? (
            <ArchiveIcon size={14} />
          ) : selectedEntry.kind === 'worktree' ? (
            <WorktreeIcon size={14} />
          ) : (
            <RepoSelectedIcon size={14} />
          )}
          {selectedEntry === undefined ? null : (
            <span className={chrome.repoName}>{selectedEntry.name}</span>
          )}
          <ChevronDownIcon size={12} />
        </button>
        {props.repoMenu ? (
          <RepoMenu
            t={t}
            repositories={props.repositories}
            selectedRepoId={props.selectedRepoId}
            loading={props.repoLoading}
            failure={props.repoFailure}
            truncated={props.repoTruncated}
            busy={props.busy !== null}
            onSelect={props.onSelectRepository}
            onRetry={props.onRetryRepositories}
          />
        ) : null}
        <button
          type='button'
          className={chrome.branchChip}
          onClick={props.onToggleMenu}
          disabled={repo === null || props.busy !== null}
          aria-haspopup='menu'
          aria-expanded={props.branchMenu}
          aria-label={props.branchLabel ?? t('title')}
          title={
            repo === null
              ? t('noRepo.title')
              : repo.upstream === undefined || repo.upstream === null
                ? t('branch.menu')
                : `${t('branch.upstream', { name: repo.upstream })} \u00b7 ${t('branch.menu')}`
          }
        >
          <GitBranchIcon size={14} />
          {props.branchLabel === undefined || props.branchLabel === null ? null : (
            <span className={chrome.branchName}>{props.branchLabel}</span>
          )}
          <SyncStatus t={t} ahead={props.ahead} behind={props.behind} />
          {repo?.upstream === undefined || repo?.upstream === null ? null : (
            <span className={chrome.upstream} title={t('branch.upstream', { name: repo.upstream })}>
              {repo.upstream}
            </span>
          )}
          <ChevronDownIcon size={12} />
        </button>
        {props.branchMenu ? (
          <BranchMenu
            t={t}
            branches={props.branches}
            remoteBranches={props.remoteBranches}
            loading={props.branchLoading}
            failure={props.branchFailure}
            onPick={props.onPickBranch}
            onPickRemote={props.onPickRemote}
            onRetry={props.onRetryBranches}
          />
        ) : null}
      </div>
      <span className={foundation.spacer} />
      <IconButton
        label={t('refresh')}
        title={t('refresh')}
        disabled={props.busy !== null}
        spinning={props.busy === 'refresh'}
        onClick={props.onRefresh}
      >
        <RefreshIcon size={14} />
      </IconButton>
      <MoreActionsMenu
        t={t}
        open={props.toolbarMenu}
        onOpenChange={(next: boolean) => {
          if (!next) props.onCloseToolbarMenu()
          else if (!props.toolbarMenu) props.onToggleToolbarMenu()
        }}
        wrapClassName={cx(menus.toolbarMenuWrap)}
      >
        <MenuItem
          label={t('sections.repositories')}
          checked={props.views.repositories}
          onSelect={() => props.onToggleView('repositories')}
        />
        <MenuItem
          label={t('sections.workspace')}
          checked={props.views.workspace}
          onSelect={() => props.onToggleView('workspace')}
        />
        <MenuItem
          label={t('sections.graph')}
          checked={props.views.graph}
          onSelect={() => props.onToggleView('graph')}
        />
        <MenuSeparator />
        <MenuItem label={t('menu.showOutput')} onSelect={props.onShowOutput} />
      </MoreActionsMenu>
      {props.progress ? (
        <span className={chrome.progress} role='progressbar' aria-label={t('progress.label')}>
          <span className={chrome.progressBar} />
        </span>
      ) : null}
    </div>
  )
}
