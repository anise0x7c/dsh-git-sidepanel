/**
 * Repository and branch picker rendered in the shared floating operation panel.
 *
 * Every row applies at once and the panel stays open, so the next choice can
 * follow: a repository row switches the panel, a branch row checks out, and
 * the lists refresh in place. The checked-out branch row stays marked but is
 * unavailable. One filter narrows both columns, and each list is a single tab
 * stop whose available rows the arrow keys, Home and End move through.
 */

import * as React from 'react'
import { useRef, useState } from 'react'
import { CloseIcon } from '../../icons.tsx'
import controls from '../../styles/controls.module.css'
import { cx } from '../../styles/cx.ts'
import forms from '../../styles/forms.module.css'
import type { BranchInfo, Failure, RemoteBranchInfo, RepositoryEntry } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import { FloatingPanel } from '../FloatingPanel.tsx'
import type { PickerBranchChoice } from '../picker-branches.ts'
import { PickerColumn } from './PickerColumn.tsx'
import picker from './PickerPanel.module.css'
import { branchColumn, repositoryColumn } from './picker-entries.tsx'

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
    const selector = 'button[data-picker-row]:not([disabled])'
    const first =
      repositoryListRef.current?.querySelector<HTMLButtonElement>(selector) ??
      branchListRef.current?.querySelector<HTMLButtonElement>(selector)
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
