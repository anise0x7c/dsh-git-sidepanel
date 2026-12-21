/**
 * Column builders of the toolbar picker: filter repositories and branches into
 * rows, headings and notes while keeping the picker model's callbacks.
 */

import * as React from 'react'
import { errorText } from '../../git/format.ts'
import {
  ArchiveIcon,
  CloudIcon,
  GitBranchIcon,
  RepoIcon,
  RepoSelectedIcon,
  WorktreeIcon,
} from '../../icons.tsx'
import type { RepositoryEntry } from '../../types/domain.ts'
import { matchesPickerFilter, pickerParentPath } from '../picker-filter.ts'
import { type PickerColumnContent, type PickerItem, PickerNote } from './PickerColumn.tsx'
import type { PickerPanelProps } from './PickerPanel.tsx'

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
 * Build the repository column for the current filter.
 * @param props - picker panel props.
 * @param query - lowercased filter text.
 * @returns rows, notes and count of the repository column.
 */
export function repositoryColumn(props: PickerPanelProps, query: string): PickerColumnContent {
  const t = props.t
  const model = props.model
  const items: PickerItem[] = []
  const notes: React.ReactNode[] = []
  const tailNotes: React.ReactNode[] = []
  for (const entry of model.repositories) {
    if (!matchesPickerFilter(query, entry.name, entry.relativePath)) continue
    const current = entry.repoId === model.selectedRepoId
    items.push({
      kind: 'row',
      key: entry.repoId,
      label: entry.name,
      hint: pickerParentPath(entry.relativePath),
      title: entry.root,
      icon: repositoryIcon(entry, current),
      current,
      disabled: false,
      select: () => model.onSelectRepository(entry.repoId),
    })
  }
  if (model.repositoryFailure !== null) {
    notes.push(
      <PickerNote
        key='failure'
        text={errorText(t, model.repositoryFailure)}
        retry={{ label: t('retry'), run: model.onRetryRepositories }}
      />,
    )
  } else if (model.repositoryLoading && model.repositories.length === 0) {
    notes.push(<PickerNote key='loading' text={t('repositories.loading')} />)
  }
  if (model.repositoryTruncated) {
    tailNotes.push(<PickerNote key='truncated' text={t('repositories.truncated')} />)
  }
  if (items.length > 0) return { items, notes, tailNotes, count: items.length }
  if (query !== '' && model.repositories.length > 0) {
    notes.push(<PickerNote key='no-match' text={t('picker.noMatches')} />)
  } else if (
    model.repositories.length === 0 &&
    model.repositoryFailure === null &&
    !model.repositoryLoading
  ) {
    notes.push(<PickerNote key='empty' text={t('noRepo.title')} />)
  }
  return { items, notes, tailNotes, count: null }
}

/**
 * Build the branch column for the current filter.
 * @param props - picker panel props.
 * @param query - lowercased filter text.
 * @returns rows, notes and count of the branch column.
 */
export function branchColumn(props: PickerPanelProps, query: string): PickerColumnContent {
  const t = props.t
  const model = props.model
  const notes: React.ReactNode[] = []
  const tailNotes: React.ReactNode[] = []
  if (model.branchFailure !== null) {
    notes.push(
      <PickerNote
        key='failure'
        text={errorText(t, model.branchFailure)}
        retry={{ label: t('retry'), run: model.onRetryBranches }}
      />,
    )
    return { items: [], notes, tailNotes, count: null }
  }
  if (model.branches === null || model.remoteBranches === null) {
    notes.push(<PickerNote key='loading' text={t('branch.loading')} />)
    return { items: [], notes, tailNotes, count: null }
  }
  const items: PickerItem[] = []
  const local = model.branches.filter((branch) => matchesPickerFilter(query, branch.name))
  const remote = model.remoteBranches.filter((branch) => matchesPickerFilter(query, branch.name))
  for (const branch of local) {
    items.push({
      kind: 'row',
      key: branch.name,
      label: branch.name,
      hint: null,
      title: branch.name,
      icon: <GitBranchIcon size={14} />,
      current: branch.current === true,
      disabled: branch.current === true,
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
        disabled: false,
        select: () =>
          model.onSelectBranch({ kind: 'remote', remote: branch.remote, branch: branch.branch }),
      })
    }
  }
  const rows = local.length + remote.length
  if (rows === 0) {
    notes.push(
      <PickerNote key='empty' text={query === '' ? t('branch.empty') : t('picker.noMatches')} />,
    )
    return { items, notes, tailNotes, count: null }
  }
  if (local.length === 0 && query === '') {
    notes.push(<PickerNote key='local-empty' text={t('branch.empty')} />)
  }
  return { items, notes, tailNotes, count: rows }
}
