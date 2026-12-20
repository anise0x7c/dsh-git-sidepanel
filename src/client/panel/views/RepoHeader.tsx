/**
 * Panel toolbar: the combined repository and branch picker trigger, its
 * floating panel, and the refresh control.
 */

import * as React from 'react'
import {
  ArchiveIcon,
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
import type { Failure, RepositoryEntry, RepositoryStatus } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import { IconButton } from '../controls.tsx'
import { MenuItem, MenuSeparator, MoreActionsMenu } from '../menu-popover.tsx'
import type { ViewName, ViewPreference } from '../view-preference.ts'
import { SyncStatus } from './SyncStatus.tsx'

/** Props of the panel toolbar. */
export interface RepoHeaderProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Ref of the picker trigger, used to restore focus when the panel closes. */
  readonly triggerRef: React.RefObject<HTMLButtonElement | null>
  /** Repository record, or null. */
  readonly repo: RepositoryStatus | null
  /** Discovered repositories in display order. */
  readonly repositories: readonly RepositoryEntry[]
  /** Selected Host-assigned identity, or null. */
  readonly selectedRepoId: string | null
  /** Failed repository discovery, if any. */
  readonly repoFailure: Failure | null
  /** Whether the combined repository and branch picker is open. */
  readonly pickerOpen: boolean
  /** Open or close the combined repository and branch picker. */
  readonly onTogglePicker: () => void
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
  const selectedName = selectedEntry?.name ?? t('noRepo.title')
  const pickerDisabled =
    props.busy !== null ||
    (repo === null && props.repositories.length === 0 && props.repoFailure === null)
  const pickerLabel =
    props.branchLabel === null
      ? selectedEntry === undefined
        ? t('noRepo.title')
        : `${selectedEntry.name} \u00b7 ${t('repositories.picker')}`
      : `${selectedName} \u00b7 ${props.branchLabel}`
  const pickerTitleParts = [selectedName]
  if (props.branchLabel !== null) pickerTitleParts.push(props.branchLabel)
  if (repo?.upstream !== undefined && repo?.upstream !== null) {
    pickerTitleParts.push(t('branch.upstream', { name: repo.upstream }))
  }
  pickerTitleParts.push(t('picker.label'))
  const pickerTitle = pickerTitleParts.join(' \u00b7 ')
  return (
    <div className={chrome.toolbar}>
      <div className={chrome.repoWrap}>
        <button
          type='button'
          className={chrome.pickerChip}
          onClick={props.onTogglePicker}
          disabled={pickerDisabled}
          aria-haspopup='dialog'
          aria-expanded={props.pickerOpen}
          aria-label={pickerLabel}
          title={pickerTitle}
          ref={props.triggerRef}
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
          {props.branchLabel === null ? null : (
            <>
              <span className={chrome.branchGlyph}>
                <GitBranchIcon size={14} />
              </span>
              <span className={chrome.branchName}>{props.branchLabel}</span>
              <SyncStatus t={t} ahead={props.ahead} behind={props.behind} />
              {repo?.upstream === undefined || repo?.upstream === null ? null : (
                <span
                  className={chrome.upstream}
                  title={t('branch.upstream', { name: repo.upstream })}
                >
                  {repo.upstream}
                </span>
              )}
            </>
          )}
        </button>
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
