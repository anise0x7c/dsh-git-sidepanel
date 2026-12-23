/**
 * The five lazy lists the Source Control menu renders behind its disclosures.
 *
 * The list state and its transitions are pure data, so the panel model only
 * says which list started, answered, failed or was cancelled, and the menu
 * keeps rendering rows while a list loads or fails.
 */

import type {
  BranchInfo,
  Failure,
  RemoteBranchInfo,
  RemoteInfo,
  StashEntry,
} from '../types/domain.ts'

/** One lazy list of the Source Control menu. */
export interface ScmListState<Item> {
  /** Rows read for the current repository generation, or the previous rows. */
  readonly items: readonly Item[]
  /** A read is in flight. */
  readonly loading: boolean
  /** A read has completed for this generation, successfully or not. */
  readonly loaded: boolean
  /** Failed read, or null. */
  readonly failure: Failure | null
}

/** Row type of each list. */
export interface ScmListItems {
  /** Local branches. */
  readonly branches: BranchInfo
  /** Remote-tracking branches. */
  readonly remoteBranches: RemoteBranchInfo
  /** Tag names. */
  readonly tags: string
  /** Stash entries, newest first. */
  readonly stashes: StashEntry
  /** Configured remotes. */
  readonly remotes: RemoteInfo
}

/** Name of one list. */
export type ScmListKey = keyof ScmListItems

/** The five lists the menu renders behind its disclosures. */
export interface ScmMenuData {
  /** Local branches. */
  readonly branches: ScmListState<BranchInfo>
  /** Remote-tracking branches. */
  readonly remoteBranches: ScmListState<RemoteBranchInfo>
  /** Tag names. */
  readonly tags: ScmListState<string>
  /** Stash entries, newest first. */
  readonly stashes: ScmListState<StashEntry>
  /** Configured remotes. */
  readonly remotes: ScmListState<RemoteInfo>
}

/** One empty list, shared by the initial state. */
const EMPTY_LIST: ScmListState<never> = {
  items: [],
  loading: false,
  loaded: false,
  failure: null,
}

/** State used before any list has been read. */
export const EMPTY_SCM_MENU_DATA: ScmMenuData = {
  branches: EMPTY_LIST,
  remoteBranches: EMPTY_LIST,
  tags: EMPTY_LIST,
  stashes: EMPTY_LIST,
  remotes: EMPTY_LIST,
}

/** One transition of the menu's lists. */
export type ScmListsEvent =
  | { readonly type: 'start' }
  | { readonly type: 'cancelled'; readonly key: ScmListKey }
  | {
      readonly [Key in ScmListKey]: {
        readonly type: 'loaded'
        readonly key: Key
        readonly items: readonly ScmListItems[Key][]
      }
    }[ScmListKey]
  | { readonly type: 'failed'; readonly key: ScmListKey; readonly failure: Failure }

/** Mark one list as loading, keeping its rows until the answer lands. */
function startList<Item>(list: ScmListState<Item>): ScmListState<Item> {
  return { ...list, loading: true, failure: null }
}

/** Mark one list as freshly loaded. */
function loadedList<Item>(items: readonly Item[]): ScmListState<Item> {
  return { items, loading: false, loaded: true, failure: null }
}

/** Mark one list as loaded but failed. */
function failedList<Item>(list: ScmListState<Item>, failure: Failure): ScmListState<Item> {
  return { ...list, loading: false, loaded: true, failure }
}

/** Stop showing a load in flight without discarding the rows already read. */
function cancelledList<Item>(list: ScmListState<Item>): ScmListState<Item> {
  return list.loading ? { ...list, loading: false } : list
}

/**
 * Clear every loading flag while keeping each list's rows, loaded flag and
 * failure. Used when a round is cancelled as the menu closes.
 * @param state - current lists.
 * @returns the lists with no load in flight.
 */
export function cancelScmListsLoading(state: ScmMenuData): ScmMenuData {
  return {
    branches: cancelledList(state.branches),
    remoteBranches: cancelledList(state.remoteBranches),
    tags: cancelledList(state.tags),
    stashes: cancelledList(state.stashes),
    remotes: cancelledList(state.remotes),
  }
}

/**
 * Apply one transition to the menu's lists.
 *
 * A start keeps every list's previous rows and clears its failure, a loaded
 * event replaces one list's rows, and a failed event keeps the rows a list
 * already showed so one failed read leaves the other submenus usable.
 * @param state - current lists.
 * @param event - the transition.
 * @returns the next lists.
 */
export function scmListsReducer(state: ScmMenuData, event: ScmListsEvent): ScmMenuData {
  if (event.type === 'start') {
    return {
      branches: startList(state.branches),
      remoteBranches: startList(state.remoteBranches),
      tags: startList(state.tags),
      stashes: startList(state.stashes),
      remotes: startList(state.remotes),
    }
  }
  if (event.type === 'cancelled') {
    if (event.key === 'branches') return { ...state, branches: cancelledList(state.branches) }
    if (event.key === 'remoteBranches') {
      return { ...state, remoteBranches: cancelledList(state.remoteBranches) }
    }
    if (event.key === 'tags') return { ...state, tags: cancelledList(state.tags) }
    if (event.key === 'stashes') return { ...state, stashes: cancelledList(state.stashes) }
    return { ...state, remotes: cancelledList(state.remotes) }
  }
  if (event.type === 'failed') {
    const failure = event.failure
    if (event.key === 'branches') {
      return { ...state, branches: failedList(state.branches, failure) }
    }
    if (event.key === 'remoteBranches') {
      return { ...state, remoteBranches: failedList(state.remoteBranches, failure) }
    }
    if (event.key === 'tags') return { ...state, tags: failedList(state.tags, failure) }
    if (event.key === 'stashes') return { ...state, stashes: failedList(state.stashes, failure) }
    return { ...state, remotes: failedList(state.remotes, failure) }
  }
  if (event.key === 'branches') {
    return { ...state, branches: loadedList(event.items) }
  }
  if (event.key === 'remoteBranches') {
    return { ...state, remoteBranches: loadedList(event.items) }
  }
  if (event.key === 'tags') return { ...state, tags: loadedList(event.items) }
  if (event.key === 'stashes') return { ...state, stashes: loadedList(event.items) }
  return { ...state, remotes: loadedList(event.items) }
}
