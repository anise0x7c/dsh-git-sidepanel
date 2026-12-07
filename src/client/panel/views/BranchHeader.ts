/**
 * Panel toolbar: the branch chip with its picker dropdown and the refresh
 * control.
 */

import type React from 'react'
import { createElement } from 'react'
import { ChevronDownIcon, GitBranchIcon, RefreshIcon } from '../../icons.ts'
import type { BranchInfo, Failure, RemoteBranchInfo, RepositoryStatus } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import { BranchMenu } from '../BranchMenu.ts'
import { IconButton } from '../controls.ts'
import { MenuItem, MoreActionsMenu } from '../menu-popover.ts'

const h = createElement

/** Props of the panel toolbar. */
export interface BranchHeaderProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Ref for the chip wrapper (outside-click dismissal). */
  readonly wrapRef: React.RefObject<HTMLDivElement | null>
  /** Repository record, or null. */
  readonly repo: RepositoryStatus | null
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
  /** Source Control menu, rendered at the toolbar's More actions position. */
  readonly scmToolbar?: React.ReactNode
  /** Whether the toolbar's More actions menu is open. */
  readonly toolbarMenu: boolean
  /** Open or close the toolbar's More actions menu. */
  readonly onToggleToolbarMenu: () => void
  /** Dismiss the toolbar without affecting another menu. */
  readonly onCloseToolbarMenu: () => void
}

/**
 * Render the panel toolbar.
 * @param props - toolbar props.
 * @returns toolbar element.
 */
export function BranchHeader(props: BranchHeaderProps): React.ReactElement {
  const t = props.t
  const repo = props.repo
  return h(
    'div',
    { className: 'dshgg-toolbar' },
    h(
      'div',
      { className: 'dshgg-branchWrap', ref: props.wrapRef },
      h(
        'button',
        {
          type: 'button',
          className: 'dshgg-branchChip',
          onClick: props.onToggleMenu,
          disabled: repo === null || props.busy !== null,
          'aria-haspopup': 'menu',
          'aria-expanded': props.branchMenu,
          'aria-label': props.branchLabel ?? t('title'),
          title:
            repo === null
              ? t('noRepo.title')
              : repo.upstream === undefined || repo.upstream === null
                ? t('branch.menu')
                : `${t('branch.upstream', { name: repo.upstream })} \u00b7 ${t('branch.menu')}`,
        },
        h(GitBranchIcon, { size: 14 }),
        props.branchLabel === undefined || props.branchLabel === null
          ? null
          : h('span', { className: 'dshgg-branchName' }, props.branchLabel),
        props.ahead > 0
          ? h(
              'span',
              { className: 'dshgg-sync', title: t('branch.ahead', { n: props.ahead }) },
              h('span', null, '\u2191'),
              String(props.ahead),
            )
          : null,
        props.behind > 0
          ? h(
              'span',
              { className: 'dshgg-sync', title: t('branch.behind', { n: props.behind }) },
              h('span', null, '\u2193'),
              String(props.behind),
            )
          : null,
        repo?.upstream === undefined || repo?.upstream === null
          ? null
          : h(
              'span',
              { className: 'dshgg-upstream', title: t('branch.upstream', { name: repo.upstream }) },
              repo.upstream,
            ),
        h(ChevronDownIcon, { size: 12 }),
      ),
      props.branchMenu
        ? h(BranchMenu, {
            t,
            branches: props.branches,
            remoteBranches: props.remoteBranches,
            loading: props.branchLoading,
            failure: props.branchFailure,
            onPick: props.onPickBranch,
            onPickRemote: props.onPickRemote,
            onRetry: props.onRetryBranches,
          })
        : null,
    ),
    h('span', { className: 'dshgg-spacer' }),
    h(
      IconButton,
      {
        label: t('refresh'),
        title: t('refresh'),
        disabled: props.busy !== null,
        spinning: props.busy === 'refresh',
        onClick: props.onRefresh,
      },
      h(RefreshIcon, { size: 14 }),
    ),
    props.scmToolbar === undefined
      ? h(
          MoreActionsMenu,
          {
            t,
            open: props.toolbarMenu,
            onOpenChange: (next: boolean) => {
              if (!next) props.onCloseToolbarMenu()
              else if (!props.toolbarMenu) props.onToggleToolbarMenu()
            },
            wrapClassName: 'dshgg-toolbarMenuWrap',
          },
          h(MenuItem, {
            label: t('menu.showOutput'),
            onSelect: props.onShowOutput,
          }),
        )
      : props.scmToolbar,
    props.progress
      ? h(
          'span',
          {
            className: 'dshgg-progress',
            role: 'progressbar',
            'aria-label': t('progress.label'),
          },
          h('span', { className: 'dshgg-progressBar' }),
        )
      : null,
  )
}
