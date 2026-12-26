/**
 * Merge, rebase and branch-history operations from the Source Control menu.
 *
 * References arrive validated. Each command resolves the reference to a commit
 * id first, so Git never has to reinterpret a browser-supplied name, and runs
 * as a literal argument vector without a shell.
 */
import { GitGraphError } from '../errors.ts'
import { branchExists } from './branches.ts'
import { gitExitCode, gitFailure, gitOrThrow, readGitDirectory, runGit } from './exec.ts'
import { checkoutBranch, checkoutDetached, createBranch } from './mutations.ts'
import { repositoryStateAt } from './status.ts'

/** Result of checking out an arbitrary reference. */
export interface RefCheckout {
  /** Local branch now checked out, or null for a detached HEAD. */
  branch: string | null
  /** Whether the checkout left HEAD detached. */
  detached: boolean
}

/**
 * Read the checked-out branch name.
 * @param root - repository root.
 * @returns branch name, or null for a detached HEAD.
 * @throws GitGraphError when Git cannot answer.
 */
async function currentBranchOrNull(root: string): Promise<string | null> {
  const result = await runGit(root, ['symbolic-ref', '--quiet', '--short', 'HEAD'])
  if (result.ok) {
    const branch = result.stdout.trim()
    return branch === '' ? null : branch
  }
  // `symbolic-ref --quiet` exits 1 for a detached HEAD; that is its answer.
  if (gitExitCode(result) === 1) return null
  throw gitFailure(result, 'symbolic-ref')
}

/**
 * Read the commit id a reference names.
 * @param root - repository root.
 * @param ref - validated reference.
 * @returns full commit id.
 * @throws GitGraphError when the reference does not name a commit.
 */
async function commitIdOf(root: string, ref: string): Promise<string> {
  const result = await runGit(root, [
    'rev-parse',
    '--verify',
    '--quiet',
    '--end-of-options',
    `${ref}^{commit}`,
  ])
  const oid = result.ok ? result.stdout.trim() : ''
  if (oid !== '') return oid
  if (!result.ok && gitExitCode(result) === undefined) throw gitFailure(result, 'rev-parse')
  throw new GitGraphError('unknown-ref', `"${ref}" does not name a commit.`, 404)
}

/**
 * Refuse an operation whose target is the checked-out branch itself.
 * @param root - repository root.
 * @param ref - validated reference.
 */
async function rejectCurrentBranch(root: string, ref: string): Promise<void> {
  const branch = await currentBranchOrNull(root)
  if (branch !== null && (ref === branch || ref === `refs/heads/${branch}`)) {
    throw new GitGraphError(
      'bad-request',
      `The current branch "${branch}" cannot be used as the target.`,
      400,
    )
  }
}

/**
 * Check out a branch, tag or commit.
 *
 * A value naming a local branch produces an attached checkout; anything else is
 * detached at the commit it resolves to.
 * @param root - repository root.
 * @param ref - validated reference.
 * @returns the checkout result.
 */
export async function checkoutRef(root: string, ref: string): Promise<RefCheckout> {
  const local = ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : ref
  if (local !== '' && (await branchExists(root, local))) {
    await checkoutBranch(root, local)
    return { branch: local, detached: false }
  }
  const oid = await commitIdOf(root, ref)
  await checkoutDetached(root, oid)
  return { branch: null, detached: true }
}

/**
 * Create and switch to a branch at the commit a reference names.
 * @param root - repository root.
 * @param source - validated source reference.
 * @param name - validated new branch name.
 * @returns the checked-out branch name.
 */
export async function createBranchFrom(
  root: string,
  source: string,
  name: string,
): Promise<string> {
  await createBranch(root, await commitIdOf(root, source), name)
  return name
}

/**
 * Rename the checked-out branch.
 * @param root - repository root.
 * @param name - validated new branch name.
 */
export async function renameBranch(root: string, name: string): Promise<void> {
  const branch = await currentBranchOrNull(root)
  if (branch === null) {
    throw new GitGraphError('no-current-branch', 'No branch is checked out.', 409)
  }
  await gitOrThrow(root, ['branch', '-m', name])
}

/**
 * Merge the commit a reference names into the checked-out branch.
 * @param root - repository root.
 * @param ref - validated reference.
 */
export async function mergeRef(root: string, ref: string): Promise<void> {
  await rejectCurrentBranch(root, ref)
  await gitOrThrow(root, ['merge', '--no-edit', await commitIdOf(root, ref)])
}

/**
 * Rebase the checked-out branch onto the commit a reference names.
 * @param root - repository root.
 * @param ref - validated reference.
 */
export async function rebaseRef(root: string, ref: string): Promise<void> {
  await rejectCurrentBranch(root, ref)
  await gitOrThrow(root, ['rebase', await commitIdOf(root, ref)])
}

/**
 * Abort the rebase in progress; a missing rebase is a Git failure.
 * @param root - repository root.
 */
export async function abortRebase(root: string): Promise<void> {
  await gitOrThrow(root, ['rebase', '--abort'])
}

/**
 * Abort the merge in progress; a missing merge is refused before Git runs.
 * @param root - repository root.
 */
export async function abortMerge(root: string): Promise<void> {
  const gitDirectory = await readGitDirectory(root)
  const state = gitDirectory === null ? 'idle' : repositoryStateAt(gitDirectory)
  if (state !== 'merge') {
    throw new GitGraphError('merge-not-in-progress', 'No merge is in progress.', 409)
  }
  await gitOrThrow(root, ['merge', '--abort'])
}

/**
 * Undo the newest commit while keeping its changes staged.
 * @param root - repository root.
 */
export async function undoCommit(root: string): Promise<void> {
  const head = await runGit(root, ['rev-parse', '--verify', '--quiet', 'HEAD'])
  if (!head.ok) {
    if (gitExitCode(head) === undefined) throw gitFailure(head, 'rev-parse')
    throw new GitGraphError('unborn-branch', 'The current branch has no commits yet.', 409)
  }
  await gitOrThrow(root, ['reset', '--soft', 'HEAD~1'])
}
