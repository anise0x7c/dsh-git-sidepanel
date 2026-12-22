/**
 * Thin helpers for real temporary Git repositories in Host tests.
 */
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

/** Run Git in one directory and return its standard output. */
export async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd })
  return stdout
}

/** Create a temporary root under the OS temp directory. */
export async function makeTempRoot(label: string): Promise<string> {
  return mkdtemp(join(tmpdir(), `${label}-`))
}

/** Create a temporary directory under a test root. */
export async function makeTempDir(parent: string, prefix: string): Promise<string> {
  return mkdtemp(join(parent, `${prefix}-`))
}

/** Write one UTF-8 file, creating parent directories as needed. */
export async function write(cwd: string, path: string, content: string): Promise<void> {
  const target = join(cwd, path)
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, content, 'utf8')
}

/** Remove a test root after checking it is the directory the test created. */
export async function removeTempRoot(root: string): Promise<void> {
  if (dirname(root) !== tmpdir() || !basename(root).startsWith('dsh-git-sidepanel-')) {
    throw new Error(`refusing to remove unexpected test root ${root}`)
  }
  await rm(root, { recursive: true, force: true })
}
