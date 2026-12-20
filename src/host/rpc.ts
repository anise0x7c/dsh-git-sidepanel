/**
 * The guarded RPC operations and their route paths.
 *
 * One operation per request: the payload names a Session and an operation. A
 * repository operation names the Host-assigned `repoId`, which this module
 * resolves to a canonical root inside the Session's allowed scope, so the
 * browser never sends a repository path of its own. This module only validates
 * non-path fields and dispatches; file paths and mutations live under `git/`,
 * and none of them run through a shell.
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
import { discardPath, ignorePath, stagePaths, unstagePaths } from './git/changes.ts'
import { cloneRepository } from './git/clone.ts'
import { readCommitDiff, readDiff } from './git/diff.ts'
import { readCommitDetails, readHistory } from './git/history.ts'
import { initRepository } from './git/init.ts'
import {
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
  readSyncAction,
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
  repositoryScopeOf,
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
  'undo-commit',
  'checkout-ref',
  'create-branch-from',
  'rename-branch',
  'diff',
])

/**
 * Dispatch one operation inside the repository containing a Session's directory.
 * @param ctx - Host context.
 * @param payload - validated request.
 * @param registry - repository watch registry owned by the route setup.
 * @param directory - repository identity directory owned by the plugin instance.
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
  // Unsubscribing must work even when the Session or its directory is gone:
  // the watcher is keyed by the panel, not by the Session.
  if (op === 'unwatch') {
    registry.unwatch(panelOf(payload))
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
  const cwd = await resolveSessionDirectory(ctx, payload.sessionId, (reason, detail) => {
    // Resolution runs before the output scope exists, so the entry is tagged
    // with the wire identity instead of the active Session.
    logPluginWarning(
      'session',
      reasonLine(reason, detail),
      typeof payload.sessionId === 'string' ? payload.sessionId : undefined,
    )
  })
  if (!existsSync(cwd))
    throw new GitGraphError(
      'workspace-not-found',
      `The working directory "${cwd}" does not exist.`,
      404,
    )
  // Tag every Git call below with the Session that asked for it, so the
  // output channel can keep two panels' commands apart.
  const sessionId = payload.sessionId as string
  return runWithOutputSession(sessionId, () =>
    dispatchInSession(ctx, payload, registry, directory, cwd, sessionId, settings),
  )
}

/**
 * Dispatch one already-resolved Session operation inside its output scope.
 * @param ctx - Host context.
 * @param payload - validated request.
 * @param registry - repository watch registry.
 * @param directory - repository identity directory.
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
    return directory.discover(sessionId, cwd, repositoryScopeOf(payload.scope))
  }
  if (op === 'repository-sync-states') {
    const repoIds = repositoryIdsOf(payload.repoIds)
    const actions: RepositorySyncActionEntry[] = []
    for (let start = 0; start < repoIds.length; start += 6) {
      const chunk = repoIds.slice(start, start + 6)
      const answers = await Promise.all(
        chunk.map(async (repoId): Promise<RepositorySyncActionEntry | null> => {
          try {
            const { root } = await directory.resolve(sessionId, cwd, repoId)
            return { repoId, action: await readSyncAction(root) }
          } catch {
            // Stale identities are omitted; discovery refresh removes their rows.
            return null
          }
        }),
      )
      for (const answer of answers) {
        if (answer !== null) actions.push(answer)
      }
    }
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
  if (op === 'status') return readStatus(root, cwd)
  if (op === 'generate-commit-message')
    return generateCommitMessage(ctx, root, payload.sessionId, settings)
  if (op === 'watch') return registry.watch(root, panelOf(payload))

  switch (op) {
    case 'references':
      return readGraphReferences(root)
    case 'history': {
      const offset = historyOffsetOf(payload.offset)
      const [page, references] = await Promise.all([
        readHistory(root, offset),
        readGraphReferences(root),
      ])
      return { commits: page.commits, hasMore: page.hasMore, references }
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
      await stagePaths(root, payload.paths)
      return { ok: true }
    case 'unstage':
      await unstagePaths(root, payload.paths)
      return { ok: true }
    case 'discard':
      await discardPath(root, payload.path, payload.untracked === true)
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
      if (payload.commit !== undefined) {
        return readCommitDiff(
          root,
          path,
          commitOf(payload.commit),
          optionalFilePathOf(payload.origPath),
        )
      }
      return readDiff(root, path, payload.staged === true, payload.untracked === true)
    }
    default:
      throw new GitGraphError('unknown-operation', `Unknown operation "${String(op)}".`, 400)
  }
}
