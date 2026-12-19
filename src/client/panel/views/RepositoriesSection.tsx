/**
 * The Repositories partition: the discovered repositories, their selection
 * state, truncation and failure notes, and the switch into one repository.
 */

import * as React from 'react'
import { errorText } from '../../git/format.ts'
import { buildRepositoryTree } from '../../git/repository-tree.ts'
import { CheckIcon, FolderIcon } from '../../icons.tsx'
import controls from '../../styles/controls.module.css'
import { cx } from '../../styles/cx.ts'
import menus from '../../styles/menus.module.css'
import states from '../../styles/states.module.css'
import type { Failure, RepositoryEntry } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import { MoreActionsMenu } from '../menu-popover.tsx'
import { ROW_INDENT } from '../rows.tsx'
import { Section } from '../Section.tsx'
import classes from './RepositoriesSection.module.css'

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
  /** Menu rows for the selected repository, shown while its menu is open. */
  readonly menuContent?: React.ReactNode
  /** Switch to one repository. */
  readonly onSelect: (repoId: string) => void
  /** Open or close one repository's actions menu. */
  readonly onToggleMenu: (repoId: string, open: boolean) => void
  /** Retry discovery. */
  readonly onRetry: () => void
}

/**
 * Render the Repositories partition.
 * @param props - discovery state and handlers.
 * @returns the partition element.
 */
export function RepositoriesSection(props: RepositoriesSectionProps): React.ReactElement {
  const t = props.t
  const containsSession = props.repositories.some((entry) => entry.containsSession)
  const rows = buildRepositoryTree(props.repositories)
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
              {rows.map(({ entry, depth }) => {
                const selected = entry.repoId === props.selectedRepoId
                const path = entry.relativePath === '' ? entry.root : entry.relativePath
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
                    style={{ paddingLeft: `${6 + ROW_INDENT * (depth + 1)}px` }}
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
                    {depth === 0 ? null : (
                      <span
                        className={classes.guides}
                        style={{
                          left: `${6 + ROW_INDENT}px`,
                          width: `${depth * ROW_INDENT}px`,
                        }}
                        aria-hidden='true'
                      />
                    )}
                    <span
                      className={cx(controls.rowIcon, selected && classes.repoMarker)}
                      aria-hidden='true'
                    >
                      {selected ? <CheckIcon size={12} /> : <FolderIcon size={16} />}
                    </span>
                    <span className={controls.fileName}>{entry.name}</span>
                    <span className={controls.fileDir}>{path}</span>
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
                )
              })}
            </div>
          )}
        </div>
      </Section>
    </div>
  )
}
