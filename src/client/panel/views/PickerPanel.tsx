/**
 * Repository and branch picker rendered in the shared floating operation panel.
 *
 * Every row applies at once and the panel stays open, so the next choice can
 * follow: a repository row switches the panel, a branch row checks out, and
 * the lists refresh in place. One filter narrows both columns, and each list
 * is a single tab stop whose rows the arrow keys, Home and End move through.
 */

import * as React from 'react'
import { useRef, useState } from 'react'
import { errorText } from '../../git/format.ts'
import {
  ArchiveIcon,
  CheckIcon,
  CloseIcon,
  CloudIcon,
  GitBranchIcon,
  RepoIcon,
  RepoSelectedIcon,
  WorktreeIcon,
} from '../../icons.tsx'
import controls from '../../styles/controls.module.css'
import { cx } from '../../styles/cx.ts'
import forms from '../../styles/forms.module.css'
import type { BranchInfo, Failure, RemoteBranchInfo, RepositoryEntry } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import { FloatingPanel } from '../FloatingPanel.tsx'
import type { PickerBranchChoice } from '../picker-branches.ts'
import picker from './PickerPanel.module.css'

/** Inputs owned by the toolbar picker prompt. */
export interface PickerPanelModel {
  /** Discovered repositories in display order. */
  readonly repositories: readonly RepositoryEntry[]
  /** Applied Host-assigned repository identity, or null. */
  readonly selectedRepoId: string | null
  /** Whether repository discovery is loading. */
  readonly repositoryLoading: boolean
  /** Failed repository discovery, if any. */
  readonly repositoryFailure: Failure | null
  /** Whether repository discovery left the list incomplete. */
  readonly repositoryTruncated: boolean
  /** Whether the applied repository can show its branches. */
  readonly hasRepository: boolean
  /** Local branch list, or null before it has loaded. */
  readonly branches: readonly BranchInfo[] | null
  /** Remote-tracking branch list, or null before it has loaded. */
  readonly remoteBranches: readonly RemoteBranchInfo[] | null
  /** Whether the branch list is loading. */
  readonly branchLoading: boolean
  /** Failed branch-list read. */
  readonly branchFailure: Failure | null
  /** Switch the applied repository; the panel stays open. */
  readonly onSelectRepository: (repoId: string) => void
  /** Retry repository discovery. */
  readonly onRetryRepositories: () => void
  /** Check out one branch in the applied repository; the panel stays open. */
  readonly onSelectBranch: (branch: PickerBranchChoice) => void
  /** Retry the branch-list read. */
  readonly onRetryBranches: () => void
  /** Close the panel. */
  readonly onClose: () => void
}

/** Props of the toolbar picker panel. */
export interface PickerPanelProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Whether a write is running. */
  readonly busy: boolean
  /** Lists and callbacks owned by the panel. */
  readonly model: PickerPanelModel
}

/** One selectable row of a picker column. */
interface PickerRowItem {
  readonly kind: 'row'
  readonly key: string
  readonly label: string
  /** Dimmed secondary text, or null. */
  readonly hint: string | null
  readonly title: string
  readonly icon: React.ReactNode
  /** Whether the applied repository or branch is this row. */
  readonly current: boolean
  readonly select: () => void
}

/** One non-selectable group label inside a column. */
interface PickerHeadingItem {
  readonly kind: 'heading'
  readonly key: string
  readonly label: string
}

/** One entry of a picker column, in display order. */
type PickerItem = PickerRowItem | PickerHeadingItem

/**
 * Render the repository and branch picker panel.
 * @param props - picker panel props.
 * @returns the floating panel element.
 */
export function PickerPanel(props: PickerPanelProps): React.ReactElement {
  const t = props.t
  const model = props.model
  const [filter, setFilter] = useState('')
  const filterRef = useRef<HTMLInputElement | null>(null)
  const repositoryListRef = useRef<HTMLDivElement | null>(null)
  const branchListRef = useRef<HTMLDivElement | null>(null)
  const query = filter.trim().toLowerCase()
  const repositories = repositoryColumn(props, query)
  const branches = branchColumn(props, query)
  const enterLists = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== 'ArrowDown') return
    event.preventDefault()
    const first =
      repositoryListRef.current?.querySelector('button') ??
      branchListRef.current?.querySelector('button')
    first?.focus()
  }
  return (
    <FloatingPanel
      title={t('picker.label')}
      cancelLabel={t('action.close')}
      busy={props.busy}
      focusCancel={false}
      onCancel={model.onClose}
    >
      <div className={picker.pickerBody}>
        <div className={picker.pickerFilter}>
          <input
            className={cx(forms.dialogInput, picker.pickerInput)}
            type='text'
            value={filter}
            aria-label={t('picker.filter')}
            placeholder={t('picker.filter')}
            autoComplete='off'
            spellCheck={false}
            // biome-ignore lint/a11y/noAutofocus: the picker opens to type a filter, so its field takes focus instead of Close.
            autoFocus
            ref={filterRef}
            onChange={(event) => setFilter(event.target.value)}
            onKeyDown={enterLists}
          />
          {filter === '' ? null : (
            <button
              type='button'
              className={cx(controls.iconBtn, controls.rowAction, picker.pickerClear)}
              aria-label={t('picker.clear')}
              onClick={() => {
                setFilter('')
                filterRef.current?.focus()
              }}
            >
              <CloseIcon size={12} />
            </button>
          )}
        </div>
        <div className={picker.pickerColumns}>
          <PickerColumn
            label={t('sections.repositories')}
            heading={t('sections.repositories')}
            count={repositories.count}
            items={repositories.items}
            notes={repositories.notes}
            tailNotes={repositories.tailNotes}
            disabled={props.busy}
            filterRef={filterRef}
            listRef={repositoryListRef}
          />
          {model.hasRepository ? (
            <PickerColumn
              label={t('branch.heading')}
              heading={t('branch.heading')}
              count={branches.count}
              items={branches.items}
              notes={branches.notes}
              tailNotes={branches.tailNotes}
              disabled={props.busy}
              filterRef={filterRef}
              listRef={branchListRef}
            />
          ) : null}
        </div>
      </div>
    </FloatingPanel>
  )
}

/** Props of one picker column. */
interface PickerColumnProps {
  /** Accessible name of the column's group. */
  readonly label: string
  /** Visible column heading. */
  readonly heading: string
  /** Number of selectable rows, or null while the list is unavailable. */
  readonly count: number | null
  /** Rows and group labels in display order. */
  readonly items: readonly PickerItem[]
  /** Notes rendered above the rows. */
  readonly notes: readonly React.ReactNode[]
  /** Notes rendered below the rows. */
  readonly tailNotes: readonly React.ReactNode[]
  /** Whether a running write disables every row. */
  readonly disabled: boolean
  /** Filter field that ArrowUp from the first row returns to. */
  readonly filterRef: React.RefObject<HTMLInputElement | null>
  /** List element the filter's ArrowDown enters. */
  readonly listRef: React.RefObject<HTMLDivElement | null>
}

/**
 * Render one column: a counted heading and a bounded list whose rows are one
 * tab stop. The arrow keys, Home and End move the active row, and ArrowUp from
 * the first row returns to the filter field.
 * @param props - column props.
 * @returns the column element.
 */
function PickerColumn(props: PickerColumnProps): React.ReactElement {
  const [active, setActive] = useState(0)
  const rowRefs = useRef<(HTMLButtonElement | null)[]>([])
  const rows: number[] = []
  const positions: number[] = []
  props.items.forEach((item, index) => {
    if (item.kind !== 'row') return
    rows.push(index)
    positions.push(rows.length - 1)
  })
  const position = Math.min(active, rows.length - 1)
  const activeIndex = position < 0 ? -1 : (rows[position] ?? -1)
  const move = (event: React.KeyboardEvent<HTMLElement>): void => {
    let next = position
    if (event.key === 'ArrowDown') next = Math.min(position + 1, rows.length - 1)
    else if (event.key === 'ArrowUp') next = position - 1
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = rows.length - 1
    else return
    event.preventDefault()
    if (rows.length === 0) return
    if (next < 0) {
      props.filterRef.current?.focus()
      return
    }
    setActive(next)
    rowRefs.current[next]?.focus()
  }
  return (
    <fieldset className={picker.pickerSection} aria-label={props.label}>
      <div className={picker.pickerHeading}>
        <span>{props.heading}</span>
        {props.count === null ? null : <span className={picker.pickerCount}>{props.count}</span>}
      </div>
      <div className={picker.pickerList} ref={props.listRef}>
        {props.notes}
        {props.items.map((item, index) =>
          item.kind === 'heading' ? (
            <div key={item.key} className={picker.pickerGroup}>
              {item.label}
            </div>
          ) : (
            <button
              key={item.key}
              type='button'
              className={cx(controls.row, picker.pickerRow)}
              title={item.title}
              aria-current={item.current ? 'true' : undefined}
              tabIndex={index === activeIndex ? 0 : -1}
              disabled={props.disabled}
              ref={(node) => {
                rowRefs.current[positions[index] ?? 0] = node
              }}
              onKeyDown={move}
              onClick={() => {
                setActive(positions[index] ?? 0)
                item.select()
              }}
            >
              <span className={picker.pickerIcon}>{item.icon}</span>
              <span className={picker.pickerName}>{item.label}</span>
              {item.hint === null ? null : <span className={picker.pickerPath}>{item.hint}</span>}
              <span className={picker.pickerCheck}>
                {item.current ? <CheckIcon size={12} /> : null}
              </span>
            </button>
          ),
        )}
        {props.tailNotes}
      </div>
    </fieldset>
  )
}

/** One column's rows, notes and count. */
interface PickerColumnContent {
  readonly items: readonly PickerItem[]
  readonly notes: readonly React.ReactNode[]
  readonly tailNotes: readonly React.ReactNode[]
  readonly count: number | null
}

/**
 * Whether one value contains the filter text, case-insensitively.
 * @param query - lowercased filter text; empty matches everything.
 * @param values - values to search.
 * @returns true when no filter is active or one value matches.
 */
function matches(query: string, ...values: readonly string[]): boolean {
  if (query === '') return true
  return values.some((value) => value.toLowerCase().includes(query))
}

/**
 * Return the parent directory of a repository's relative path, so a nested
 * repository shows where it sits without repeating its own name.
 * @param relativePath - path below the Session directory, or the empty string.
 * @returns the parent path, or null when the repository sits at the top level.
 */
function parentPath(relativePath: string): string | null {
  const cut = relativePath.lastIndexOf('/')
  return cut <= 0 ? null : relativePath.slice(0, cut)
}

/**
 * Render one note with an optional retry action.
 * @param key - React key of the note.
 * @param text - note text.
 * @param retry - retry callback and its localized label, or null for a plain note.
 * @returns the note element.
 */
function note(
  key: string,
  text: string,
  retry: { readonly label: string; readonly run: () => void } | null = null,
): React.ReactElement {
  return (
    <div key={key} className={picker.pickerNote}>
      {text}
      {retry === null ? null : (
        <>
          {' '}
          <button type='button' className={controls.linkBtn} onClick={retry.run}>
            {retry.label}
          </button>
        </>
      )}
    </div>
  )
}

/**
 * Build the repository column for the current filter.
 * @param props - picker panel props.
 * @param query - lowercased filter text.
 * @returns rows, notes and count of the repository column.
 */
function repositoryColumn(props: PickerPanelProps, query: string): PickerColumnContent {
  const t = props.t
  const model = props.model
  const items: PickerItem[] = []
  const notes: React.ReactNode[] = []
  const tailNotes: React.ReactNode[] = []
  for (const entry of model.repositories) {
    if (!matches(query, entry.name, entry.relativePath)) continue
    const current = entry.repoId === model.selectedRepoId
    items.push({
      kind: 'row',
      key: entry.repoId,
      label: entry.name,
      hint: parentPath(entry.relativePath),
      title: entry.root,
      icon: repositoryIcon(entry, current),
      current,
      select: () => model.onSelectRepository(entry.repoId),
    })
  }
  if (model.repositoryFailure !== null) {
    notes.push(
      note('failure', errorText(t, model.repositoryFailure), {
        label: t('retry'),
        run: model.onRetryRepositories,
      }),
    )
  } else if (model.repositoryLoading && model.repositories.length === 0) {
    notes.push(note('loading', t('repositories.loading')))
  }
  if (model.repositoryTruncated) tailNotes.push(note('truncated', t('repositories.truncated')))
  if (items.length > 0) return { items, notes, tailNotes, count: items.length }
  if (query !== '' && model.repositories.length > 0) {
    notes.push(note('no-match', t('picker.noMatches')))
  } else if (
    model.repositories.length === 0 &&
    model.repositoryFailure === null &&
    !model.repositoryLoading
  ) {
    notes.push(note('empty', t('noRepo.title')))
  }
  return { items, notes, tailNotes, count: null }
}

/**
 * Pick the Code OSS glyph of one repository row.
 * @param entry - discovered repository.
 * @param current - whether the row is the applied repository.
 * @returns the row's leading icon.
 */
function repositoryIcon(entry: RepositoryEntry, current: boolean): React.ReactElement {
  if (entry.kind === 'submodule') return <ArchiveIcon size={14} />
  if (entry.kind === 'worktree') return <WorktreeIcon size={14} />
  return current ? <RepoSelectedIcon size={14} /> : <RepoIcon size={14} />
}

/**
 * Build the branch column for the current filter.
 * @param props - picker panel props.
 * @param query - lowercased filter text.
 * @returns rows, notes and count of the branch column.
 */
function branchColumn(props: PickerPanelProps, query: string): PickerColumnContent {
  const t = props.t
  const model = props.model
  const notes: React.ReactNode[] = []
  const tailNotes: React.ReactNode[] = []
  if (model.branchFailure !== null) {
    notes.push(
      note('failure', errorText(t, model.branchFailure), {
        label: t('retry'),
        run: model.onRetryBranches,
      }),
    )
    return { items: [], notes, tailNotes, count: null }
  }
  if (model.branches === null || model.remoteBranches === null) {
    notes.push(note('loading', t('branch.loading')))
    return { items: [], notes, tailNotes, count: null }
  }
  const items: PickerItem[] = []
  const local = model.branches.filter((branch) => matches(query, branch.name))
  const remote = model.remoteBranches.filter((branch) => matches(query, branch.name))
  for (const branch of local) {
    items.push({
      kind: 'row',
      key: branch.name,
      label: branch.name,
      hint: null,
      title: branch.name,
      icon: <GitBranchIcon size={14} />,
      current: branch.current === true,
      select: () => model.onSelectBranch({ kind: 'local', name: branch.name }),
    })
  }
  if (remote.length > 0) {
    items.push({ kind: 'heading', key: 'remote-heading', label: t('branch.remoteHeading') })
    for (const branch of remote) {
      items.push({
        kind: 'row',
        key: `remote:${branch.name}`,
        label: branch.name,
        hint: null,
        title: branch.name,
        icon: <CloudIcon size={14} />,
        current: false,
        select: () =>
          model.onSelectBranch({ kind: 'remote', remote: branch.remote, branch: branch.branch }),
      })
    }
  }
  const rows = local.length + remote.length
  if (rows === 0) {
    notes.push(note('empty', query === '' ? t('branch.empty') : t('picker.noMatches')))
    return { items, notes, tailNotes, count: null }
  }
  if (local.length === 0 && query === '') notes.push(note('local-empty', t('branch.empty')))
  return { items, notes, tailNotes, count: rows }
}
