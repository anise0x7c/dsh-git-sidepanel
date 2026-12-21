/**
 * Lazy list pickers of the Source Control menu: remote names, stashes and
 * tags. Each renderer maps one list state through the shared list-row helper.
 */

import * as React from 'react'
import { CloudIcon, TagIcon } from '../../icons.tsx'
import { MenuItem } from '../menu-popover.tsx'
import { listRows } from './ScmMenuParts.tsx'
import type {
  ScmRemoteBranchOptions,
  ScmRemoteListOptions,
  ScmStashListOptions,
  ScmTagListOptions,
} from './scm-menu-types.ts'

/**
 * Render one configured-remote picker.
 * @param options - list state and command.
 * @returns rows or a note.
 */
export function remoteRows(options: ScmRemoteListOptions): React.ReactNode {
  const { t, list } = options
  return listRows({
    t,
    list,
    loadingLabel: t('remote.loading'),
    emptyLabel: t('scm.noRemotes'),
    onRetry: options.onRetry,
    render: (remote) => (
      <MenuItem
        key={remote.name}
        label={remote.name}
        disabled={options.disabled}
        onSelect={() => options.onPick(remote.name)}
      />
    ),
  })
}

/**
 * Render one stash picker; the subject names the row and the selector is its
 * tooltip, so both remain readable inside the narrow menu.
 * @param options - list state and command.
 * @returns rows or a note.
 */
export function stashRows(options: ScmStashListOptions): React.ReactNode {
  const { t, list } = options
  return listRows({
    t,
    list,
    loadingLabel: t('stash.loading'),
    emptyLabel: t('scm.noStashes'),
    onRetry: options.onRetry,
    render: (entry) => (
      <MenuItem
        key={entry.ref}
        label={entry.message === '' ? entry.ref : entry.message}
        title={entry.ref}
        disabled={options.disabled}
        onSelect={() => options.onPick(entry)}
      />
    ),
  })
}

/**
 * Render one tag picker.
 * @param options - list state and command.
 * @returns rows or a note.
 */
export function tagRows(options: ScmTagListOptions): React.ReactNode {
  const { t, list } = options
  return listRows({
    t,
    list,
    loadingLabel: t('loading'),
    emptyLabel: t('scm.noTags'),
    onRetry: options.onRetry,
    render: (tag) => (
      <MenuItem
        key={tag}
        label={tag}
        check={<TagIcon size={12} />}
        disabled={options.disabled}
        onSelect={() => options.onPick(tag)}
      />
    ),
  })
}

/**
 * Render one remote-tracking branch picker.
 * @param options - list state and command.
 * @returns rows or a note.
 */
export function remoteBranchRows(options: ScmRemoteBranchOptions): React.ReactNode {
  const { t, list } = options
  return listRows({
    t,
    list,
    loadingLabel: t('branch.loading'),
    emptyLabel: t('scm.noRemoteBranches'),
    onRetry: options.onRetry,
    render: (branch) => (
      <MenuItem
        key={branch.name}
        label={branch.name}
        check={<CloudIcon size={12} />}
        disabled={options.disabled}
        onSelect={() => options.onPick(branch)}
      />
    ),
  })
}
