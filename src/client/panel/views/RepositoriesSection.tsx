/**
 * The Repositories partition: the discovered repositories, their selection
 * state, truncation and failure notes, and the switch into one repository.
 */

import * as React from 'react'
import { errorText } from '../../git/format.ts'
import { buildRepositoryTree } from '../../git/repository-tree.ts'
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

/** Inset of the shared section header's chevron: its 2px header inset plus the toggle's 6px padding. */
const REPO_HEADER_CHEVRON_INSET = 8
/** Inset of the shared section header's title: the chevron inset plus its 14px glyph and 6px gap. */
const REPO_HEADER_TITLE_INSET = REPO_HEADER_CHEVRON_INSET + 14 + 6
/** Square side of the disclosure control, matching the shared row height. */
const REPO_DISCLOSURE_SIZE = 22
/** Top-level disclosure inset: the chevron's nesting column one step in, minus its glyph slot padding. */
const REPO_DISCLOSURE_INSET =
  REPO_HEADER_CHEVRON_INSET + ROW_INDENT - (REPO_DISCLOSURE_SIZE - 14) / 2
/** Top-level row inset: one nesting step inside the header title, like the Workspace's nested groups. */
const REPO_ROW_INSET = REPO_HEADER_TITLE_INSET + ROW_INDENT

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
 * Render the Repositories partition.
 * @param props - discovery state and handlers.
 * @returns the partition element.
 */
export function RepositoriesSection(props: RepositoriesSectionProps): React.ReactElement {
  const t = props.t
  const [collapsedRepoIds, setCollapsedRepoIds] = React.useState<ReadonlySet<string>>(
    () => new Set(),
  )
  const containsSession = props.repositories.some((entry) => entry.containsSession)
  const rows = buildRepositoryTree(props.repositories, { collapsed: collapsedRepoIds })
  const toggleCollapsed = (repoId: string): void => {
    setCollapsedRepoIds((current) => {
      const next = new Set(current)
      if (next.has(repoId)) next.delete(repoId)
      else next.add(repoId)
      return next
    })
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
            <div className={classes.list} role='listbox' aria-label={t('sections.repositories')}>
              {rows.map(({ entry, depth, hasChildren, collapsed }) => {
                const selected = entry.repoId === props.selectedRepoId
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
                return (
                  <div
                    key={entry.repoId}
                    role='option'
                    aria-selected={selected}
                    aria-disabled={props.busy ? 'true' : undefined}
                    tabIndex={props.busy ? -1 : 0}
                    title={entry.root}
                    className={cx(controls.row, classes.repoRow)}
                    data-depth={String(depth)}
                    style={{
                      paddingLeft: `${REPO_ROW_INSET + ROW_INDENT * depth}px`,
                    }}
                    onClick={() => {
                      if (!props.busy) props.onSelect(entry.repoId)
                    }}
                    onContextMenu={(event) => {
                      event.preventDefault()
                      if (!props.busy) props.onToggleMenu(entry.repoId, true)
                    }}
                    onKeyDown={(event) => {
                      if (event.key !== 'Enter' && event.key !== ' ') return
                      event.preventDefault()
                      if (!props.busy) props.onSelect(entry.repoId)
                    }}
                  >
                    {hasChildren ? (
                      <button
                        type='button'
                        className={classes.disclosure}
                        style={{ left: `${REPO_DISCLOSURE_INSET + ROW_INDENT * depth}px` }}
                        aria-label={disclosureLabel}
                        aria-expanded={!collapsed}
                        title={disclosureLabel}
                        disabled={props.busy}
                        onClick={(event) => {
                          event.stopPropagation()
                          if (!props.busy) toggleCollapsed(entry.repoId)
                        }}
                        onKeyDown={(event) => {
                          if (event.key !== 'Enter' && event.key !== ' ') return
                          event.stopPropagation()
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
                    <span
                      className={cx(controls.rowIcon, selected && classes.repoSelectedIcon)}
                      aria-hidden='true'
                    >
                      {icon}
                    </span>
                    <span className={controls.fileName}>{entry.name}</span>
                    {/* biome-ignore lint/a11y/noStaticElementInteractions: the action strip only stops its controls' Enter and Space from activating the enclosing row. */}
                    <div
                      className={classes.repoActions}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') event.stopPropagation()
                      }}
                    >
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
                        floating
                      >
                        {selected && props.menuOpen ? props.menuContent : null}
                      </MoreActionsMenu>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </Section>
    </div>
  )
}
