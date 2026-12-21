/**
 * Create a repository in the Session working directory.
 *
 * The directory must not already be inside a repository or carry `.git`
 * metadata. Creation writes only Git metadata, leaving every workspace file
 * untouched and untracked.
 */
import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import type { InitObjectFormat } from '../../shared/git.ts'
import { GitGraphError } from '../errors.ts'
import { findRepositoryRoot, gitOrThrow } from './exec.ts'

/** Options of one repository creation. */
export interface InitRepositoryOptions {
  /** Validated initial branch name. */
  readonly branch: string
  /** Object hash algorithm for the repository. */
  readonly objectFormat: InitObjectFormat
}

/**
 * Whether a path exists in the workspace without following symbolic links.
 * @param path - absolute path to inspect.
 * @returns true when any entry, including a dangling link, occupies the path.
 */
async function entryExists(path: string): Promise<boolean> {
  try {
    await lstat(path)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw new GitGraphError(
      'git-command-failed',
      error instanceof Error ? error.message : 'Could not inspect the working directory.',
      409,
    )
  }
}

/**
 * Refuse a directory that already carries `.git` metadata, without following
 * symbolic links or running Git.
 * @param cwd - absolute Session working directory.
 */
export async function assertNoGitMetadata(cwd: string): Promise<void> {
  if (await entryExists(join(cwd, '.git'))) {
    throw new GitGraphError(
      'repository-exists',
      'The working directory already contains Git metadata.',
      409,
    )
  }
}

/**
 * Refuse a directory that cannot receive a new repository.
 * @param cwd - absolute Session working directory.
 */
export async function assertInitTargetAvailable(cwd: string): Promise<void> {
  await assertNoGitMetadata(cwd)
  if ((await findRepositoryRoot(cwd)) !== null) {
    throw new GitGraphError(
      'repository-exists',
      'The working directory is already inside a Git repository.',
      409,
    )
  }
}

/**
 * Initialize a repository in one directory.
 * @param cwd - absolute Session working directory.
 * @param options - validated creation options.
 * @returns the initial branch name.
 */
export async function initRepository(cwd: string, options: InitRepositoryOptions): Promise<string> {
  await assertInitTargetAvailable(cwd)
  // State the format even for SHA-1 so a configured `init.defaultObjectFormat`
  // cannot override the choice made in the form.
  await gitOrThrow(cwd, ['init', '-b', options.branch, `--object-format=${options.objectFormat}`])
  return options.branch
}
