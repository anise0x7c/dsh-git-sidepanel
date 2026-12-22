/**
 * Temporary Git workspace fixtures for the real-DSH Chromium specs.
 *
 * Every repository lives below one `mkdtemp` root under the OS temp directory,
 * uses a local identity, and is cleaned up by its test. No helper writes inside
 * the project checkout.
 */

import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const PREFIX = 'dsh-git-sidepanel-e2e-'

/** Create one isolated temporary root for a test's repositories. */
export async function createTempRoot(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), PREFIX))
}

/** Remove one test's temporary root after checking it is the owned directory. */
export async function removeTempRoot(root: string): Promise<void> {
  assert.equal(path.dirname(root), tmpdir())
  assert.ok(path.basename(root).startsWith(PREFIX))
  await rm(root, { recursive: true, force: true })
}

/** Run one literal Git command in a fixture repository. */
export async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
      GIT_CONFIG_NOSYSTEM: '1',
    },
  })
  return stdout
}

/** Initialize one repository with a deterministic local identity. */
export async function initRepo(directory: string, branch = 'main'): Promise<string> {
  await mkdir(directory, { recursive: true })
  await git(directory, 'init', '-q', '-b', branch)
  await git(directory, 'config', 'user.name', 'E2E Tester')
  await git(directory, 'config', 'user.email', 'e2e@example.test')
  await git(directory, 'config', 'commit.gpgsign', 'false')
  await git(directory, 'config', 'core.autocrlf', 'false')
  return directory
}

/** Write one repository-relative file, creating parent directories. */
export async function writeRepoFile(
  repo: string,
  relative: string,
  content: string,
): Promise<void> {
  const target = path.join(repo, relative)
  await mkdir(path.dirname(target), { recursive: true })
  await writeFile(target, content, 'utf8')
}

/** Read one repository-relative file as UTF-8. */
export async function readRepoFile(repo: string, relative: string): Promise<string> {
  return readFile(path.join(repo, relative), 'utf8')
}

/** Stage every current change and create a commit. */
export async function commitAll(repo: string, message: string): Promise<void> {
  await git(repo, 'add', '-A')
  await git(repo, 'commit', '-q', '-m', message)
}

/** Read Git's porcelain v1 status text. */
export async function porcelainStatus(repo: string): Promise<string> {
  return git(repo, 'status', '--porcelain=v1')
}

/** Read one staged blob from the index. */
export async function indexContent(repo: string, file: string): Promise<string> {
  return git(repo, 'show', `:${file}`)
}

/** Current checked-out branch name of one fixture repository. */
export async function currentBranch(repo: string): Promise<string> {
  return (await git(repo, 'rev-parse', '--abbrev-ref', 'HEAD')).trim()
}
