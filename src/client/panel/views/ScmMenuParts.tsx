/**
 * Shared building blocks of the Source Control menu: in-place disclosure
 * groups, failure notes, lazy-list rendering and the row helper factory.
 */

import * as React from 'react'
import { useState } from 'react'
import { errorText } from '../../git/format.ts'
import controls from '../../styles/controls.module.css'
import type { Failure } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { CommitMode } from '../commit-mode.ts'
import type { ScmCommandsState } from '../hooks/useScmCommands.ts'
import { MenuDisclosure, MenuGroup, MenuItem, MenuNote } from '../menu-popover.tsx'
import type { ScmListState } from '../scm-lists.ts'
import type { ScmAvailability } from '../scm-menu.ts'
import { commitModeEnabled } from '../scm-menu.ts'
import type { ScmRowHelpers } from './scm-menu-types.ts'

/** Props of one in-place disclosure and its group. */
interface ScmGroupProps {
  /** Visible row text, reused as the group's accessible name. */
  readonly label: string
  /** Rows revealed while the group is expanded. */
  readonly children?: React.ReactNode
  /** Controlled expanded state; omitted keeps the group's local state. */
  readonly expanded?: boolean
  /** Toggle the group; omitted flips its local state. */
  readonly onToggle?: () => void
}

/**
 * Render a disclosure row and, while expanded, its in-place group.
 * @param props - group props.
 * @returns the disclosure and optional group.
 */
export function ScmGroup(props: ScmGroupProps): React.ReactElement {
  const [localExpanded, setLocalExpanded] = useState(false)
  const expanded = props.expanded ?? localExpanded
  const toggle =
    props.onToggle ??
    (() => {
      setLocalExpanded((value) => !value)
    })
  return (
    <>
      <MenuDisclosure label={props.label} expanded={expanded} onToggle={toggle} />
      {expanded ? <MenuGroup label={props.label}>{props.children}</MenuGroup> : null}
    </>
  )
}

/**
 * Render a failed read's note and its retry link.
 * @param t - locale binder.
 * @param failure - failed read.
 * @param onRetry - re-read every menu list.
 * @returns the note element.
 */
export function failureNote(
  t: LocaleBinder,
  failure: Failure,
  onRetry: () => void,
): React.ReactElement {
  return (
    <MenuNote>
      {errorText(t, failure)}{' '}
      <button type='button' className={controls.linkBtn} onClick={onRetry}>
        {t('retry')}
      </button>
    </MenuNote>
  )
}

/** Shared inputs of the small list renderers. */
export interface ScmListOptions<Item> {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** List state to render. */
  readonly list: ScmListState<Item>
  /** Note shown before the first answer and while an empty list reloads. */
  readonly loadingLabel: string
  /** Note shown when the read succeeded with no rows. */
  readonly emptyLabel: string
  /** Re-read every menu list. */
  readonly onRetry: () => void
  /** Render one row; it must carry a key. */
  readonly render: (item: Item) => React.ReactNode
}

/**
 * Render one lazy list: loading note, failure note with retry, empty note, or
 * its rows.
 * @param options - list state and row renderer.
 * @returns rows or a note.
 */
export function listRows<Item>(options: ScmListOptions<Item>): React.ReactNode {
  const { list, t } = options
  if (list.failure !== null) return failureNote(t, list.failure, options.onRetry)
  if (!list.loaded || (list.loading && list.items.length === 0)) {
    return <MenuNote>{options.loadingLabel}</MenuNote>
  }
  if (list.items.length === 0) return <MenuNote>{options.emptyLabel}</MenuNote>
  return list.items.map(options.render)
}

/**
 * Build the row helpers for one Source Control menu render.
 * @param commands - menu command entry point.
 * @param availability - derived availability flags.
 * @returns item, checked-item, commit-item and stash-item builders.
 */
export function createScmRowHelpers(
  commands: ScmCommandsState,
  availability: ScmAvailability,
): ScmRowHelpers {
  const item = (
    key: string,
    label: string,
    onSelect: () => void,
    disabled: boolean,
  ): React.ReactElement => (
    <MenuItem key={key} label={label} disabled={disabled} onSelect={onSelect} />
  )
  const checkedItem = (
    key: string,
    label: string,
    checked: boolean,
    onSelect: () => void,
  ): React.ReactElement => (
    <MenuItem key={key} label={label} checked={checked} onSelect={onSelect} />
  )
  const commitItem = (mode: CommitMode, label: string): React.ReactElement => (
    <MenuItem
      key={mode}
      label={label}
      disabled={!commitModeEnabled(mode, availability)}
      onSelect={() => commands.run('commit', mode)}
    />
  )
  const stashItem = (
    key: string,
    label: string,
    onSelect: () => void,
    disabled: boolean,
  ): React.ReactElement =>
    item(key, label, onSelect, disabled || !availability.repo || availability.blocked)
  return { item, checkedItem, commitItem, stashItem }
}
