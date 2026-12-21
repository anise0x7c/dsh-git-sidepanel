/**
 * Reference-related Source Control menu groups: Checkout, Pull/Push, Branch,
 * Remotes and Tags. Each group derives its row availability from the shared
 * menu context.
 */

import * as React from 'react'
import { Fragment } from 'react'
import { MenuItem, MenuNote } from '../menu-popover.tsx'
import { createBranchFromRows, localBranchRows, refRows } from './ScmMenuBranchRows.tsx'
import { remoteBranchRows, remoteRows, tagRows } from './ScmMenuListRows.tsx'
import { listRows, ScmGroup } from './ScmMenuParts.tsx'
import type { ScmMenuRowContext } from './scm-menu-types.ts'

/**
 * Render the Checkout to group of the Source Control menu.
 * @param context - menu row context.
 * @returns the Checkout group.
 */
export function scmCheckoutGroup(context: ScmMenuRowContext): React.ReactElement {
  const { t, commands, availability, data } = context
  const blocked = availability.blocked
  const repo = availability.repo
  return (
    <ScmGroup key='checkout' label={t('scm.checkoutTo')}>
      <MenuNote key='checkout-local-heading'>{t('scm.localBranches')}</MenuNote>
      <Fragment key='checkout-local'>
        {listRows({
          t,
          list: data.branches,
          loadingLabel: t('branch.loading'),
          emptyLabel: t('branch.empty'),
          onRetry: context.retry,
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
      </Fragment>
      <MenuNote key='checkout-remote-heading'>{t('scm.remoteBranches')}</MenuNote>
      <Fragment key='checkout-remote'>
        {remoteBranchRows({
          t,
          list: data.remoteBranches,
          disabled: blocked || !repo,
          onRetry: context.retry,
          onPick: (branch) => commands.run('checkoutRemote', branch),
        })}
      </Fragment>
      <MenuNote key='checkout-tags-heading'>{t('scm.tagsHeading')}</MenuNote>
      <Fragment key='checkout-tags'>
        {tagRows({
          t,
          list: data.tags,
          disabled: blocked || !repo,
          onRetry: context.retry,
          onPick: (ref) => commands.run('checkoutRef', ref),
        })}
      </Fragment>
      {context.item(
        'checkout-commit',
        t('scm.checkoutCommit'),
        () => commands.run('checkoutCommit'),
        blocked || !repo,
      )}
    </ScmGroup>
  )
}

/**
 * Render the Pull/Push group of the Source Control menu.
 * @param context - menu row context.
 * @returns the Pull/Push group.
 */
export function scmPullPushGroup(context: ScmMenuRowContext): React.ReactElement {
  const { t, commands, availability, data } = context
  const blocked = availability.blocked
  const repo = availability.repo
  const remoteBlocked = context.remoteBlocked
  return (
    <ScmGroup key='pull-push' label={t('scm.pullPush')}>
      {context.item('sync', t('remote.sync'), () => commands.run('sync'), remoteBlocked)}
      {context.item('pull-group', t('scm.pull'), () => commands.run('pull'), remoteBlocked)}
      {context.item(
        'pull-rebase',
        t('remote.pullRebase'),
        () => commands.run('pullRebase'),
        remoteBlocked,
      )}
      <ScmGroup key='pull-from' label={t('scm.pullFrom')}>
        {remoteBranchRows({
          t,
          list: data.remoteBranches,
          disabled: blocked || !availability.branch,
          onRetry: context.retry,
          onPick: (branch) => commands.run('pullFrom', branch),
        })}
      </ScmGroup>
      {context.item('push-group', t('scm.push'), () => commands.run('push'), remoteBlocked)}
      <ScmGroup key='push-to' label={t('scm.pushTo')}>
        {remoteRows({
          t,
          list: data.remotes,
          disabled: blocked || !availability.branch,
          onRetry: context.retry,
          onPick: (remote) => commands.run('pushTo', remote),
        })}
      </ScmGroup>
      {context.item('fetch', t('scm.fetch'), () => commands.run('fetch'), blocked || !repo)}
      {context.item(
        'fetch-prune',
        t('scm.fetchPrune'),
        () => commands.run('fetchPrune'),
        blocked || !repo,
      )}
      {context.item(
        'fetch-all',
        t('scm.fetchAll'),
        () => commands.run('fetchAll'),
        blocked || !repo,
      )}
    </ScmGroup>
  )
}

/**
 * Render the Branch group of the Source Control menu.
 * @param context - menu row context.
 * @returns the Branch group.
 */
export function scmBranchGroup(context: ScmMenuRowContext): React.ReactElement {
  const { t, commands, availability, data } = context
  const blocked = availability.blocked
  const repo = availability.repo
  const branchBlocked = context.branchBlocked
  return (
    <ScmGroup key='branch' label={t('scm.branch')}>
      <ScmGroup key='merge' label={t('scm.mergeInto')}>
        {refRows({
          t,
          branches: data.branches,
          remoteBranches: data.remoteBranches,
          excludeCurrent: true,
          disabled: branchBlocked,
          onRetry: context.retry,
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
          onRetry: context.retry,
          onPick: (ref) => commands.run('rebase', ref),
        })}
      </ScmGroup>
      {context.item(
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
          onRetry: context.retry,
          onPick: (ref) => commands.run('createBranchFrom', ref),
        })}
      </ScmGroup>
      {context.item(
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
          onRetry: context.retry,
          onPick: (branch) => commands.run('deleteBranch', branch),
        })}
      </ScmGroup>
      <ScmGroup key='delete-remote-branch' label={t('scm.deleteRemoteBranch')}>
        {remoteBranchRows({
          t,
          list: data.remoteBranches,
          disabled: blocked || !repo,
          onRetry: context.retry,
          onPick: (branch) => commands.run('deleteRemoteBranch', branch),
        })}
      </ScmGroup>
      {/* Publish belongs to a branch without an upstream, like the graph menu. */}
      {...(availability.upstream
        ? []
        : [
            context.item(
              'publish',
              t('remote.publishBranch'),
              () => commands.run('publish'),
              branchBlocked,
            ),
          ])}
    </ScmGroup>
  )
}

/**
 * Render the Remotes group of the Source Control menu.
 * @param context - menu row context.
 * @returns the Remotes group.
 */
export function scmRemotesGroup(context: ScmMenuRowContext): React.ReactElement {
  const { t, commands, availability } = context
  const blocked = availability.blocked
  const repo = availability.repo
  return (
    <ScmGroup key='remotes' label={t('scm.remotes')}>
      {context.item(
        'add-remote',
        t('remote.add'),
        () => commands.run('addRemote'),
        blocked || !repo,
      )}
      {context.item(
        'remove-remote',
        t('remote.remove'),
        () => commands.run('removeRemote'),
        blocked || !repo,
      )}
    </ScmGroup>
  )
}

/**
 * Render the Tags group of the Source Control menu.
 * @param context - menu row context.
 * @returns the Tags group.
 */
export function scmTagsGroup(context: ScmMenuRowContext): React.ReactElement {
  const { t, commands, availability, data } = context
  const blocked = availability.blocked
  const repo = availability.repo
  return (
    <ScmGroup key='tags' label={t('scm.tags')}>
      {context.item(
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
          onRetry: context.retry,
          onPick: (tag) => commands.run('deleteTag', tag),
        })}
      </ScmGroup>
      <ScmGroup key='delete-remote-tag' label={t('scm.deleteRemoteTag')}>
        {remoteRows({
          t,
          list: data.remotes,
          disabled: blocked || !repo,
          onRetry: context.retry,
          onPick: (remote) => commands.run('deleteRemoteTag', remote),
        })}
      </ScmGroup>
      {context.item(
        'push-tags',
        t('scm.pushTags'),
        () => commands.run('pushTags'),
        blocked || !repo || (data.remotes.loaded && data.remotes.items.length === 0),
      )}
    </ScmGroup>
  )
}
