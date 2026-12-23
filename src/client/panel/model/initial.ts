/**
 * Slice initial values shared by the state composition and repository resets.
 */

import type { BranchCacheSlice, RemoteSlice } from './state.ts'

/** Empty branch cache before the selected repository loads. */
export const INITIAL_BRANCHES: BranchCacheSlice = {
  branches: null,
  remoteBranches: null,
  loading: false,
  failure: null,
  requestId: 0,
}

/** Empty remote cache before the selected repository loads. */
export const INITIAL_REMOTE: RemoteSlice = {
  remotes: null,
  loading: false,
  failure: null,
  requestId: 0,
  generation: 0,
  pending: null,
}
