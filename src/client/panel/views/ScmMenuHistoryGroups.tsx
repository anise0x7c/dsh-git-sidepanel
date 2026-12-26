/**
 * History-related Source Control menu groups: View & Sort, Commit, Changes and
 * Stash. They render from one row context and keep the menu's command wiring.
 */

import * as React from 'react'
import { useState } from 'react'
import { MenuItem, MenuSeparator } from '../menu-popover.tsx'
import { abortMergeEnabled, abortRebaseEnabled, undoCommitEnabled } from '../scm-menu.ts'
import { stashRows } from './ScmMenuListRows.tsx'
import { ScmGroup } from './ScmMenuParts.tsx'
import type { ScmMenuRowContext } from './scm-menu-types.ts'

/**
 * Build the Workspace-only View & Sort rows.
 * @param context - menu row context.
 * @returns the view, order and separator rows.
 */
export function scmSortRows(context: ScmMenuRowContext): React.ReactNode[] {
  const { t, commands, view, sort } = context
  return [
    context.checkedItem('scm-sort-tree', t('scm.viewAsTree'), view === 'tree', () =>
      commands.run('chooseView', 'tree'),
    ),
    context.checkedItem('scm-sort-list', t('scm.viewAsList'), view === 'list', () =>
      commands.run('chooseView', 'list'),
    ),
    <MenuSeparator key='view-sort-sep' />,
    context.checkedItem('scm-sort-name', t('scm.sortName'), sort === 'name', () =>
      commands.run('chooseSort', 'name'),
    ),
    context.checkedItem('scm-sort-path', t('scm.sortPath'), sort === 'path', () =>
      commands.run('chooseSort', 'path'),
    ),
    context.checkedItem('scm-sort-status', t('scm.sortStatus'), sort === 'status', () =>
      commands.run('chooseSort', 'status'),
    ),
  ]
}

/**
 * Render the Commit group of the Source Control menu.
 * @param context - menu row context.
 * @returns the Commit group.
 */
export function scmCommitGroup(context: ScmMenuRowContext): React.ReactElement {
  const { t, commands, availability } = context
  return (
    <ScmGroup key='commit' label={t('scm.commit')}>
      {context.commitItem('commit', t('commit.action'))}
      {context.commitItem('commit-staged', t('commit.staged'))}
      {context.commitItem('commit-all', t('commit.all'))}
      <MenuSeparator key='commit-sep-undo' />
      <MenuItem
        key='undo-commit'
        label={t('commit.undo')}
        disabled={!undoCommitEnabled(availability)}
        onSelect={() => commands.run('undoCommit')}
      />
      <MenuItem
        key='abort-rebase'
        label={t('commit.abortRebase')}
        disabled={!abortRebaseEnabled(availability)}
        onSelect={() => commands.run('abortRebase')}
      />
      <MenuItem
        key='abort-merge'
        label={t('commit.abortMerge')}
        disabled={!abortMergeEnabled(availability)}
        onSelect={() => commands.run('abortMerge')}
      />
      <MenuSeparator key='commit-sep-amend' />
      {context.commitItem('amend', t('commit.amend'))}
      {context.commitItem('amend-staged', t('commit.amendStaged'))}
      {context.commitItem('amend-all', t('commit.amendAll'))}
      <MenuSeparator key='commit-sep-signoff' />
      {context.commitItem('signoff', t('commit.signoff'))}
      {context.commitItem('signoff-staged', t('commit.signoffStaged'))}
      {context.commitItem('signoff-all', t('commit.signoffAll'))}
    </ScmGroup>
  )
}

/**
 * Render the Changes group of the Source Control menu.
 * @param context - menu row context.
 * @returns the Changes group.
 */
export function scmChangesGroup(context: ScmMenuRowContext): React.ReactElement {
  const { t, commands, availability } = context
  const blocked = availability.blocked
  const repo = availability.repo
  return (
    <ScmGroup key='changes' label={t('scm.changes')}>
      {context.item(
        'stage-all',
        t('actions.stageAll'),
        () => commands.run('stageAllChanges'),
        blocked || !repo || !availability.changed,
      )}
      {context.item(
        'unstage-all',
        t('actions.unstageAll'),
        () => commands.run('unstageAllChanges'),
        blocked || !repo || !availability.staged,
      )}
      {context.item(
        'discard-all',
        t('actions.discardAll'),
        () => commands.run('discardAllChanges'),
        blocked || !repo || !availability.changed,
      )}
    </ScmGroup>
  )
}

/** The expanded Stash submenu contents; one stash picker stays open at a time. */
function StashPickerRows(props: {
  /** Menu row context. */
  readonly context: ScmMenuRowContext
}): React.ReactElement {
  const context = props.context
  const { t, commands, availability, data } = context
  const blocked = availability.blocked
  const repo = availability.repo
  const [openPicker, setOpenPicker] = useState<string | null>(null)
  const picker = (key: string, label: string, rows: React.ReactNode): React.ReactElement => (
    <ScmGroup
      key={key}
      label={label}
      expanded={openPicker === key}
      onToggle={() => setOpenPicker((current) => (current === key ? null : key))}
    >
      {rows}
    </ScmGroup>
  )
  return (
    <>
      {context.stashItem('stash', t('stash.stash'), () => commands.run('stash'), false)}
      {context.stashItem(
        'stash-untracked',
        t('stash.includeUntracked'),
        () => commands.run('stashUntracked'),
        false,
      )}
      {context.stashItem(
        'stash-staged',
        t('stash.staged'),
        () => commands.run('stashStaged'),
        !availability.staged,
      )}
      {context.stashItem(
        'stash-apply-latest',
        t('stash.applyLatest'),
        () => commands.run('applyLatestStash'),
        data.stashes.items.length === 0,
      )}
      {picker(
        'stash-apply',
        t('stash.apply'),
        stashRows({
          t,
          list: data.stashes,
          disabled: blocked || !repo,
          onRetry: context.retry,
          onPick: (entry) => commands.run('applyStash', entry.ref),
        }),
      )}
      {context.stashItem(
        'stash-pop-latest',
        t('stash.popLatest'),
        () => commands.run('popLatestStash'),
        data.stashes.items.length === 0,
      )}
      {picker(
        'stash-pop',
        t('stash.pop'),
        stashRows({
          t,
          list: data.stashes,
          disabled: blocked || !repo,
          onRetry: context.retry,
          onPick: (entry) => commands.run('popStash', entry.ref),
        }),
      )}
      {picker(
        'stash-drop',
        t('stash.drop'),
        stashRows({
          t,
          list: data.stashes,
          disabled: blocked || !repo,
          onRetry: context.retry,
          onPick: (entry) => commands.run('dropStash', entry.ref),
        }),
      )}
      {context.stashItem(
        'stash-drop-all',
        t('stash.dropAll'),
        () => commands.run('dropAllStashes'),
        data.stashes.items.length === 0,
      )}
      {picker(
        'stash-view',
        t('stash.view'),
        stashRows({
          t,
          list: data.stashes,
          disabled: blocked || !repo,
          onRetry: context.retry,
          onPick: (entry) => commands.run('viewStash', entry),
        }),
      )}
    </>
  )
}

/**
 * Render the Stash group of the Source Control menu.
 * @param context - menu row context.
 * @returns the Stash group.
 */
export function scmStashGroup(context: ScmMenuRowContext): React.ReactElement {
  return (
    <ScmGroup key='stash' label={context.t('scm.stash')}>
      <StashPickerRows context={context} />
    </ScmGroup>
  )
}
