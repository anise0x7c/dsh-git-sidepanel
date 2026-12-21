/**
 * Branch, tag and remote reference pickers of the Source Control menu, shared
 * by the merge, rebase, checkout, delete and create-branch-from submenus.
 */

import * as React from 'react'
import { Fragment } from 'react'
import { CloudIcon, TagIcon } from '../../icons.tsx'
import { MenuItem, MenuNote } from '../menu-popover.tsx'
import { failureNote, listRows } from './ScmMenuParts.tsx'
import type {
  ScmCreateFromOptions,
  ScmLocalBranchOptions,
  ScmRefOptions,
} from './scm-menu-types.ts'

/**
 * Render local and remote branches for merge, rebase and create-from pickers.
 * The remote-tracking branches sit under their own heading, like the branch
 * picker. A failed branch read covers both lists because one RPC fills them.
 * @param options - lists and command.
 * @returns rows or a note.
 */
export function refRows(options: ScmRefOptions): React.ReactNode {
  const { t, branches, remoteBranches } = options
  const failure = branches.failure ?? remoteBranches.failure
  if (failure !== null) return failureNote(t, failure, options.onRetry)
  if (!branches.loaded || !remoteBranches.loaded) return <MenuNote>{t('branch.loading')}</MenuNote>
  const locals = branches.items.filter((branch) => !(options.excludeCurrent && branch.current))
  const remotes = remoteBranches.items
  if (locals.length === 0 && remotes.length === 0) return <MenuNote>{t('branch.empty')}</MenuNote>
  const rows: React.ReactNode[] = locals.map((branch) => (
    <MenuItem
      key={`local:${branch.name}`}
      label={branch.name}
      disabled={options.disabled}
      onSelect={() => options.onPick(branch.name)}
    />
  ))
  if (remotes.length > 0) {
    rows.push(<MenuNote key='remote-heading'>{t('branch.remoteHeading')}</MenuNote>)
    for (const branch of remotes) {
      rows.push(
        <MenuItem
          key={`remote:${branch.name}`}
          label={branch.name}
          check={<CloudIcon size={12} />}
          disabled={options.disabled}
          onSelect={() => options.onPick(branch.name)}
        />,
      )
    }
  }
  return rows
}

/**
 * Render the refs Create Branch from offers: local branches, remote-tracking
 * branches and tags, each family under its own heading. A failed or empty
 * family keeps the other families usable.
 * @param options - lists and the form opener.
 * @returns rows or notes.
 */
export function createBranchFromRows(options: ScmCreateFromOptions): React.ReactNode {
  const { t, tags } = options
  const tagRows: React.ReactNode[] = [
    <MenuNote key='tags-heading'>{t('scm.tagsHeading')}</MenuNote>,
  ]
  if (tags.failure !== null) {
    tagRows.push(
      <Fragment key='tags-failure'>{failureNote(t, tags.failure, options.onRetry)}</Fragment>,
    )
  } else if (!tags.loaded || (tags.loading && tags.items.length === 0)) {
    tagRows.push(<MenuNote key='tags-loading'>{t('loading')}</MenuNote>)
  } else if (tags.items.length === 0) {
    tagRows.push(<MenuNote key='tags-empty'>{t('scm.noTags')}</MenuNote>)
  } else {
    for (const tag of tags.items) {
      tagRows.push(
        <MenuItem
          key={`tag:${tag}`}
          label={tag}
          check={<TagIcon size={12} />}
          disabled={options.originate}
          onSelect={() => options.onPick(tag)}
        />,
      )
    }
  }
  return (
    <>
      {refRows({
        t,
        branches: options.branches,
        remoteBranches: options.remoteBranches,
        excludeCurrent: false,
        disabled: options.originate,
        onRetry: options.onRetry,
        onPick: options.onPick,
      })}
      {...tagRows}
    </>
  )
}

/**
 * Render a local-branch picker that may hide the checked-out branch.
 * @param options - list state and command.
 * @returns rows or a note.
 */
export function localBranchRows(options: ScmLocalBranchOptions): React.ReactNode {
  const { t, list } = options
  const visible = options.excludeCurrent
    ? { ...list, items: list.items.filter((branch) => !branch.current) }
    : list
  return listRows({
    t,
    list: visible,
    loadingLabel: t('branch.loading'),
    emptyLabel: t('branch.empty'),
    onRetry: options.onRetry,
    render: (branch) => (
      <MenuItem
        key={branch.name}
        label={branch.name}
        disabled={options.disabled || (options.excludeCurrent && branch.current)}
        onSelect={() => options.onPick(branch.name)}
      />
    ),
  })
}
