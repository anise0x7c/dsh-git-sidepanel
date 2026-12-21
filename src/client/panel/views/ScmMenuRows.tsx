/**
 * The rows of the Workspace Source Control menu. Availability is derived once
 * and handed to the focused group builders in `ScmMenuHistoryGroups` and
 * `ScmMenuBranchGroups`.
 */

import * as React from 'react'
import { MenuSeparator } from '../menu-popover.tsx'
import { scmAvailability } from '../scm-menu.ts'
import {
  scmBranchGroup,
  scmCheckoutGroup,
  scmPullPushGroup,
  scmRemotesGroup,
  scmTagsGroup,
} from './ScmMenuBranchGroups.tsx'
import {
  scmChangesGroup,
  scmCommitGroup,
  scmSortRows,
  scmStashGroup,
} from './ScmMenuHistoryGroups.tsx'
import { createScmRowHelpers, ScmGroup } from './ScmMenuParts.tsx'
import type { ScmMenuRowContext, ScmMenuRowsProps } from './scm-menu-types.ts'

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
  const context: ScmMenuRowContext = {
    t,
    view: props.view,
    sort: props.sort,
    data,
    commands,
    availability,
    retry: props.reload,
    branchBlocked: availability.blocked || !availability.branch,
    remoteBlocked: availability.blocked || !availability.branch || !availability.upstream,
    ...createScmRowHelpers(commands, availability),
  }
  const rows: React.ReactNode[] = []
  if (props.includeViewSort !== false) {
    rows.push(
      <ScmGroup key='view-sort' label={t('scm.viewSort')}>
        {...scmSortRows(context)}
      </ScmGroup>,
      <MenuSeparator key='actions-sep' />,
    )
  }
  rows.push(
    context.item('pull', t('scm.pull'), () => commands.run('pull'), context.remoteBlocked),
    context.item('push', t('scm.push'), () => commands.run('push'), context.remoteBlocked),
    context.item('clone', t('scm.clone'), () => commands.run('clone'), availability.blocked),
    scmCheckoutGroup(context),
    context.item(
      'fetch',
      t('scm.fetch'),
      () => commands.run('fetch'),
      availability.blocked || !availability.repo,
    ),
    <MenuSeparator key='groups-sep' />,
    scmCommitGroup(context),
    scmChangesGroup(context),
    scmPullPushGroup(context),
    scmBranchGroup(context),
    scmRemotesGroup(context),
    scmStashGroup(context),
    scmTagsGroup(context),
  )
  return <>{rows}</>
}
