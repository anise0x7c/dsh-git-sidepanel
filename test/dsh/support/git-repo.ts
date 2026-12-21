/**
 * Real temporary Git repositories for real-DSH tests.
 *
 * Every repository lives under the ignored `.temp/dsh-test/repos/` directory,
 * has its own local identity and never reads the user's global Git config.
 * Tests clean up with `repo.dispose()` in an `after()` or `finally` hook.
 */
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdir, rm, writeFile as writeTextFile } from 'node:fs/promises'
import { devNull } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const WORKSPACE_ROOT = path.resolve(fileURLToPath(new URL('../../../', import.meta.url)))
const REPOS_ROOT = path.join(WORKSPACE_ROOT, '.temp', 'dsh-test', 'repos')

/** Options for creating one temporary Git repository. */
export interface CreateGitRepoOptions {
  /** Label included in the directory name for easier debugging. */
  readonly name?: string
  /** Parent directory; defaults to `.temp/dsh-test/repos`. */
  readonly root?: string
  /** Initial committed file; defaults to README.md. */
  readonly initialFile?: { readonly path: string; readonly content: string }
  /** Initial commit message; defaults to `initial commit`. */
  readonly initialCommitMessage?: string
}

/** One real temporary Git repository with convenience mutations. */
export interface GitRepo {
  /** Repository id (the directory name). */
  readonly id: string
  /** Absolute repository root. */
  readonly dir: string
  /** Write one file inside the repository, creating parent directories. */
  writeFile(relativePath: string, content: string): Promise<void>
  /** Stage the named paths, or everything when called with no paths. */
  stage(...paths: string[]): Promise<void>
  /** Commit the current index and return the new HEAD commit id. */
  commit(message: string): Promise<string>
  /** Read the current HEAD commit id. */
  head(): Promise<string>
  /** Run an arbitrary Git command in the repository and return stdout. */
  git(...args: string[]): Promise<string>
  /** Remove the repository directory; safe to call more than once. */
  dispose(): Promise<void>
}

function gitEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: devNull,
    GIT_TERMINAL_PROMPT: '0',
    LC_ALL: 'C',
  }
  delete env.GIT_DIR
  delete env.GIT_WORK_TREE
  delete env.GIT_INDEX_FILE
  delete env.GIT_OBJECT_DIRECTORY
  delete env.GIT_ALTERNATE_OBJECT_DIRECTORIES
  return env
}

function runGit(directory: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      args,
      {
        cwd: directory,
        env: gitEnv(),
        encoding: 'utf8',
        windowsHide: true,
        maxBuffer: 10 * 1024 * 1024,
      },
      (error, stdout, stderr) => {
        if (error !== null) {
          const detail = stderr.trim()
          reject(
            new Error(
              `git ${args.join(' ')} failed: ${error.message}${detail === '' ? '' : `\n${detail}`}`,
            ),
          )
          return
        }
        resolve(stdout)
      },
    )
  })
}

function slug(value: string): string {
  const cleaned = value
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
  return cleaned === '' ? 'repo' : cleaned
}

function stamp(now: Date): string {
  const pad = (value: number, width = 2): string => String(value).padStart(width, '0')
  return [
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`,
    `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`,
    pad(now.getMilliseconds(), 3),
  ].join('-')
}

function resolveInside(directory: string, relativePath: string): string {
  const target = path.resolve(directory, relativePath)
  const relative = path.relative(directory, target)
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Refusing to write outside the repository: ${relativePath}`)
  }
  return target
}

/**
 * Create a real temporary Git repository with an initial commit.
 * @param options - name, parent directory and initial content options.
 * @returns the repository handle.
 */
export async function createGitRepo(options: CreateGitRepoOptions = {}): Promise<GitRepo> {
  const reposRoot = options.root ?? REPOS_ROOT
  await mkdir(reposRoot, { recursive: true })
  const id = `${stamp(new Date())}-${randomBytes(3).toString('hex')}-${slug(options.name ?? 'repo')}`
  const dir = path.join(reposRoot, id)
  await mkdir(dir, { recursive: true })
  await runGit(dir, ['init', '-b', 'main'])
  await runGit(dir, ['config', 'user.name', 'DSH Test'])
  await runGit(dir, ['config', 'user.email', 'dsh-test@example.invalid'])
  await runGit(dir, ['config', 'commit.gpgsign', 'false'])
  await runGit(dir, ['config', 'core.autocrlf', 'false'])

  const initial = options.initialFile ?? {
    path: 'README.md',
    content: '# DSH test repository\n',
  }
  const initialPath = resolveInside(dir, initial.path)
  await mkdir(path.dirname(initialPath), { recursive: true })
  await writeTextFile(initialPath, initial.content, 'utf8')
  await runGit(dir, ['add', '--', initial.path])
  await runGit(dir, ['commit', '-m', options.initialCommitMessage ?? 'initial commit'])

  let disposed = false
  const repo: GitRepo = {
    id,
    dir,
    async writeFile(relativePath, content) {
      const target = resolveInside(dir, relativePath)
      await mkdir(path.dirname(target), { recursive: true })
      await writeTextFile(target, content, 'utf8')
    },
    async stage(...paths) {
      if (paths.length === 0) await runGit(dir, ['add', '-A'])
      else await runGit(dir, ['add', '--', ...paths])
    },
    async commit(message) {
      await runGit(dir, ['commit', '-m', message])
      return (await runGit(dir, ['rev-parse', 'HEAD'])).trim()
    },
    async head() {
      return (await runGit(dir, ['rev-parse', 'HEAD'])).trim()
    },
    async git(...args) {
      return runGit(dir, args)
    },
    async dispose() {
      if (disposed) return
      disposed = true
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    },
  }
  return repo
}

/**
 * Run a callback with one temporary repository and always dispose it.
 * @param callback - work to run against the repository.
 * @param options - repository creation options.
 * @returns the callback's result.
 */
export async function withGitRepo<T>(
  callback: (repo: GitRepo) => Promise<T>,
  options: CreateGitRepoOptions = {},
): Promise<T> {
  const repo = await createGitRepo(options)
  try {
    return await callback(repo)
  } finally {
    await repo.dispose()
  }
}
