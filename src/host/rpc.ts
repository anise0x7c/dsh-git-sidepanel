/**
 * The guarded RPC operations and their route paths.
 *
 * One operation per request: the payload names a Session and an operation. The
 * Session id is an addressing and directory namespace behind the owner-Peer or
 * local trust fence, not per-Session caller authentication: a trusted local
 * caller that knows another Session id can address it. A repository operation
 * names the Host-assigned `repoId`, which this module resolves to a canonical
 * root inside the named Session's allowed scope, so the browser never sends a
 * repository path of its own. This module only validates non-path fields and
 * dispatches; file paths and mutations live under `git/`, and none of them run
 * through a shell.
 */
import { existsSync } from 'node:fs'
import type {
  AiCommitSettings,
  GitGraphRpcValue,
  RepositorySyncActionEntry,
} from '../shared/git.ts'
import { listAiCommitModels } from './ai-commit-models.ts'
import { normalizeAiCommitSettings, readAiCommitSettings } from './ai-commit-settings.ts'
import type { PluginConfig } from './config.ts'
import type { HostContext } from './context.ts'
import { GitGraphError } from './errors.ts'
import { readBranches, readRemoteBranches } from './git/branches.ts'
import {
  discardPaths,
  ignorePath,
  resolveConflict,
  resolveConflictBlock,
  stagePaths,
  unstagePaths,
} from './git/changes.ts'
import { cloneRepository } from './git/clone.ts'
import { readCommitDiff, readDiff } from './git/diff.ts'
import { readCommitDetails, readHistory } from './git/history.ts'
import { assertNoGitMetadata, initRepository } from './git/init.ts'
import {
  abortMerge,
  abortRebase,
  checkoutRef,
  createBranchFrom,
  mergeRef,
  rebaseRef,
  renameBranch,
  undoCommit,
} from './git/integrate.ts'
import {
  checkoutBranch,
  checkoutDetached,
  checkoutRemoteBranch,
  commitChanges,
  createBranch,
  createTag,
  deleteBranch,
} from './git/mutations.ts'
import { readGraphReferences } from './git/references.ts'
import {
  addRemote,
  deleteRemoteBranch,
  fetchFrom,
  publishBranch,
  pullBranch,
  pullFrom,
  pushBranch,
  pushTo,
  readRemotes,
  removeRemote,
  syncBranch,
} from './git/remotes.ts'
import {
  readStashes,
  stashApply,
  stashDrop,
  stashDropAll,
  stashPop,
  stashPush,
} from './git/stash.ts'
import { readStatus } from './git/status.ts'
import { invalidateSyncState, readSyncState } from './git/sync-state.ts'
import { deleteRemoteTag, deleteTag, pushTags, readTags } from './git/tags.ts'
import {
  clearOutput,
  logPluginWarning,
  readOutput,
  reasonLine,
  runWithOutputSession,
} from './output.ts'
import type { RepositoryDirectory } from './repository-directory.ts'
import { resolveSessionDirectory } from './session.ts'
import { generateCommitMessage, previewPrompt } from './suggest.ts'
import {
  branchNameOf,
  checkoutBranchNameOf,
  cloneTargetOf,
  commitMessageOf,
  commitOf,
  conflictBlockTargetOf,
  conflictResolutionOf,
  discardSideOf,
  filePathOf,
  historyOffsetOf,
  initBranchNameOf,
  initObjectFormatOf,
  optionalFilePathOf,
  optionalRemoteNameOf,
  outputChannelOf,
  outputSinceOf,
  panelOf,
  refOf,
  remoteBranchNameOf,
  remoteNameOf,
  remoteUrlOf,
  repoIdOf,
  repositoryIdsOf,
  sessionIdOf,
  stashRefOf,
  tagMessageOf,
  tagNameOf,
} from './validation.ts'
import type { RepositoryWatchRegistry } from './watch/registry.ts'

/** Route paths of the guarded family. */
export const RPC_PATH = '/api/dsh-git-sidepanel/rpc'
export const HEALTH_PATH = '/api/dsh-git-sidepanel/health'

/** Repository-scoped operation names the dispatcher accepts. */
const REPOSITORY_OPERATIONS = new Set([
  'status',
  'generate-commit-message',
  'history',
  'references',
  'watch',
  'commit-details',
  'branches',
  'remotes',
  'add-remote',
  'remove-remote',
  'fetch',
  'fetch-prune',
  'fetch-all',
  'fetch-all-prune',
  'pull',
  'pull-from',
  'push',
  'push-to',
  'publish',
  'sync',
  'stage',
  'unstage',
  'discard',
  'resolve-conflict',
  'resolve-conflict-block',
  'ignore',
  'commit',
  'checkout',
  'checkout-remote',
  'checkout-detached',
  'create-branch',
  'create-tag',
  'delete-branch',
  'delete-remote-branch',
  'tags',
  'delete-tag',
  'delete-remote-tag',
  'push-tags',
  'stashes',
  'stash',
  'stash-apply',
  'stash-pop',
  'stash-drop',
  'stash-drop-all',
  'merge',
  'rebase',
  'rebase-abort',
  'merge-abort',
  'undo-commit',
  'checkout-ref',
  'create-branch-from',
  'rename-branch',
  'diff',
])

/** Concurrent lightweight probes one `repository-sync-states` batch runs. */
const SYNC_STATE_CONCURRENCY = 4

/** Writes whose result can change a row's branch, upstream or remote state. */
const SYNC_STATE_WRITE_OPERATIONS = new Set([
  'add-remote',
  'remove-remote',
  'fetch',
  'fetch-prune',
  'fetch-all',
  'fetch-all-prune',
  'pull',
  'pull-from',
  'push',
  'push-to',
  'publish',
  'sync',
  'commit',
  'checkout',
  'checkout-remote',
  'checkout-detached',
  'create-branch',
  'create-branch-from',
  'delete-branch',
  'delete-remote-branch',
  'merge',
  'rebase',
  'rebase-abort',
  'merge-abort',
  'undo-commit',
  'checkout-ref',
  'rename-branch',
])

/**
 * Dispatch one operation for the Session named by the payload. The Session id
 * is an addressing label behind the route's admission and trust fence, not
 * proof that the caller may use that Session.
 * @param ctx - Host context.
 * @param payload - validated request.
 * @param registry - repository watch registry owned by the route setup.
 * @param directory - stateless repository identity issuer and resolver of the plugin instance.
 * @param config - configuration the plugin instance was applied with.
 * @returns operation value.
 */
export async function dispatch(
  ctx: HostContext,
  payload: Record<string, unknown>,
  registry: RepositoryWatchRegistry,
  directory: RepositoryDirectory,
  config?: PluginConfig,
): Promise<GitGraphRpcValue> {
  const op = payload.op
  // Unsubscribing must work even when the Session or its directory is gone.
  // It still validates the Session spelling and the subscription target, and
  // the registry ignores an unknown target or a mismatched Session label.
  if (op === 'unwatch') {
    const sessionId = sessionIdOf(payload.sessionId)
    const panel = panelOf(payload)
    const target = payload.repoId === undefined ? undefined : repoIdOf(payload.repoId)
    registry.unwatch(sessionId, panel, target)
    return { ok: true }
  }
  // The settings page belongs to no Session and reads no repository: it asks
  // for the prompt a set of values produces and for the routes the Host
  // advertises, both before a Session directory is resolved.
  if (op === 'ai-commit-prompt')
    return previewPrompt(
      payload.settings === undefined
        ? readAiCommitSettings(config)
        : normalizeAiCommitSettings(payload.settings),
    )
  if (op === 'ai-commit-models') return listAiCommitModels(ctx)
  // One request reads the live settings once, so every step below describes
  // the same configuration even when a save lands while it runs.
  const settings = readAiCommitSettings(config)
  // Validate the wire spelling for every Session-addressed operation before
  // resolving a directory or touching Git. This is input validation, not
  // caller authentication.
  const sessionId = sessionIdOf(payload.sessionId)
  const cwd = await resolveSessionDirectory(ctx, sessionId, (reason, detail) => {
    // Resolution runs before the output scope exists, so the entry is tagged
    // with the wire identity instead of the active Session.
    logPluginWarning('session', reasonLine(reason, detail), sessionId)
  })
  if (!existsSync(cwd))
    throw new GitGraphError(
      'workspace-not-found',
      `The working directory "${cwd}" does not exist.`,
      404,
    )
  // Tag every Git call below with the Session label the request named, so the
  // output channel selects entries by that label.
  return runWithOutputSession(sessionId, () =>
    dispatchInSession(ctx, payload, registry, directory, cwd, sessionId, settings),
  )
}

/**
 * Dispatch one already-resolved Session operation inside its output scope.
 * @param ctx - Host context.
 * @param payload - validated request.
 * @param registry - repository watch registry.
 * @param directory - stateless repository identity issuer and resolver.
 * @param cwd - resolved Session working directory.
 * @param sessionId - validated Session identity.
 * @param settings - AI commit settings captured for this request.
 * @returns operation value.
 */
async function dispatchInSession(
  ctx: HostContext,
  payload: Record<string, unknown>,
  registry: RepositoryWatchRegistry,
  directory: RepositoryDirectory,
  cwd: string,
  sessionId: string,
  settings: AiCommitSettings,
): Promise<GitGraphRpcValue> {
  const op = payload.op
  if (op === 'repositories') {
    return directory.discover(sessionId, cwd)
  }
  if (op === 'repository-sync-states') {
    const repoIds = repositoryIdsOf(payload.repoIds)
    const answers: Array<RepositorySyncActionEntry | null> = repoIds.map(() => null)
    let nextIndex = 0
    const readOne = async (): Promise<void> => {
      for (;;) {
        const index = nextIndex
        nextIndex += 1
        const repoId = repoIds[index]
        if (repoId === undefined) return
        try {
          const { root } = await directory.resolve(sessionId, cwd, repoId)
          answers[index] = { repoId, ...(await readSyncState(root)) }
        } catch {
          // Stale identities are omitted; discovery refresh removes their rows.
          answers[index] = null
        }
      }
    }
    const workers = Math.min(SYNC_STATE_CONCURRENCY, repoIds.length)
    await Promise.all(Array.from({ length: workers }, () => readOne()))
    const actions = answers.filter((answer): answer is RepositorySyncActionEntry => answer !== null)
    return { actions }
  }
  if (op === 'clone') {
    // Cloning must run before repository discovery so a Session outside a
    // repository can create one inside its working directory.
    const url = remoteUrlOf(payload.url)
    const target = cloneTargetOf(cwd, payload.path)
    const path = await cloneRepository(cwd, url, target)
    const repoId = await directory.ensure(sessionId, cwd, target)
    return { ok: true, path, repoId }
  }
  if (op === 'init') {
    // Creating a repository runs before repository discovery so a Session
    // outside a repository can initialize the working directory itself.
    // Existing `.git` metadata, including a broken `.git` file, is refused
    // before branch validation runs Git in the directory so the failure is
    // reported as repository-exists rather than a misleading bad request.
    await assertNoGitMetadata(cwd)
    const branch = await initBranchNameOf(cwd, payload.branch)
    const objectFormat = initObjectFormatOf(payload.objectFormat)
    const initialized = await initRepository(cwd, {
      branch,
      objectFormat,
    })
    const repoId = await directory.ensure(sessionId, cwd, cwd)
    return { ok: true, branch: initialized, repoId }
  }
  if (op === 'output')
    return readOutput(sessionId, outputChannelOf(payload.channel), outputSinceOf(payload.since))
  if (op === 'clear-output') {
    clearOutput(sessionId, outputChannelOf(payload.channel))
    return { ok: true }
  }

  if (typeof op !== 'string' || !REPOSITORY_OPERATIONS.has(op)) {
    throw new GitGraphError('unknown-operation', `Unknown operation "${String(op)}".`, 400)
  }
  const repoId = repoIdOf(payload.repoId)
  const { root } = await directory.resolve(sessionId, cwd, repoId)
  if (SYNC_STATE_WRITE_OPERATIONS.has(op)) invalidateSyncState(root)
  if (op === 'status') return readStatus(root, cwd)
  if (op === 'generate-commit-message')
    return generateCommitMessage(ctx, root, payload.sessionId, settings)
  if (op === 'watch') return registry.watch(root, panelOf(payload), sessionId, repoId)

  switch (op) {
    case 'references':
      return readGraphReferences(root)
    case 'history': {
      const offset = historyOffsetOf(payload.offset)
      const [page, references] = await Promise.all([
        readHistory(root, offset),
        readGraphReferences(root),
      ])
      return {
        commits: page.commits,
        hasMore: page.hasMore,
        references,
        truncated: page.truncated,
        limit: page.limit,
      }
    }
    case 'commit-details':
      return readCommitDetails(root, commitOf(payload.oid))
    case 'branches': {
      const [branches, remotes] = await Promise.all([readBranches(root), readRemotes(root)])
      const remoteBranches = await readRemoteBranches(
        root,
        remotes.map((remote) => remote.name),
      )
      return { branches, remoteBranches }
    }
    case 'remotes':
      return { remotes: await readRemotes(root) }
    case 'add-remote':
      await addRemote(root, remoteNameOf(payload.name), remoteUrlOf(payload.url))
      return { ok: true }
    case 'remove-remote':
      await removeRemote(root, remoteNameOf(payload.name))
      return { ok: true }
    case 'fetch':
      await fetchFrom(root, false, false)
      return { ok: true }
    case 'fetch-prune':
      await fetchFrom(root, false, true)
      return { ok: true }
    case 'fetch-all':
      await fetchFrom(root, true, false)
      return { ok: true }
    case 'fetch-all-prune':
      await fetchFrom(root, true, true)
      return { ok: true }
    case 'pull':
      await pullBranch(root, payload.rebase === true)
      return { ok: true }
    case 'pull-from': {
      const remote = remoteNameOf(payload.remote)
      const branch = await remoteBranchNameOf(root, remote, payload.branch)
      await pullFrom(root, remote, branch)
      return { ok: true }
    }
    case 'push':
      await pushBranch(root)
      return { ok: true }
    case 'push-to':
      await pushTo(root, remoteNameOf(payload.remote))
      return { ok: true }
    case 'publish':
      await publishBranch(root, optionalRemoteNameOf(payload.remote))
      return { ok: true }
    case 'sync':
      await syncBranch(root)
      return { ok: true }
    case 'stage':
      await stagePaths(root, payload.entries)
      return { ok: true }
    case 'unstage':
      await unstagePaths(root, payload.entries)
      return { ok: true }
    case 'discard':
      await discardPaths(root, discardSideOf(payload.side), payload.entries)
      return { ok: true }
    case 'resolve-conflict':
      await resolveConflict(root, payload.path, conflictResolutionOf(payload.resolution))
      return { ok: true }
    case 'resolve-conflict-block':
      await resolveConflictBlock(root, payload.path, conflictBlockTargetOf(payload))
      return { ok: true }
    case 'ignore':
      await ignorePath(root, payload.path)
      return { ok: true }
    case 'commit':
      return {
        ok: true,
        commit: await commitChanges(
          root,
          commitMessageOf(payload.message),
          payload.stageAll === true,
          payload.amend === true,
          payload.signoff === true,
        ),
      }
    case 'checkout': {
      const branch = await checkoutBranchNameOf(root, payload.branch)
      await checkoutBranch(root, branch)
      return { ok: true, branch }
    }
    case 'checkout-remote': {
      const remote = remoteNameOf(payload.remote)
      const remotes = await readRemotes(root)
      if (!remotes.some((entry) => entry.name === remote)) {
        throw new GitGraphError('unknown-remote', `No remote named "${remote}" is configured.`, 404)
      }
      const branch = await remoteBranchNameOf(root, remote, payload.branch)
      return { ok: true, branch: await checkoutRemoteBranch(root, remote, branch) }
    }
    case 'checkout-detached':
      await checkoutDetached(root, commitOf(payload.oid))
      return { ok: true }
    case 'create-branch': {
      const oid = commitOf(payload.oid)
      const name = await branchNameOf(root, payload.name)
      await createBranch(root, oid, name)
      return { ok: true, branch: name }
    }
    case 'create-tag': {
      const oid = commitOf(payload.oid)
      const name = await tagNameOf(root, payload.name)
      await createTag(root, oid, name, tagMessageOf(payload.message))
      return { ok: true }
    }
    case 'delete-branch': {
      const branch = await branchNameOf(root, payload.branch)
      await deleteBranch(root, branch)
      return { ok: true }
    }
    case 'delete-remote-branch': {
      const remote = remoteNameOf(payload.remote)
      const branch = await remoteBranchNameOf(root, remote, payload.branch)
      await deleteRemoteBranch(root, remote, branch)
      return { ok: true }
    }
    case 'tags':
      return { tags: await readTags(root) }
    case 'delete-tag':
      await deleteTag(root, await tagNameOf(root, payload.tag))
      return { ok: true }
    case 'delete-remote-tag': {
      const remote = remoteNameOf(payload.remote)
      await deleteRemoteTag(root, remote, await tagNameOf(root, payload.tag))
      return { ok: true }
    }
    case 'push-tags':
      await pushTags(root)
      return { ok: true }
    case 'stashes':
      return { stashes: await readStashes(root) }
    case 'stash':
      if (payload.includeUntracked === true && payload.staged === true) {
        throw new GitGraphError(
          'bad-request',
          'A stash cannot include untracked files and only staged changes at once.',
          400,
        )
      }
      await stashPush(root, payload.includeUntracked === true, payload.staged === true)
      return { ok: true }
    case 'stash-apply':
      await stashApply(root, payload.ref === undefined ? undefined : stashRefOf(payload.ref))
      return { ok: true }
    case 'stash-pop':
      await stashPop(root, payload.ref === undefined ? undefined : stashRefOf(payload.ref))
      return { ok: true }
    case 'stash-drop':
      await stashDrop(root, stashRefOf(payload.ref))
      return { ok: true }
    case 'stash-drop-all':
      await stashDropAll(root)
      return { ok: true }
    case 'merge':
      await mergeRef(root, await refOf(root, payload.ref))
      return { ok: true }
    case 'rebase':
      await rebaseRef(root, await refOf(root, payload.ref))
      return { ok: true }
    case 'rebase-abort':
      await abortRebase(root)
      return { ok: true }
    case 'merge-abort':
      await abortMerge(root)
      return { ok: true }
    case 'undo-commit':
      await undoCommit(root)
      return { ok: true }
    case 'checkout-ref': {
      const result = await checkoutRef(root, await refOf(root, payload.ref))
      return { ok: true, branch: result.branch, detached: result.detached }
    }
    case 'create-branch-from': {
      const source = await refOf(root, payload.source)
      const name = await branchNameOf(root, payload.name)
      await createBranchFrom(root, source, name)
      return { ok: true, branch: name }
    }
    case 'rename-branch': {
      const name = await branchNameOf(root, payload.name)
      await renameBranch(root, name)
      return { ok: true, branch: name }
    }
    case 'diff': {
      const path = filePathOf(payload.path)
      const origPath = optionalFilePathOf(payload.origPath)
      if (payload.commit !== undefined) {
        return readCommitDiff(root, path, commitOf(payload.commit), origPath)
      }
      return readDiff(root, path, payload.staged === true, payload.untracked === true, origPath)
    }
    default:
      throw new GitGraphError('unknown-operation', `Unknown operation "${String(op)}".`, 400)
  }
}
