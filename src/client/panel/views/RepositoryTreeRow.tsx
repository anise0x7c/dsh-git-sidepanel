/**
 * One rendered repository row of the Repositories partition: its subtree
 * disclosure, selectable button, adaptive sync/publish action and actions menu.
 * Focus and roving tab stops stay owned by the surrounding list.
 */

import * as React from 'react'
import type { RepositoryTreeRow as RepositoryTreeRowModel } from '../../git/repository-tree.ts'
import {
  ArchiveIcon,
  ChevronRightIcon,
  RepoIcon,
  RepoPushIcon,
  RepoSelectedIcon,
  SyncIcon,
  WorktreeIcon,
} from '../../icons.tsx'
import controls from '../../styles/controls.module.css'
import { cx } from '../../styles/cx.ts'
import foundation from '../../styles/foundation.module.css'
import menus from '../../styles/menus.module.css'
import type { LocaleBinder } from '../../types/dsh.ts'
import { IconButton } from '../controls.tsx'
import type { RepositoryRowSyncState } from '../hooks/useRepositorySyncStates.ts'
import { IndentGuides, useIndentGuideHover } from '../IndentGuides.tsx'
import { repositoryGuideColumns, repositoryNestingInset } from '../indent.ts'
import { MoreActionsMenu } from '../menu-popover.tsx'
import type { SelectionModifier } from '../repository-selection.ts'
import { repositoryParentId } from '../repository-tree-state.ts'
import classes from './RepositoriesSection.module.css'
import { SyncStatus } from './SyncStatus.tsx'

/** Props of one repository tree row. */
export interface RepositoryTreeRowProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Row entry and nesting metadata. */
  readonly row: RepositoryTreeRowModel
  /** Index of this row in the rendered depth-first list. */
  readonly index: number
  /** Owning repository scope key for each rendered guide column, outermost first. */
  readonly guideScopes: readonly string[]
  /** Every rendered row, used by arrow-key navigation. */
  readonly rows: readonly RepositoryTreeRowModel[]
  /** Whether the row is the selected repository. */
  readonly selected: boolean
  /** Whether the row is checked in the multi-repository selection. */
  readonly checked: boolean
  /** Whether the row holds the list's roving tab stop. */
  readonly active: boolean
  /** Whether a write is running and selection/actions are unavailable. */
  readonly busy: boolean
  /** Horizontal inset of top-level row padding. */
  readonly rowInset: number
  /** Horizontal inset of the disclosure control. */
  readonly disclosureInset: number
  /** Adaptive sync or publish state for this row, if known. */
  readonly syncState: RepositoryRowSyncState | undefined
  /** Whether this row's actions menu is open. */
  readonly menuOpen: boolean
  /** Menu rows rendered inside the open actions menu. */
  readonly menuContent: React.ReactNode
  /** Select this repository. */
  readonly onSelect: (repoId: string, modifier: SelectionModifier) => void
  /** Run the adaptive sync or publish action for this repository. */
  readonly onSync: (repoId: string) => void
  /** Open or close this repository's actions menu. */
  readonly onToggleMenu: (repoId: string, open: boolean) => void
  /** Collapse or expand this repository's descendants. */
  readonly onToggleCollapsed: (repoId: string) => void
  /** Mark this row as the active (tab-stop) row. */
  readonly onActivate: (repoId: string) => void
  /** Move the active tab stop and focus one row. */
  readonly onMoveActive: (repoId: string | null) => void
  /** Register the row's selection button in the parent's focus map. */
  readonly registerRow: (repoId: string, node: HTMLButtonElement | null) => void
}

/**
 * Tooltip of one repository row's adaptive remote action.
 * @param t - locale binder.
 * @param state - row action and divergence.
 * @returns the localized tooltip.
 */
function syncActionTitle(t: LocaleBinder, state: RepositoryRowSyncState): string {
  if (state.action !== 'sync') return t('remote.publishBranch')
  const parts = [t('remote.sync')]
  if (state.ahead > 0) parts.push(t('branch.ahead', { n: state.ahead }))
  if (state.behind > 0) parts.push(t('branch.behind', { n: state.behind }))
  return parts.join(' \u00b7 ')
}

/** Selection modifier carried by one pointer or keyboard activation. */
function selectionModifier(event: {
  readonly ctrlKey?: boolean
  readonly metaKey?: boolean
  readonly shiftKey?: boolean
}): SelectionModifier {
  if (event.shiftKey === true) return 'range'
  if (event.ctrlKey === true || event.metaKey === true) return 'toggle'
  return 'replace'
}

/**
 * Render one repository row.
 * @param props - row entry, focus state and callbacks.
 * @returns the list item element.
 */
export function RepositoryTreeRow(props: RepositoryTreeRowProps): React.ReactElement {
  const { t, row, rows, index, busy } = props
  const { entry, depth, hasChildren, collapsed } = row
  const actionTabIndex = busy || !props.active ? -1 : 0
  const depthInset = repositoryNestingInset(depth)
  const guideColumns = repositoryGuideColumns(depth, props.rowInset)
  const guideHover = useIndentGuideHover(guideColumns, props.guideScopes)
  const icon =
    entry.kind === 'submodule' ? (
      <ArchiveIcon size={16} />
    ) : entry.kind === 'worktree' ? (
      <WorktreeIcon size={16} />
    ) : props.checked ? (
      <RepoSelectedIcon size={16} />
    ) : (
      <RepoIcon size={16} />
    )
  const disclosureLabel = t(collapsed ? 'repositories.expand' : 'repositories.collapse', {
    name: entry.name,
  })
  const onRowKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>): void => {
    // Collapsing and expanding are display-only, so they stay available while
    // a write runs; every other row command waits for the write to finish.
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      if (hasChildren && collapsed) {
        props.onToggleCollapsed(entry.repoId)
        return
      }
      if (busy) return
      const next = rows[index + 1]
      if (hasChildren && next !== undefined && next.depth > depth) {
        props.onMoveActive(next.entry.repoId)
      }
      return
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      if (hasChildren && !collapsed) {
        props.onToggleCollapsed(entry.repoId)
        return
      }
      if (busy) return
      props.onMoveActive(repositoryParentId(rows, index))
      return
    }
    if (busy) return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      props.onActivate(entry.repoId)
      props.onSelect(entry.repoId, selectionModifier(event))
      return
    }
    if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
      event.preventDefault()
      props.onActivate(entry.repoId)
      props.onToggleMenu(entry.repoId, true)
      return
    }
    if (
      event.key === 'ArrowDown' ||
      event.key === 'ArrowUp' ||
      event.key === 'Home' ||
      event.key === 'End'
    ) {
      event.preventDefault()
      if (rows.length === 0) return
      const targetIndex =
        event.key === 'ArrowDown'
          ? Math.min(index + 1, rows.length - 1)
          : event.key === 'ArrowUp'
            ? Math.max(index - 1, 0)
            : event.key === 'Home'
              ? 0
              : rows.length - 1
      props.onMoveActive(rows[targetIndex]?.entry.repoId ?? null)
      return
    }
  }
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard activation and navigation live on the nested selection button.
    <li
      data-busy={busy ? 'true' : undefined}
      title={entry.root}
      className={cx(controls.row, controls.guideHost, classes.repoRow)}
      data-depth={String(depth)}
      {...guideHover}
      style={{
        paddingLeft: `${props.rowInset + depthInset}px`,
      }}
      onClick={(event) => {
        if (!busy) props.onSelect(entry.repoId, selectionModifier(event))
      }}
      onFocus={() => {
        props.onActivate(entry.repoId)
      }}
      onContextMenu={(event) => {
        event.preventDefault()
        if (!busy) props.onToggleMenu(entry.repoId, true)
      }}
    >
      <IndentGuides columns={guideColumns} scopes={props.guideScopes} />
      {hasChildren ? (
        <button
          type='button'
          className={classes.disclosure}
          style={{ left: `${props.disclosureInset + depthInset}px` }}
          aria-label={disclosureLabel}
          aria-expanded={!collapsed}
          title={disclosureLabel}
          tabIndex={busy ? 0 : -1}
          onClick={(event) => {
            event.stopPropagation()
            props.onToggleCollapsed(entry.repoId)
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowRight' && collapsed) {
              event.preventDefault()
              props.onToggleCollapsed(entry.repoId)
            } else if (event.key === 'ArrowLeft' && !collapsed) {
              event.preventDefault()
              props.onToggleCollapsed(entry.repoId)
            }
          }}
        >
          <span className={foundation.chevron} data-open={collapsed ? 'false' : 'true'}>
            <ChevronRightIcon size={12} />
          </span>
        </button>
      ) : null}
      <button
        type='button'
        className={classes.repoSelect}
        aria-current={props.selected ? 'true' : undefined}
        aria-pressed={props.checked}
        aria-expanded={hasChildren ? !collapsed : undefined}
        disabled={busy}
        tabIndex={busy ? -1 : props.active ? 0 : -1}
        ref={(node) => {
          props.registerRow(entry.repoId, node)
        }}
        onClick={(event) => {
          event.stopPropagation()
          if (busy) return
          props.onActivate(entry.repoId)
          props.onSelect(entry.repoId, selectionModifier(event))
        }}
        onKeyDown={onRowKeyDown}
      >
        <span
          className={cx(controls.rowIcon, props.checked && classes.repoSelectedIcon)}
          aria-hidden='true'
        >
          {icon}
        </span>
        <span className={controls.fileName}>{entry.name}</span>
      </button>
      <div className={classes.repoActions}>
        {props.syncState === undefined ? null : (
          <IconButton
            label={props.syncState.action === 'sync' ? t('remote.sync') : t('remote.publishBranch')}
            title={syncActionTitle(t, props.syncState)}
            className={cx(
              controls.rowAction,
              props.syncState.action === 'sync' && classes.repoSync,
            )}
            disabled={busy}
            tabIndex={actionTabIndex}
            onClick={(event) => {
              event.stopPropagation()
              if (!busy) props.onSync(entry.repoId)
            }}
          >
            {props.syncState.action === 'sync' ? (
              <SyncIcon size={14} />
            ) : (
              <RepoPushIcon size={14} />
            )}
            {props.syncState.action === 'sync' ? (
              <SyncStatus t={t} ahead={props.syncState.ahead} behind={props.syncState.behind} />
            ) : null}
          </IconButton>
        )}
        <MoreActionsMenu
          t={t}
          open={props.selected && props.menuOpen}
          onOpenChange={(open) => props.onToggleMenu(entry.repoId, open)}
          wrapClassName={cx(menus.viewWrap)}
          menuClassName={cx(menus.panelMenu, menus.scmMenu)}
          triggerClassName={cx(controls.rowAction)}
          triggerLabel={t('repositories.menu', { name: entry.name })}
          disabled={busy}
          tabIndex={actionTabIndex}
          floating
        >
          {props.selected && props.menuOpen ? props.menuContent : null}
        </MoreActionsMenu>
      </div>
    </li>
  )
}
