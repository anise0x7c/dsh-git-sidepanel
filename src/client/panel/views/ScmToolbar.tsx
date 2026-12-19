/**
 * The Workspace header's Source Control menu: the shared More actions trigger
 * plus every row of the SCM menu.
 *
 * The toolbar is presentational. GitPanel owns one `useScmActions` and passes
 * its state here, so the menu rows and the prompt that a row opens share one
 * vocabulary. Every submenu expands in place (`MenuDisclosure`/`MenuGroup`),
 * remote and ref pickers add a second level inside their group, and a list that
 * is loading or failed shows a note instead of blocking the rest of the menu.
 */

import * as React from 'react'
import { Fragment, useState } from 'react'
import { errorText } from '../../git/format.ts'
import { CloudIcon, TagIcon } from '../../icons.tsx'
import controls from '../../styles/controls.module.css'
import { cx } from '../../styles/cx.ts'
import menus from '../../styles/menus.module.css'
import type {
  BranchInfo,
  ChangeSort,
  ChangeView,
  Failure,
  RemoteBranchInfo,
  RemoteInfo,
  RepositoryStatus,
  StashEntry,
} from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { CommitMode } from '../commit-mode.ts'
import type { ScmCommandsState } from '../hooks/useScmCommands.ts'
import {
  MenuDisclosure,
  MenuGroup,
  MenuItem,
  MenuNote,
  MenuSeparator,
  MoreActionsMenu,
} from '../menu-popover.tsx'
import type { ScmListState, ScmMenuData } from '../scm-lists.ts'
import type { ScmCounts } from '../scm-menu.ts'
import {
  abortRebaseEnabled,
  commitModeEnabled,
  scmAvailability,
  undoCommitEnabled,
} from '../scm-menu.ts'

/** Props of the Source Control menu rows. */
export interface ScmMenuRowsProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Current busy operation name, or null. */
  readonly busy: string | null
  /** Repository summary, or null outside a repository. */
  readonly repo: RepositoryStatus | null
  /** File view every change group renders. */
  readonly view: ChangeView
  /** Change-list order every group renders. */
  readonly sort: ChangeSort
  /** Staged and unstaged counts. */
  readonly counts: ScmCounts
  /** Commit-message draft. */
  readonly message: string
  /** Lazy lists, loading flags and failures per submenu. */
  readonly lists: ScmMenuData
  /** Re-read every menu list; failed submenus offer this through their note. */
  readonly reload: () => void
  /** The menu's command entry point. */
  readonly commands: ScmCommandsState
  /**
   * Whether the Workspace-only View & Sort group is included; a repository
   * row's menu leaves it out because view and order belong to Workspace.
   */
  readonly includeViewSort?: boolean
  /**
   * Whether the final Show Output row is included; a repository row's menu
   * leaves it out because the log output belongs to the toolbar menu.
   */
  readonly includeShowOutput?: boolean
}

/** Props of the Source Control toolbar menu. */
export interface ScmToolbarProps extends ScmMenuRowsProps {
  /** Whether the toolbar menu is open; the panel owns the surface. */
  readonly open: boolean
  /** Open or close the toolbar menu. */
  readonly onOpenChange: (open: boolean) => void
}

/** Props of one in-place disclosure and its group. */
interface ScmGroupProps {
  /** Visible row text, reused as the group's accessible name. */
  readonly label: string
  /** Rows revealed while the group is expanded. */
  readonly children?: React.ReactNode
}

/**
 * Render a disclosure row and, while expanded, its in-place group.
 * @param props - group props.
 * @returns the disclosure and optional group.
 */
function ScmGroup(props: ScmGroupProps): React.ReactElement {
  const [expanded, setExpanded] = useState(false)
  return (
    <>
      <MenuDisclosure
        label={props.label}
        expanded={expanded}
        onToggle={() => setExpanded((value) => !value)}
      />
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
function failureNote(t: LocaleBinder, failure: Failure, onRetry: () => void): React.ReactElement {
  return (
    <MenuNote>
      {errorText(t, failure)}{' '}
      <button type='button' className={controls.linkBtn} onClick={onRetry}>
        {t('retry')}
      </button>
    </MenuNote>
  )
}

/** Shared inputs of the small list renderers below. */
interface ScmListOptions<Item> {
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
function listRows<Item>(options: ScmListOptions<Item>): React.ReactNode {
  const { list, t } = options
  if (list.failure !== null) return failureNote(t, list.failure, options.onRetry)
  if (!list.loaded || (list.loading && list.items.length === 0)) {
    return <MenuNote>{options.loadingLabel}</MenuNote>
  }
  if (list.items.length === 0) return <MenuNote>{options.emptyLabel}</MenuNote>
  return list.items.map(options.render)
}

/** Inputs of the merged local/remote reference picker. */
interface ScmRefOptions {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Local branches. */
  readonly branches: ScmListState<BranchInfo>
  /** Remote-tracking branches. */
  readonly remoteBranches: ScmListState<RemoteBranchInfo>
  /** Hide the checked-out local branch. */
  readonly excludeCurrent: boolean
  /** Disable every row. */
  readonly disabled: boolean
  /** Re-read every menu list. */
  readonly onRetry: () => void
  /** Run the group's command on the chosen ref name. */
  readonly onPick: (ref: string) => void
}

/**
 * Render local and remote branches for merge, rebase and create-from pickers.
 * The remote-tracking branches sit under their own heading, like the branch
 * picker. A failed branch read covers both lists because one RPC fills them.
 * @param options - lists and command.
 * @returns rows or a note.
 */
function refRows(options: ScmRefOptions): React.ReactNode {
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

/** Inputs of the create-branch-from reference picker. */
interface ScmCreateFromOptions {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Local branches. */
  readonly branches: ScmListState<BranchInfo>
  /** Remote-tracking branches. */
  readonly remoteBranches: ScmListState<RemoteBranchInfo>
  /** Tag names, listed after the branch refs under their own heading. */
  readonly tags: ScmListState<string>
  /** Disable every row; choosing one only opens the form. */
  readonly originate: boolean
  /** Re-read every menu list. */
  readonly onRetry: () => void
  /** Open the Create Branch from form for the chosen ref. */
  readonly onPick: (ref: string) => void
}

/**
 * Render the refs Create Branch from offers: local branches, remote-tracking
 * branches and tags, each family under its own heading. A failed or empty
 * family keeps the other families usable.
 * @param options - lists and the form opener.
 * @returns rows or notes.
 */
function createBranchFromRows(options: ScmCreateFromOptions): React.ReactNode {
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

/** Inputs of one remote-branch picker. */
interface ScmRemoteBranchOptions {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Remote-tracking branches. */
  readonly list: ScmListState<RemoteBranchInfo>
  /** Disable every row. */
  readonly disabled: boolean
  /** Re-read every menu list. */
  readonly onRetry: () => void
  /** Run the group's command on the chosen remote branch. */
  readonly onPick: (branch: RemoteBranchInfo) => void
}

/**
 * Render one remote-tracking branch picker.
 * @param options - list state and command.
 * @returns rows or a note.
 */
function remoteBranchRows(options: ScmRemoteBranchOptions): React.ReactNode {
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

/** Inputs of one remote-name picker. */
interface ScmRemoteListOptions {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Configured remotes. */
  readonly list: ScmListState<RemoteInfo>
  /** Disable every row. */
  readonly disabled: boolean
  /** Re-read every menu list. */
  readonly onRetry: () => void
  /** Run the group's command on the chosen remote name. */
  readonly onPick: (remote: string) => void
}

/**
 * Render one configured-remote picker.
 * @param options - list state and command.
 * @returns rows or a note.
 */
function remoteRows(options: ScmRemoteListOptions): React.ReactNode {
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

/** Inputs of one stash picker. */
interface ScmStashListOptions {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Stash entries, newest first. */
  readonly list: ScmListState<StashEntry>
  /** Disable every row. */
  readonly disabled: boolean
  /** Re-read every menu list. */
  readonly onRetry: () => void
  /** Run the group's command on the chosen stash. */
  readonly onPick: (entry: StashEntry) => void
}

/**
 * Render one stash picker; the subject names the row and the selector is its
 * tooltip, so both remain readable inside the narrow menu.
 * @param options - list state and command.
 * @returns rows or a note.
 */
function stashRows(options: ScmStashListOptions): React.ReactNode {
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

/** Inputs of one tag picker. */
interface ScmTagListOptions {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Tag names. */
  readonly list: ScmListState<string>
  /** Disable every row. */
  readonly disabled: boolean
  /** Re-read every menu list. */
  readonly onRetry: () => void
  /** Run the group's command on the chosen tag. */
  readonly onPick: (tag: string) => void
}

/**
 * Render one tag picker.
 * @param options - list state and command.
 * @returns rows or a note.
 */
function tagRows(options: ScmTagListOptions): React.ReactNode {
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

/** Inputs of the local-only branch picker. */
interface ScmLocalBranchOptions {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Local branches. */
  readonly list: ScmListState<BranchInfo>
  /** Hide the checked-out branch. */
  readonly excludeCurrent: boolean
  /** Disable every row. */
  readonly disabled: boolean
  /** Re-read every menu list. */
  readonly onRetry: () => void
  /** Run the group's command on the chosen branch. */
  readonly onPick: (branch: string) => void
}

/**
 * Render a local-branch picker that may hide the checked-out branch.
 * @param options - list state and command.
 * @returns rows or a note.
 */
function localBranchRows(options: ScmLocalBranchOptions): React.ReactNode {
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

/**
 * Render the rows of the Source Control menu for its current repository.
 * @param props - panel props and the action state GitPanel owns.
 * @returns the menu rows, without the popup surface around them.
 */
export function ScmMenuRows(props: ScmMenuRowsProps): React.ReactElement {
  const { t, commands } = props
  const data = props.lists
  const availability = scmAvailability({
    repo: props.repo,
    busy: props.busy,
    message: props.message,
    counts: props.counts,
  })
  const blocked = availability.blocked
  const repo = availability.repo
  const retry = props.reload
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
  ): React.ReactElement => item(key, label, onSelect, disabled || !repo || blocked)

  const sortRows: React.ReactNode[] = [
    checkedItem('scm-sort-tree', t('scm.viewAsTree'), props.view === 'tree', () =>
      commands.run('chooseView', 'tree'),
    ),
    checkedItem('scm-sort-list', t('scm.viewAsList'), props.view === 'list', () =>
      commands.run('chooseView', 'list'),
    ),
    <MenuSeparator key='view-sort-sep' />,
    checkedItem('scm-sort-name', t('scm.sortName'), props.sort === 'name', () =>
      commands.run('chooseSort', 'name'),
    ),
    checkedItem('scm-sort-path', t('scm.sortPath'), props.sort === 'path', () =>
      commands.run('chooseSort', 'path'),
    ),
    checkedItem('scm-sort-status', t('scm.sortStatus'), props.sort === 'status', () =>
      commands.run('chooseSort', 'status'),
    ),
  ]

  const checkoutGroup = (
    <ScmGroup key='checkout' label={t('scm.checkoutTo')}>
      <ScmGroup key='checkout-local' label={t('scm.localBranches')}>
        {listRows({
          t,
          list: data.branches,
          loadingLabel: t('branch.loading'),
          emptyLabel: t('branch.empty'),
          onRetry: retry,
          render: (branch) => (
            <MenuItem
              key={branch.name}
              label={branch.name}
              checked={branch.current}
              disabled={blocked || branch.current}
              onSelect={() => commands.run('checkout', branch.name)}
            />
          ),
        })}
      </ScmGroup>
      <ScmGroup key='checkout-remote' label={t('scm.remoteBranches')}>
        {remoteBranchRows({
          t,
          list: data.remoteBranches,
          disabled: blocked || !repo,
          onRetry: retry,
          onPick: (branch) => commands.run('checkoutRemote', branch),
        })}
      </ScmGroup>
      <ScmGroup key='checkout-tags' label={t('scm.tagsHeading')}>
        {tagRows({
          t,
          list: data.tags,
          disabled: blocked || !repo,
          onRetry: retry,
          onPick: (ref) => commands.run('checkoutRef', ref),
        })}
      </ScmGroup>
      {item(
        'checkout-commit',
        t('scm.checkoutCommit'),
        () => commands.run('checkoutCommit'),
        blocked || !repo,
      )}
    </ScmGroup>
  )

  const commitGroup = (
    <ScmGroup key='commit' label={t('scm.commit')}>
      {commitItem('commit', t('commit.action'))}
      {commitItem('commit-staged', t('commit.staged'))}
      {commitItem('commit-all', t('commit.all'))}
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
      <MenuSeparator key='commit-sep-amend' />
      {commitItem('amend', t('commit.amend'))}
      {commitItem('amend-staged', t('commit.amendStaged'))}
      {commitItem('amend-all', t('commit.amendAll'))}
      <MenuSeparator key='commit-sep-signoff' />
      {commitItem('signoff', t('commit.signoff'))}
      {commitItem('signoff-staged', t('commit.signoffStaged'))}
      {commitItem('signoff-all', t('commit.signoffAll'))}
    </ScmGroup>
  )

  const changesGroup = (
    <ScmGroup key='changes' label={t('scm.changes')}>
      {item(
        'stage-all',
        t('actions.stageAll'),
        () => commands.run('stageAllChanges'),
        blocked || !repo || !availability.changed,
      )}
      {item(
        'unstage-all',
        t('actions.unstageAll'),
        () => commands.run('unstageAllChanges'),
        blocked || !repo || !availability.staged,
      )}
      {item(
        'discard-all',
        t('actions.discardAll'),
        () => commands.run('discardAllChanges'),
        blocked || !repo || !availability.changed,
      )}
    </ScmGroup>
  )

  const remoteBlocked = blocked || !availability.branch || !availability.upstream
  const pullPushGroup = (
    <ScmGroup key='pull-push' label={t('scm.pullPush')}>
      {item('sync', t('remote.sync'), () => commands.run('sync'), remoteBlocked)}
      {item('pull-group', t('scm.pull'), () => commands.run('pull'), remoteBlocked)}
      {item('pull-rebase', t('remote.pullRebase'), () => commands.run('pullRebase'), remoteBlocked)}
      <ScmGroup key='pull-from' label={t('scm.pullFrom')}>
        {remoteBranchRows({
          t,
          list: data.remoteBranches,
          disabled: blocked || !availability.branch,
          onRetry: retry,
          onPick: (branch) => commands.run('pullFrom', branch),
        })}
      </ScmGroup>
      {item('push-group', t('scm.push'), () => commands.run('push'), remoteBlocked)}
      <ScmGroup key='push-to' label={t('scm.pushTo')}>
        {remoteRows({
          t,
          list: data.remotes,
          disabled: blocked || !availability.branch,
          onRetry: retry,
          onPick: (remote) => commands.run('pushTo', remote),
        })}
      </ScmGroup>
      {item('fetch', t('scm.fetch'), () => commands.run('fetch'), blocked || !repo)}
      {item('fetch-prune', t('scm.fetchPrune'), () => commands.run('fetchPrune'), blocked || !repo)}
      {item('fetch-all', t('scm.fetchAll'), () => commands.run('fetchAll'), blocked || !repo)}
    </ScmGroup>
  )

  const branchBlocked = blocked || !availability.branch
  const branchGroup = (
    <ScmGroup key='branch' label={t('scm.branch')}>
      <ScmGroup key='merge' label={t('scm.mergeInto')}>
        {refRows({
          t,
          branches: data.branches,
          remoteBranches: data.remoteBranches,
          excludeCurrent: true,
          disabled: branchBlocked,
          onRetry: retry,
          onPick: (ref) => commands.run('merge', ref),
        })}
      </ScmGroup>
      <ScmGroup key='rebase' label={t('scm.rebaseOnto')}>
        {refRows({
          t,
          branches: data.branches,
          remoteBranches: data.remoteBranches,
          excludeCurrent: true,
          disabled: branchBlocked,
          onRetry: retry,
          onPick: (ref) => commands.run('rebase', ref),
        })}
      </ScmGroup>
      {item(
        'create-branch',
        t('branch.create'),
        () => commands.run('createBranch'),
        blocked || !availability.head,
      )}
      <ScmGroup key='create-branch-from' label={t('scm.createBranchFrom')}>
        {createBranchFromRows({
          t,
          branches: data.branches,
          remoteBranches: data.remoteBranches,
          tags: data.tags,
          originate: blocked || !repo,
          onRetry: retry,
          onPick: (ref) => commands.run('createBranchFrom', ref),
        })}
      </ScmGroup>
      {item(
        'rename-branch',
        t('scm.renameBranch'),
        () => commands.run('renameBranch'),
        branchBlocked,
      )}
      <ScmGroup key='delete-branch' label={t('scm.deleteBranch')}>
        {localBranchRows({
          t,
          list: data.branches,
          excludeCurrent: true,
          disabled: blocked || !repo,
          onRetry: retry,
          onPick: (branch) => commands.run('deleteBranch', branch),
        })}
      </ScmGroup>
      <ScmGroup key='delete-remote-branch' label={t('scm.deleteRemoteBranch')}>
        {remoteBranchRows({
          t,
          list: data.remoteBranches,
          disabled: blocked || !repo,
          onRetry: retry,
          onPick: (branch) => commands.run('deleteRemoteBranch', branch),
        })}
      </ScmGroup>
      {/* Publish belongs to a branch without an upstream, like the graph menu. */}
      {...(availability.upstream
        ? []
        : [
            item(
              'publish',
              t('remote.publishBranch'),
              () => commands.run('publish'),
              branchBlocked,
            ),
          ])}
    </ScmGroup>
  )

  const remotesGroup = (
    <ScmGroup key='remotes' label={t('scm.remotes')}>
      {item('add-remote', t('remote.add'), () => commands.run('addRemote'), blocked || !repo)}
      {item(
        'remove-remote',
        t('remote.remove'),
        () => commands.run('removeRemote'),
        blocked || !repo,
      )}
    </ScmGroup>
  )

  const stashGroup = (
    <ScmGroup key='stash' label={t('scm.stash')}>
      {stashItem('stash', t('stash.stash'), () => commands.run('stash'), false)}
      {stashItem(
        'stash-untracked',
        t('stash.includeUntracked'),
        () => commands.run('stashUntracked'),
        false,
      )}
      {stashItem(
        'stash-staged',
        t('stash.staged'),
        () => commands.run('stashStaged'),
        !availability.staged,
      )}
      {stashItem(
        'stash-apply-latest',
        t('stash.applyLatest'),
        () => commands.run('applyLatestStash'),
        data.stashes.items.length === 0,
      )}
      <ScmGroup key='stash-apply' label={t('stash.apply')}>
        {stashRows({
          t,
          list: data.stashes,
          disabled: blocked || !repo,
          onRetry: retry,
          onPick: (entry) => commands.run('applyStash', entry.ref),
        })}
      </ScmGroup>
      {stashItem(
        'stash-pop-latest',
        t('stash.popLatest'),
        () => commands.run('popLatestStash'),
        data.stashes.items.length === 0,
      )}
      <ScmGroup key='stash-pop' label={t('stash.pop')}>
        {stashRows({
          t,
          list: data.stashes,
          disabled: blocked || !repo,
          onRetry: retry,
          onPick: (entry) => commands.run('popStash', entry.ref),
        })}
      </ScmGroup>
      <ScmGroup key='stash-drop' label={t('stash.drop')}>
        {stashRows({
          t,
          list: data.stashes,
          disabled: blocked || !repo,
          onRetry: retry,
          onPick: (entry) => commands.run('dropStash', entry.ref),
        })}
      </ScmGroup>
      {stashItem(
        'stash-drop-all',
        t('stash.dropAll'),
        () => commands.run('dropAllStashes'),
        data.stashes.items.length === 0,
      )}
      <ScmGroup key='stash-view' label={t('stash.view')}>
        {stashRows({
          t,
          list: data.stashes,
          disabled: blocked || !repo,
          onRetry: retry,
          onPick: (entry) => commands.run('viewStash', entry),
        })}
      </ScmGroup>
    </ScmGroup>
  )

  const tagsGroup = (
    <ScmGroup key='tags' label={t('scm.tags')}>
      {item(
        'create-tag',
        t('scm.createTag'),
        () => commands.run('createTag'),
        blocked || !availability.head,
      )}
      <ScmGroup key='delete-tag' label={t('scm.deleteTag')}>
        {tagRows({
          t,
          list: data.tags,
          disabled: blocked || !repo,
          onRetry: retry,
          onPick: (tag) => commands.run('deleteTag', tag),
        })}
      </ScmGroup>
      <ScmGroup key='delete-remote-tag' label={t('scm.deleteRemoteTag')}>
        {remoteRows({
          t,
          list: data.remotes,
          disabled: blocked || !repo,
          onRetry: retry,
          onPick: (remote) => commands.run('deleteRemoteTag', remote),
        })}
      </ScmGroup>
      {item(
        'push-tags',
        t('scm.pushTags'),
        () => commands.run('pushTags'),
        blocked || !repo || (data.remotes.loaded && data.remotes.items.length === 0),
      )}
    </ScmGroup>
  )

  const rows: React.ReactNode[] = []
  if (props.includeViewSort !== false) {
    rows.push(
      <ScmGroup key='view-sort' label={t('scm.viewSort')}>
        {...sortRows}
      </ScmGroup>,
      <MenuSeparator key='actions-sep' />,
    )
  }
  rows.push(
    item('pull', t('scm.pull'), () => commands.run('pull'), remoteBlocked),
    item('push', t('scm.push'), () => commands.run('push'), remoteBlocked),
    item('clone', t('scm.clone'), () => commands.run('clone'), blocked),
    checkoutGroup,
    item('fetch', t('scm.fetch'), () => commands.run('fetch'), blocked || !repo),
    <MenuSeparator key='groups-sep' />,
    commitGroup,
    changesGroup,
    pullPushGroup,
    branchGroup,
    remotesGroup,
    stashGroup,
    tagsGroup,
  )
  if (props.includeShowOutput !== false) {
    rows.push(
      <MenuSeparator key='output-sep' />,
      item('show-output', t('menu.showOutput'), () => commands.run('showOutput'), false),
    )
  }

  return <>{rows}</>
}

/**
 * Render the Source Control toolbar menu.
 * @param props - panel props and the action state GitPanel owns.
 * @returns the More actions trigger and, while open, the menu rows.
 */
export function ScmToolbar(props: ScmToolbarProps): React.ReactElement {
  const { open, onOpenChange, ...rows } = props
  return (
    <MoreActionsMenu
      t={props.t}
      open={open}
      onOpenChange={onOpenChange}
      wrapClassName={cx(menus.viewWrap)}
      menuClassName={cx(menus.panelMenu, menus.scmMenu)}
      floating
    >
      <ScmMenuRows {...rows} />
    </MoreActionsMenu>
  )
}
