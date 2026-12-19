/**
 * Create a repository in the Session working directory.
 *
 * The directory must not already be inside a repository or carry `.git`
 * metadata. Starter files are only written when their paths are unused, and an
 * initial commit covers only the files this command wrote, so files that were
 * already in the workspace stay untracked.
 */
import { lstat, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { InitLicense, InitObjectFormat } from '../../shared/git.ts'
import { GitGraphError } from '../errors.ts'
import { findRepositoryRoot, gitOrThrow, runGit } from './exec.ts'
import { downloadLicenseText } from './license.ts'

const GITIGNORE_TEMPLATE = [
  '# OS and editor files',
  '.DS_Store',
  'Thumbs.db',
  '*.swp',
  '*.swo',
  '*~',
  '',
  '# Logs and temporary files',
  '*.log',
  '*.tmp',
  '',
  '# Local environment files',
  '.env',
  '.env.*',
  '!.env.example',
  '',
].join('\n')

/** Options of one repository creation. */
export interface InitRepositoryOptions {
  /** Validated initial branch name. */
  readonly branch: string
  /** Whether to write the shared starter `.gitignore`. */
  readonly gitignore: boolean
  /** Object hash algorithm for the repository. */
  readonly objectFormat: InitObjectFormat
  /** License to download for `LICENSE`, or `none`. */
  readonly license: InitLicense
  /** Whether to write a starter `README.md`. */
  readonly readme: boolean
  /** Whether to commit the files this creation wrote. */
  readonly initialCommit: boolean
}

/** One starter file the creation writes. */
interface StarterFile {
  readonly name: string
  readonly content: string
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
 * Refuse an initial commit when Git cannot name its author or committer.
 * @param cwd - Session working directory, even before a repository exists.
 */
async function assertIdentity(cwd: string): Promise<void> {
  for (const variable of ['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT']) {
    const identity = await runGit(cwd, ['var', variable])
    if (identity.ok) continue
    if (identity.code === 'ENOENT')
      throw new GitGraphError('git-unavailable', 'Git could not be run on the Host.', 503)
    throw new GitGraphError(
      'git-identity-missing',
      'Configure Git user.name and user.email before creating an initial commit.',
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
  if ((await findRepositoryRoot(cwd)) !== null) {
    throw new GitGraphError(
      'repository-exists',
      'The working directory is already inside a Git repository.',
      409,
    )
  }
  if (await entryExists(join(cwd, '.git'))) {
    throw new GitGraphError(
      'repository-exists',
      'The working directory already contains Git metadata.',
      409,
    )
  }
  const files: StarterFile[] = []
  if (options.gitignore) {
    files.push({ name: '.gitignore', content: GITIGNORE_TEMPLATE })
  }
  if (options.readme) {
    files.push({ name: 'README.md', content: `# ${basename(cwd)}\n` })
  }
  const starterNames = files.map((file) => file.name)
  if (options.license !== 'none') starterNames.push('LICENSE')
  for (const name of starterNames) {
    if (await entryExists(join(cwd, name))) {
      throw new GitGraphError(
        'init-file-exists',
        `"${name}" already exists in the working directory.`,
        409,
      )
    }
  }
  if (options.initialCommit) await assertIdentity(cwd)
  if (options.license !== 'none') {
    const text = await downloadLicenseText(options.license)
    files.push({ name: 'LICENSE', content: text.endsWith('\n') ? text : `${text}\n` })
  }
  // State the format even for SHA-1 so a configured `init.defaultObjectFormat`
  // cannot override the choice made in the form.
  await gitOrThrow(cwd, ['init', '-b', options.branch, `--object-format=${options.objectFormat}`])
  for (const file of files) {
    try {
      await writeFile(join(cwd, file.name), file.content, { flag: 'wx' })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        throw new GitGraphError(
          'init-file-exists',
          `"${file.name}" already exists in the working directory.`,
          409,
        )
      }
      throw new GitGraphError(
        'git-command-failed',
        error instanceof Error ? error.message : `Could not write ${file.name}.`,
        409,
      )
    }
  }
  if (options.initialCommit) {
    const names = files.map((file) => file.name)
    // Only the starter files enter the first commit; existing workspace files
    // stay untracked for the user to review and stage themselves.
    if (names.length > 0) await gitOrThrow(cwd, ['add', '--', ...names])
    await gitOrThrow(cwd, [
      'commit',
      '--no-gpg-sign',
      ...(names.length === 0 ? ['--allow-empty'] : []),
      '-m',
      'Initial commit',
    ])
  }
  return options.branch
}
