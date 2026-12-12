/**
 * Remote commands both menus share: the commit graph header's overflow menu
 * and the Workspace header's Source Control menu.
 *
 * One declaration per command keeps the operation, its payload, the refresh
 * flags and the success notice identical on both surfaces; a surface only adds
 * how it retires itself and which extra work follows a write.
 */

import type { RemoteBranchInfo } from '../../types/domain.ts'
import type { NoArgs, PanelCommand } from './context.ts'

/** Arguments each remote command takes. */
export interface RemoteCommandArgs {
  /** Fetch from every configured remote. */
  readonly fetch: NoArgs
  /** Fetch and prune stale remote-tracking refs. */
  readonly fetchPrune: NoArgs
  /** Fetch from all remotes. */
  readonly fetchAll: NoArgs
  /** Fetch from all remotes and prune stale remote-tracking refs. */
  readonly fetchAllPrune: NoArgs
  /** Merge the upstream into the current branch. */
  readonly pull: NoArgs
  /** Rebase the current branch onto its upstream. */
  readonly pullRebase: NoArgs
  /** Push the current branch to its upstream. */
  readonly push: NoArgs
  /** Pull by merging and then push. */
  readonly sync: NoArgs
  /** Pull one remote branch. */
  readonly pullFrom: RemoteBranchInfo
  /** Push the current branch to one configured remote. */
  readonly pushTo: string
  /** Push every tag. */
  readonly pushTags: NoArgs
}

/** Every remote command, keyed by the name its handler carries. */
export const REMOTE_COMMANDS: {
  readonly [Key in keyof RemoteCommandArgs]: PanelCommand<RemoteCommandArgs[Key]>
} = {
  fetch: {
    kind: 'write',
    guard: 'repository',
    name: 'fetch',
    send: (call) => call('fetch'),
    graph: true,
    refreshOnFailure: true,
    notice: (t) => t('scm.fetched'),
  },
  fetchPrune: {
    kind: 'write',
    guard: 'repository',
    name: 'fetch-prune',
    send: (call) => call('fetch-prune'),
    graph: true,
    refreshOnFailure: true,
    notice: (t) => t('scm.fetchedPrune'),
  },
  fetchAll: {
    kind: 'write',
    guard: 'repository',
    name: 'fetch-all',
    send: (call) => call('fetch-all'),
    graph: true,
    refreshOnFailure: true,
    notice: (t) => t('scm.fetchedAll'),
  },
  fetchAllPrune: {
    kind: 'write',
    guard: 'repository',
    name: 'fetch',
    send: (call) => call('fetch-all-prune'),
    graph: true,
    refreshOnFailure: true,
    notice: (t) => t('remote.fetchDone'),
  },
  pull: {
    kind: 'write',
    guard: 'upstream',
    name: 'pull',
    send: (call) => call('pull', { rebase: false }),
    graph: true,
    refreshOnFailure: true,
    notice: (t) => t('remote.pullDone'),
  },
  pullRebase: {
    kind: 'write',
    guard: 'upstream',
    name: 'pull',
    send: (call) => call('pull', { rebase: true }),
    graph: true,
    refreshOnFailure: true,
    notice: (t) => t('remote.pullRebaseDone'),
  },
  push: {
    kind: 'write',
    guard: 'upstream',
    name: 'push',
    send: (call) => call('push'),
    graph: true,
    refreshOnFailure: true,
    notice: (t) => t('remote.pushDone'),
  },
  sync: {
    kind: 'write',
    guard: 'upstream',
    name: 'sync',
    send: (call) => call('sync'),
    graph: true,
    refreshOnFailure: true,
    notice: (t) => t('remote.syncDone'),
  },
  pullFrom: {
    kind: 'write',
    guard: 'branch',
    name: 'pull-from',
    send: (call, branch) => call('pull-from', { remote: branch.remote, branch: branch.branch }),
    graph: true,
    refreshOnFailure: true,
    notice: (t, branch) => t('scm.pulledFrom', { ref: branch.name }),
  },
  pushTo: {
    kind: 'write',
    guard: 'branch',
    name: 'push-to',
    send: (call, remote) => call('push-to', { remote }),
    graph: true,
    refreshOnFailure: true,
    notice: (t, remote) => t('scm.pushedTo', { remote }),
  },
  pushTags: {
    kind: 'write',
    guard: 'repository',
    name: 'push-tags',
    send: (call) => call('push-tags'),
    graph: true,
    refreshOnFailure: true,
    notice: (t) => t('scm.pushedTags'),
  },
}

/** Handlers one surface builds from {@link REMOTE_COMMANDS}. */
export type RemoteCommandHandlers = {
  readonly [Key in keyof RemoteCommandArgs]: (args: RemoteCommandArgs[Key]) => void
}
