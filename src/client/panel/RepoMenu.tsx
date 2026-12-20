/**
 * Repository picker dropdown rendered under the toolbar's repository chip.
 */

import * as React from 'react'
import { errorText } from '../git/format.ts'
import controls from '../styles/controls.module.css'
import type { Failure, RepositoryEntry } from '../types/domain.ts'
import type { LocaleBinder } from '../types/dsh.ts'
import { MenuItem, MenuNote, MenuSurface } from './menu-popover.tsx'

/** Props of the repository picker dropdown. */
export interface RepoMenuProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Discovered repositories in display order. */
  readonly repositories: readonly RepositoryEntry[]
  /** Selected Host-assigned identity, or null. */
  readonly selectedRepoId: string | null
  /** Whether discovery is loading. */
  readonly loading: boolean
  /** Failed discovery request, if any. */
  readonly failure: Failure | null
  /** Whether a discovery limit truncated the list. */
  readonly truncated: boolean
  /** Whether switching is unavailable while a write runs. */
  readonly busy: boolean
  /** Switch to one repository. */
  readonly onSelect: (repoId: string) => void
  /** Retry discovery. */
  readonly onRetry: () => void
}

/**
 * Render the repository picker dropdown.
 * @param props - repository-menu props.
 * @returns the menu element.
 */
export function RepoMenu(props: RepoMenuProps): React.ReactElement {
  const t = props.t
  const items: React.ReactNode[] = []
  if (props.failure !== null) {
    items.push(
      <MenuNote key='failure'>
        {errorText(t, props.failure)}{' '}
        <button type='button' className={controls.linkBtn} onClick={props.onRetry}>
          {t('retry')}
        </button>
      </MenuNote>,
    )
  } else if (props.loading && props.repositories.length === 0) {
    items.push(<MenuNote key='loading'>{t('repositories.loading')}</MenuNote>)
  }
  if (props.repositories.length > 0) {
    items.push(
      ...props.repositories.map((entry) => (
        <MenuItem
          key={entry.repoId}
          label={entry.name}
          title={entry.root}
          checked={entry.repoId === props.selectedRepoId}
          disabled={props.busy || entry.repoId === props.selectedRepoId}
          onSelect={() => props.onSelect(entry.repoId)}
        />
      )),
    )
    if (props.truncated) {
      items.push(<MenuNote key='truncated'>{t('repositories.truncated')}</MenuNote>)
    }
  } else if (props.failure === null && !props.loading) {
    items.push(<MenuNote key='empty'>{t('noRepo.title')}</MenuNote>)
  }
  return <MenuSurface label={t('repositories.picker')}>{items}</MenuSurface>
}
