/**
 * The Repositories partition: the discovered repositories, their selection
 * state, truncation and failure notes, and the switch into one repository.
 */

import * as React from 'react'
import { errorText } from '../../git/format.ts'
import { buildRepositoryTree, type RepositoryTreeRow } from '../../git/repository-tree.ts'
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
import states from '../../styles/states.module.css'
import type { Failure, RepositoryEntry } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import { IconButton } from '../controls.tsx'
import type { RepositoryRowSyncState } from '../hooks/useRepositorySyncStates.ts'
import { MoreActionsMenu } from '../menu-popover.tsx'
import { ROW_INDENT } from '../rows.tsx'
import { Section } from '../Section.tsx'
import classes from './RepositoriesSection.module.css'
import { SyncStatus } from './SyncStatus.tsx'

/** Shared row horizontal padding; top-level repository rows start here. */
const REPO_ROW_BASE_INSET = 6
/** Square side of the disclosure control, matching the shared row height. */
const REPO_DISCLOSURE_SIZE = 22
/** Gap between a disclosure control and the row's icon slot. */
const REPO_DISCLOSURE_GAP = 2

/** Props of the Repositories partition. */
export interface RepositoriesSectionProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Whether the partition is shown; hidden keeps its DOM and scroll state. */
  readonly visible: boolean
  /** Whether the section body is expanded. */
  readonly open: boolean
  /** Toggle the section. */
  readonly onToggle: () => void
  /** Discovered repositories in relative-path order. */
  readonly repositories: readonly RepositoryEntry[]
  /** Selected Host-assigned identity, or null. */
  readonly selectedRepoId: string | null
  /** Whether discovery is running. */
  readonly loading: boolean
  /** Failed discovery request, if any. */
  readonly failure: Failure | null
  /** Whether a discovery limit truncated the list. */
  readonly truncated: boolean
  /** Whether a write is running and switching is unavailable. */
  readonly busy: boolean
  /** Whether the selected repository's actions menu is open. */
  readonly menuOpen: boolean
  /** Adaptive sync or publish action and divergence keyed by repository identity. */
  readonly syncActions: ReadonlyMap<string, RepositoryRowSyncState>
  /** Menu rows for the selected repository, shown while its menu is open. */
  readonly menuContent?: React.ReactNode
  /** Switch to one repository. */
  readonly onSelect: (repoId: string) => void
  /** Run the adaptive sync or publish action for one repository. */
  readonly onSync: (repoId: string) => void
  /** Open or close one repository's actions menu. */
  readonly onToggleMenu: (repoId: string, open: boolean) => void
  /** Retry discovery. */
  readonly onRetry: () => void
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

/**
 * Find the ancestors of the selected repository in the full repository tree.
 * @param repositories - discovered repositories.
 * @param selectedRepoId - selected repository identity, or null.
 * @returns identities of the selected repository's ancestors.
 */
function selectedAncestors(
  repositories: readonly RepositoryEntry[],
  selectedRepoId: string | null,
): ReadonlySet<string> {
  const ancestors = new Set<string>()
  if (selectedRepoId === null) return ancestors
  const stack: Array<{ readonly repoId: string; readonly depth: number }> = []
  for (const row of buildRepositoryTree(repositories)) {
    while (stack.length > 0 && (stack.at(-1)?.depth ?? -1) >= row.depth) stack.pop()
    if (row.entry.repoId === selectedRepoId) {
      for (const ancestor of stack) ancestors.add(ancestor.repoId)
      break
    }
    stack.push({ repoId: row.entry.repoId, depth: row.depth })
  }
  return ancestors
}

/**
 * Find the nearest visible ancestor of one rendered tree row.
 * @param rows - rendered rows in depth-first order.
 * @param index - row index.
 * @returns the parent repository identity, or null for a top-level row.
 */
function parentRepoId(rows: readonly RepositoryTreeRow[], index: number): string | null {
  const depth = rows[index]?.depth ?? 0
  for (let candidate = index - 1; candidate >= 0; candidate -= 1) {
    const row = rows[candidate]
    if (row !== undefined && row.depth < depth) return row.entry.repoId
  }
  return null
}

/**
 * Render the Repositories partition.
 * @param props - discovery state and handlers.
 * @returns the partition element.
 */
export function RepositoriesSection(props: RepositoriesSectionProps): React.ReactElement {
  const t = props.t
  const [collapsedRepoIds, setCollapsedRepoIds] = React.useState<ReadonlySet<string>>(
    () => new Set(),
  )
  const [activeRepoId, setActiveRepoId] = React.useState<string | null>(props.selectedRepoId)
  const rowRefs = React.useRef<Map<string, HTMLButtonElement>>(new Map())
  const containsSession = props.repositories.some((entry) => entry.containsSession)
  const lockedExpanded = selectedAncestors(props.repositories, props.selectedRepoId)
  const ancestorKey = [...lockedExpanded].sort().join('\u0000')
  React.useEffect(() => {
    if (ancestorKey === '') return
    setCollapsedRepoIds((current) => {
      const next = new Set(current)
      let changed = false
      for (const repoId of ancestorKey.split('\u0000')) {
        if (!next.delete(repoId)) continue
        changed = true
      }
      return changed ? next : current
    })
  }, [ancestorKey])
  React.useEffect(() => {
    if (props.selectedRepoId !== null) setActiveRepoId(props.selectedRepoId)
  }, [props.selectedRepoId])
  const effectiveCollapsed = new Set(
    [...collapsedRepoIds].filter((repoId) => !lockedExpanded.has(repoId)),
  )
  const rows = buildRepositoryTree(props.repositories, { collapsed: effectiveCollapsed })
  const activeId =
    rows.find((row) => row.entry.repoId === activeRepoId) !== undefined
      ? activeRepoId
      : rows.find((row) => row.entry.repoId === props.selectedRepoId) !== undefined
        ? props.selectedRepoId
        : (rows[0]?.entry.repoId ?? null)
  const hasTree = rows.some((row) => row.hasChildren)
  // Only nested lists reserve a disclosure column; a flat list starts at the
  // shared row padding with no extra inset.
  const rowInset = REPO_ROW_BASE_INSET + (hasTree ? REPO_DISCLOSURE_SIZE : 0)
  const disclosureInset = rowInset - REPO_DISCLOSURE_SIZE - REPO_DISCLOSURE_GAP
  const toggleCollapsed = (repoId: string): void => {
    // A collapsed ancestor must not hide the selected repository.
    if (lockedExpanded.has(repoId)) return
    setCollapsedRepoIds((current) => {
      const next = new Set(current)
      if (next.has(repoId)) next.delete(repoId)
      else next.add(repoId)
      return next
    })
  }
  const moveActive = (repoId: string | null): void => {
    if (repoId === null) return
    setActiveRepoId(repoId)
    rowRefs.current.get(repoId)?.focus()
  }
  return (
    <div
      className={props.visible ? classes.repositoriesView : classes.repositoriesHidden}
      {...(props.visible ? {} : { 'aria-hidden': 'true' })}
      {...(props.visible ? {} : { 'data-view-hidden': 'true' })}
    >
      <Section
        id='repositories'
        title={t('sections.repositories')}
        open={props.open}
        count={props.repositories.length}
        onToggle={props.onToggle}
      >
        <div className={classes.repoBody}>
          {props.failure === null ? null : (
            <div className={states.note}>
              {errorText(t, props.failure)}{' '}
              <button type='button' className={controls.linkBtn} onClick={props.onRetry}>
                {t('retry')}
              </button>
            </div>
          )}
          {props.loading && props.repositories.length === 0 && props.failure === null ? (
            <div className={states.note}>{t('repositories.loading')}</div>
          ) : null}
          {props.repositories.length > 0 && !containsSession ? (
            <div className={states.note}>
              {t('repositories.discovered', { n: props.repositories.length })}
            </div>
          ) : null}
          {props.truncated ? (
            <div className={states.note}>{t('repositories.truncated')}</div>
          ) : null}
          {props.repositories.length === 0 ? null : (
            /* biome-ignore lint/a11y/noRedundantRoles: Safari drops implicit list semantics when list-style is none. */
            <ul className={classes.list} role='list' aria-label={t('sections.repositories')}>
              {rows.map(({ entry, depth, hasChildren, collapsed }, index) => {
                const selected = entry.repoId === props.selectedRepoId
                const active = entry.repoId === activeId
                const actionTabIndex = props.busy || !active ? -1 : 0
                const syncState = props.syncActions.get(entry.repoId)
                const icon =
                  entry.kind === 'submodule' ? (
                    <ArchiveIcon size={16} />
                  ) : entry.kind === 'worktree' ? (
                    <WorktreeIcon size={16} />
                  ) : selected ? (
                    <RepoSelectedIcon size={16} />
                  ) : (
                    <RepoIcon size={16} />
                  )
                const disclosureLabel = t(
                  collapsed ? 'repositories.expand' : 'repositories.collapse',
                  { name: entry.name },
                )
                const onRowKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>): void => {
                  if (props.busy) return
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    setActiveRepoId(entry.repoId)
                    props.onSelect(entry.repoId)
                    return
                  }
                  if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
                    event.preventDefault()
                    setActiveRepoId(entry.repoId)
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
                    moveActive(rows[targetIndex]?.entry.repoId ?? null)
                    return
                  }
                  if (event.key === 'ArrowRight') {
                    event.preventDefault()
                    if (hasChildren && collapsed) {
                      toggleCollapsed(entry.repoId)
                      return
                    }
                    const next = rows[index + 1]
                    if (hasChildren && next !== undefined && next.depth > depth) {
                      moveActive(next.entry.repoId)
                    }
                    return
                  }
                  if (event.key === 'ArrowLeft') {
                    event.preventDefault()
                    if (hasChildren && !collapsed) {
                      toggleCollapsed(entry.repoId)
                      return
                    }
                    moveActive(parentRepoId(rows, index))
                  }
                }
                return (
                  // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard activation and navigation live on the nested selection button.
                  <li
                    key={entry.repoId}
                    aria-disabled={props.busy ? 'true' : undefined}
                    title={entry.root}
                    className={cx(controls.row, classes.repoRow)}
                    data-depth={String(depth)}
                    style={{
                      paddingLeft: `${rowInset + ROW_INDENT * depth}px`,
                    }}
                    onClick={() => {
                      if (!props.busy) props.onSelect(entry.repoId)
                    }}
                    onFocus={() => {
                      setActiveRepoId(entry.repoId)
                    }}
                    onContextMenu={(event) => {
                      event.preventDefault()
                      if (!props.busy) props.onToggleMenu(entry.repoId, true)
                    }}
                  >
                    {hasChildren ? (
                      <button
                        type='button'
                        className={classes.disclosure}
                        style={{ left: `${disclosureInset + ROW_INDENT * depth}px` }}
                        aria-label={disclosureLabel}
                        aria-expanded={!collapsed}
                        title={disclosureLabel}
                        disabled={props.busy}
                        tabIndex={-1}
                        onClick={(event) => {
                          event.stopPropagation()
                          if (!props.busy) toggleCollapsed(entry.repoId)
                        }}
                      >
                        <span
                          className={foundation.chevron}
                          data-open={collapsed ? 'false' : 'true'}
                        >
                          <ChevronRightIcon size={12} />
                        </span>
                      </button>
                    ) : null}
                    <button
                      type='button'
                      className={classes.repoSelect}
                      aria-current={selected ? 'true' : undefined}
                      aria-expanded={hasChildren ? !collapsed : undefined}
                      disabled={props.busy}
                      tabIndex={props.busy ? -1 : active ? 0 : -1}
                      ref={(node) => {
                        if (node === null) rowRefs.current.delete(entry.repoId)
                        else rowRefs.current.set(entry.repoId, node)
                      }}
                      onClick={(event) => {
                        event.stopPropagation()
                        if (props.busy) return
                        setActiveRepoId(entry.repoId)
                        props.onSelect(entry.repoId)
                      }}
                      onKeyDown={onRowKeyDown}
                    >
                      <span
                        className={cx(controls.rowIcon, selected && classes.repoSelectedIcon)}
                        aria-hidden='true'
                      >
                        {icon}
                      </span>
                      <span className={controls.fileName}>{entry.name}</span>
                    </button>
                    <div className={classes.repoActions}>
                      {syncState === undefined ? null : (
                        <IconButton
                          label={
                            syncState.action === 'sync'
                              ? t('remote.sync')
                              : t('remote.publishBranch')
                          }
                          title={syncActionTitle(t, syncState)}
                          className={cx(
                            controls.rowAction,
                            syncState.action === 'sync' && classes.repoSync,
                          )}
                          disabled={props.busy}
                          tabIndex={actionTabIndex}
                          onClick={(event) => {
                            event.stopPropagation()
                            if (!props.busy) props.onSync(entry.repoId)
                          }}
                        >
                          {syncState.action === 'sync' ? (
                            <SyncIcon size={14} />
                          ) : (
                            <RepoPushIcon size={14} />
                          )}
                          {syncState.action === 'sync' ? (
                            <SyncStatus t={t} ahead={syncState.ahead} behind={syncState.behind} />
                          ) : null}
                        </IconButton>
                      )}
                      <MoreActionsMenu
                        t={props.t}
                        open={selected && props.menuOpen}
                        onOpenChange={(open) => props.onToggleMenu(entry.repoId, open)}
                        wrapClassName={cx(menus.viewWrap)}
                        menuClassName={cx(menus.panelMenu, menus.scmMenu)}
                        triggerClassName={cx(controls.rowAction)}
                        triggerLabel={props.t('repositories.menu', { name: entry.name })}
                        disabled={props.busy}
                        tabIndex={actionTabIndex}
                        floating
                      >
                        {selected && props.menuOpen ? props.menuContent : null}
                      </MoreActionsMenu>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </Section>
    </div>
  )
}
