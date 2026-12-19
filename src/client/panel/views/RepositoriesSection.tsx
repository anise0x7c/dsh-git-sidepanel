/**
 * The Repositories partition: the discovered repositories, their selection
 * state, truncation and failure notes, and the switch into one repository.
 */

import * as React from 'react'
import { errorText } from '../../git/format.ts'
import { CheckIcon } from '../../icons.tsx'
import controls from '../../styles/controls.module.css'
import { cx } from '../../styles/cx.ts'
import states from '../../styles/states.module.css'
import type { Failure, RepositoryEntry } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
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
  /** Switch to one repository. */
  readonly onSelect: (repoId: string) => void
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
        {props.truncated ? <div className={states.note}>{t('repositories.truncated')}</div> : null}
        {props.repositories.length === 0 ? null : (
          <div className={classes.list} role='listbox' aria-label={t('sections.repositories')}>
            {props.repositories.map((entry) => {
              const selected = entry.repoId === props.selectedRepoId
              const path = entry.relativePath === '' ? entry.root : entry.relativePath
              return (
                <button
                  key={entry.repoId}
                  type='button'
                  role='option'
                  aria-selected={selected}
                  disabled={props.busy}
                  title={entry.root}
                  className={cx(controls.row, classes.repoRow)}
                  onClick={() => props.onSelect(entry.repoId)}
                >
                  <span className={classes.repoMarker} aria-hidden='true'>
                    {selected ? <CheckIcon size={12} /> : null}
                  </span>
                  <span className={classes.repoName}>{entry.name}</span>
                  <span className={classes.repoPath}>{path}</span>
                </button>
              )
            })}
          </div>
        )}
      </Section>
    </div>
  )
}
