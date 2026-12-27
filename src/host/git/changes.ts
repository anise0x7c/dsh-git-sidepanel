/**
 * Working-tree, index and ignore-file mutations for one file-action request.
 *
 * Paths are validated and passed to Git literally by the callers in this
 * module; the RPC dispatcher only validates the non-path wire fields. Every
 * rename-aware action carries the rename source beside its target path.
 */
import type { ConflictBlockTarget, ConflictResolution, DiscardSide } from '../../shared/git.ts'
import { GitGraphError } from '../errors.ts'
import { parseConflictFile, replaceConflictBlock } from './conflict-blocks.ts'
import { gitFailure, gitOrThrow, runGit } from './exec.ts'
import { hasOrdinaryParents, removeUntrackedPath, rewriteTrackedTextFile } from './files.ts'
import { appendGitignoreRule } from './ignore.ts'
import { resolveRepositoryPath, resolveRepositoryPaths } from './paths.ts'

/** One validated file action target. */
interface ResolvedTarget {
  path: string
  origPath?: string
}

/** One validated discard target, including Git's untracked authority hint. */
interface ResolvedDiscardTarget extends ResolvedTarget {
  untracked: boolean
}

/**
 * Validate one entry list from the wire.
 * @param root - repository root.
 * @param input - untrusted entries value.
 * @param withUntracked - whether entries carry the discard flag.
 * @returns validated targets in request order.
 */
function readTargets(
  root: string,
  input: unknown,
  withUntracked: boolean,
): ResolvedDiscardTarget[] {
  if (!Array.isArray(input) || input.length === 0) {
    throw new GitGraphError('bad-request', 'At least one path entry is required.', 400)
  }
  if (input.length > 2000) {
    throw new GitGraphError('bad-request', 'Too many path entries in one request.', 400)
  }
  const targets: ResolvedDiscardTarget[] = []
  for (const item of input as unknown[]) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      throw new GitGraphError('bad-request', 'A path entry object is required.', 400)
    }
    const record = item as Record<string, unknown>
    const [path] = resolveRepositoryPaths(root, [record.path])
    if (path === undefined) {
      throw new GitGraphError('bad-request', 'A file path is required.', 400)
    }
    const origPath =
      record.origPath === undefined ? undefined : resolveRepositoryPaths(root, [record.origPath])[0]
    if (withUntracked && record.untracked !== undefined && typeof record.untracked !== 'boolean') {
      throw new GitGraphError('bad-request', 'The untracked flag must be a boolean.', 400)
    }
    targets.push({
      path,
      ...(origPath === undefined || origPath === path ? {} : { origPath }),
      untracked: record.untracked === true,
    })
  }
  return targets
}

/**
 * Deduplicate paths while keeping the first occurrence.
 * @param paths - paths in request order.
 * @returns unique paths.
 */
function uniquePaths(paths: readonly string[]): string[] {
  const unique: string[] = []
  const seen = new Set<string>()
  for (const path of paths) {
    if (seen.has(path)) continue
    seen.add(path)
    unique.push(path)
  }
  return unique
}

/**
 * Paths for an index operation that must cover both sides of a rename.
 * @param targets - validated targets.
 * @returns unique target and rename-source paths.
 */
function indexTargetPaths(targets: readonly ResolvedTarget[]): string[] {
  return uniquePaths(
    targets.flatMap((target) =>
      target.origPath === undefined ? [target.path] : [target.origPath, target.path],
    ),
  )
}

/**
 * Find which candidate paths are currently present in the index.
 * @param root - repository root.
 * @param paths - candidate paths.
 * @returns the subset present in the index.
 */
async function pathsInIndex(root: string, paths: readonly string[]): Promise<Set<string>> {
  const unique = uniquePaths(paths)
  if (unique.length === 0) return new Set()
  const output = await gitOrThrow(root, ['ls-files', '-z', '--', ...unique])
  return new Set(output.split('\0').filter((path) => path !== ''))
}

/**
 * Restore index entries for the requested paths to HEAD.
 *
 * An unborn branch has no HEAD to restore from, so removing the entries from
 * the index is the matching negative answer.
 * @param root - repository root.
 * @param paths - literal repository-relative paths.
 */
async function restoreIndex(root: string, paths: readonly string[]): Promise<void> {
  const restored = await runGit(root, ['restore', '--staged', '--', ...paths])
  if (restored.ok) return
  if (restored.failure !== 'exit') throw gitFailure(restored, 'restore')
  const removed = await runGit(root, [
    'rm',
    '--cached',
    '-r',
    '--quiet',
    '--ignore-unmatch',
    '--',
    ...paths,
  ])
  if (!removed.ok) {
    throw gitFailure(
      removed,
      'rm',
      removed.stderr.trim() || restored.stderr.trim() || 'git restore failed',
    )
  }
}

/**
 * Restore working-tree files from the index.
 * @param root - repository root.
 * @param paths - literal repository-relative paths.
 */
async function restoreWorktree(root: string, paths: readonly string[]): Promise<void> {
  const restored = await runGit(root, ['restore', '--worktree', '--', ...paths])
  if (restored.ok) return
  throw gitFailure(restored, 'restore')
}

/**
 * List requested paths that still have unmerged index entries.
 * @param root - repository root.
 * @param paths - validated literal repository-relative paths; omit to check the whole index.
 * @returns unmerged paths in Git's listing order, without duplicates.
 */
export async function unmergedPaths(root: string, paths?: readonly string[]): Promise<string[]> {
  const args = ['ls-files', '-u', '-z']
  if (paths !== undefined) {
    const unique = uniquePaths(paths)
    if (unique.length === 0) return []
    args.push('--', ...unique)
  }
  const output = await gitOrThrow(root, args)
  const unmerged = new Set<string>()
  for (const record of output.split('\0')) {
    const tab = record.indexOf('\t')
    if (tab === -1) continue
    const path = record.slice(tab + 1)
    if (path !== '') unmerged.add(path)
  }
  return [...unmerged]
}

/**
 * Refuse a repository change before it runs when any target path is unmerged.
 * @param root - repository root.
 * @param paths - validated literal repository-relative paths; omit to check the whole index.
 */
export async function assertNoUnmerged(root: string, paths?: readonly string[]): Promise<void> {
  const unmerged = await unmergedPaths(root, paths)
  if (unmerged.length === 0) return
  throw new GitGraphError(
    'conflict-unresolved',
    'Resolve the merge conflicts before staging, unstaging, discarding or committing.',
    409,
  )
}

/**
 * Read the stages present for one unresolved path.
 * @param root - repository root.
 * @param path - validated literal repository-relative path.
 * @returns stage numbers 1 through 3 that have an index entry.
 */
async function unmergedStages(root: string, path: string): Promise<Set<number>> {
  const output = await gitOrThrow(root, ['ls-files', '-u', '-z', '--', path])
  const stages = new Set<number>()
  for (const record of output.split('\0')) {
    const tab = record.indexOf('\t')
    if (tab === -1) continue
    const stage = Number(record.slice(0, tab).split(' ').at(-1))
    if (stage === 1 || stage === 2 || stage === 3) stages.add(stage)
  }
  return stages
}

/**
 * Resolve one unmerged path explicitly.
 *
 * `ours` and `theirs` take that side from the index and stage the result; when
 * the chosen side deleted the file, the deletion is staged instead. `worktree`
 * stages the current working copy as the resolution. Only a path that is
 * still unmerged can be resolved, so a stale request changes nothing.
 * @param root - repository root.
 * @param rawPath - wire path.
 * @param resolution - which content resolves the conflict.
 */
export async function resolveConflict(
  root: string,
  rawPath: unknown,
  resolution: ConflictResolution,
): Promise<void> {
  const [path] = resolveRepositoryPaths(root, [rawPath])
  if (path === undefined) {
    throw new GitGraphError('bad-request', 'A file path is required.', 400)
  }
  const stages = await unmergedStages(root, path)
  if (stages.size === 0) {
    throw new GitGraphError('not-unmerged', 'This path has no unresolved conflict.', 409)
  }
  await hasOrdinaryParents(root, resolveRepositoryPath(root, path), path)
  if (resolution === 'worktree') {
    const checked = await runGit(root, ['diff', '--check', '--', path])
    if (!checked.ok) {
      if (checked.failure !== 'exit') throw gitFailure(checked, 'diff --check')
      if (`${checked.stdout}\n${checked.stderr}`.includes('leftover conflict marker')) {
        throw new GitGraphError(
          'conflict-markers',
          'The file still contains conflict markers. Resolve them or choose ours or theirs before marking it resolved.',
          409,
        )
      }
    }
    await gitOrThrow(root, ['add', '-A', '--', path])
    return
  }
  const stage = resolution === 'ours' ? 2 : 3
  if (stages.has(stage)) {
    await gitOrThrow(root, ['checkout', `--${resolution}`, '--', path])
    await gitOrThrow(root, ['add', '-A', '--', path])
    return
  }
  await gitOrThrow(root, ['rm', '--quiet', '-f', '--', path])
}

/**
 * Replace one conflict block in the working copy with the chosen side or both
 * sides. The index is left untouched and the path stays unresolved until it is
 * staged or marked resolved; a stale selection changes nothing.
 * @param root - repository root.
 * @param rawPath - wire path.
 * @param target - block identity the user saw and the chosen sides.
 */
export async function resolveConflictBlock(
  root: string,
  rawPath: unknown,
  target: ConflictBlockTarget,
): Promise<void> {
  const [path] = resolveRepositoryPaths(root, [rawPath])
  if (path === undefined) {
    throw new GitGraphError('bad-request', 'A file path is required.', 400)
  }
  const stages = await unmergedStages(root, path)
  if (stages.size === 0) {
    throw new GitGraphError('not-unmerged', 'This path has no unresolved conflict.', 409)
  }
  await rewriteTrackedTextFile(root, path, (text) => {
    const { blocks } = parseConflictFile(text)
    const block = blocks[target.index]
    if (
      block === undefined ||
      block.startLine !== target.startLine ||
      block.marker !== target.marker
    ) {
      throw new GitGraphError(
        'conflict-block-stale',
        'This conflict block has changed. Refresh the diff and try again.',
        409,
      )
    }
    return replaceConflictBlock(text, block, target.choice)
  })
}

/**
 * Stage the requested targets.
 *
 * A rename source is staged beside its target only while it is still in the
 * index: an unstaged rename needs both sides, while a rename already staged
 * must not restage an unrelated path at the old name.
 * @param root - repository root.
 * @param input - wire entries.
 */
export async function stagePaths(root: string, input: unknown): Promise<void> {
  const targets = readTargets(root, input, false)
  await assertNoUnmerged(root, indexTargetPaths(targets))
  const inIndex = await pathsInIndex(
    root,
    targets.flatMap((target) => (target.origPath === undefined ? [] : [target.origPath])),
  )
  const paths = uniquePaths(
    targets.flatMap((target) =>
      target.origPath !== undefined && inIndex.has(target.origPath)
        ? [target.origPath, target.path]
        : [target.path],
    ),
  )
  await gitOrThrow(root, ['add', '-A', '--', ...paths])
}

/**
 * Unstage the requested targets, including both sides of a staged rename.
 * @param root - repository root.
 * @param input - wire entries.
 */
export async function unstagePaths(root: string, input: unknown): Promise<void> {
  const targets = readTargets(root, input, false)
  const paths = indexTargetPaths(targets)
  await assertNoUnmerged(root, paths)
  await restoreIndex(root, paths)
}

/**
 * Discard changes on one side of the index for the requested targets.
 *
 * `worktree` restores tracked files from the index and deletes verified
 * untracked files, preserving staged content. `index` restores the index from
 * HEAD and keeps working-tree files untouched. Every target is attempted when
 * the request has more than one entry; a failed item is collected so completed
 * items stay completed and the failure is reported without a silent partial
 * state.
 * @param root - repository root.
 * @param side - side of the index to act on.
 * @param input - wire entries.
 */
export async function discardPaths(root: string, side: DiscardSide, input: unknown): Promise<void> {
  const targets = readTargets(root, input, true)
  if (side === 'index' && targets.some((target) => target.untracked)) {
    throw new GitGraphError(
      'bad-request',
      'An untracked file has no staged change to discard.',
      400,
    )
  }
  await assertNoUnmerged(root, indexTargetPaths(targets))
  const origPathsInIndex =
    side === 'worktree'
      ? await pathsInIndex(
          root,
          targets.flatMap((target) => (target.origPath === undefined ? [] : [target.origPath])),
        )
      : new Set<string>()
  const failures: Array<{ path: string; error: unknown }> = []
  for (const target of targets) {
    try {
      if (side === 'index') {
        await restoreIndex(root, indexTargetPaths([target]))
      } else if (target.untracked) {
        await removeUntrackedPath(root, target.path)
      } else {
        const paths =
          target.origPath !== undefined && origPathsInIndex.has(target.origPath)
            ? uniquePaths([target.origPath, target.path])
            : [target.path]
        await restoreWorktree(root, paths)
      }
    } catch (error) {
      failures.push({ path: target.path, error })
    }
  }
  if (failures.length === 0) return
  if (targets.length === 1) {
    const failure = failures[0]?.error
    if (failure instanceof GitGraphError) throw failure
    throw new GitGraphError(
      'git-command-failed',
      failure instanceof Error ? failure.message : 'discard failed',
      409,
    )
  }
  const first = failures[0]?.error
  const detail = first instanceof Error && first.message !== '' ? ` ${first.message}` : ''
  throw new GitGraphError(
    'discard-partial',
    `${failures.length} of ${targets.length} changes could not be discarded.${detail}`,
    409,
  )
}

/**
 * Append a literal ignore rule for one repository-relative path.
 * @param root - repository root.
 * @param rawPath - wire path.
 */
export async function ignorePath(root: string, rawPath: unknown): Promise<void> {
  resolveRepositoryPath(root, rawPath)
  const path = rawPath as string
  if (path.includes('\n') || path.includes('\r')) {
    throw new GitGraphError(
      'bad-request',
      'The file path cannot be represented in .gitignore.',
      400,
    )
  }
  await appendGitignoreRule(root, path)
}
