/**
 * Locale keys of the remote actions the panel offers. The pure model names
 * every remote notice from this one table so the graph controls and the
 * Source Control menu cannot drift apart.
 */

export const REMOTE_NOTICE_KEYS = {
  fetch: 'remote.fetchDone',
  fetchPrune: 'scm.fetchedPrune',
  fetchAll: 'scm.fetchedAll',
  pull: 'remote.pullDone',
  pullRebase: 'remote.pullRebaseDone',
  push: 'remote.pushDone',
  sync: 'remote.syncDone',
  publish: 'remote.publishDone',
  addRemote: 'remote.addDone',
  removeRemote: 'remote.removeDone',
  pullFrom: 'scm.pulledFrom',
  pushTo: 'scm.pushedTo',
  pushTags: 'scm.pushedTags',
} as const
