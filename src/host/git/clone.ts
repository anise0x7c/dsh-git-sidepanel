/**
 * Clone a remote repository into the Session working directory.
 *
 * The command runs before repository discovery, so a Session outside a
 * repository can use it. The destination was resolved inside the Session
 * directory by the wire layer; this module rechecks containment and that the
 * destination is still unused before Git runs.
 */
import { existsSync, type Stats } from 'node:fs'
import { lstat, realpath } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { GitGraphError } from '../errors.ts'
import { isOutsideRoot } from './paths.ts'
import { runRemote } from './remotes.ts'

/** Whether a filesystem lookup means a component is simply absent. */
function isMissing(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException).code
  return code === 'ENOENT' || code === 'ENOTDIR'
}

/**
 * Recheck that no existing component of the destination is a symbolic link and
 * that its deepest existing ancestor resolves inside the real Session root.
 * @param cwd - absolute Session working directory.
 * @param target - absolute destination inside `cwd`.
 */
async function assertAbsentOfSymlinks(cwd: string, target: string): Promise<void> {
  let realRoot: string
  try {
    realRoot = await realpath(cwd)
  } catch (error) {
    if (!isMissing(error)) throw error
    throw new GitGraphError(
      'path-outside-repository',
      'The clone target is outside the working directory.',
      400,
    )
  }
  let current = cwd
  let deepestExisting = cwd
  for (const part of relative(cwd, target).split(sep)) {
    current = join(current, part)
    let info: Stats
    try {
      info = await lstat(current)
    } catch (error) {
      if (isMissing(error)) break
      throw error
    }
    if (info.isSymbolicLink()) {
      throw new GitGraphError(
        'path-outside-repository',
        'The clone target passes through a symbolic link.',
        400,
      )
    }
    deepestExisting = current
  }
  if (deepestExisting === cwd) return
  let realExisting: string
  try {
    realExisting = await realpath(deepestExisting)
  } catch (error) {
    if (!isMissing(error)) throw error
    throw new GitGraphError(
      'path-outside-repository',
      'The clone target is outside the working directory.',
      400,
    )
  }
  if (isOutsideRoot(realRoot, realExisting)) {
    throw new GitGraphError(
      'path-outside-repository',
      'The clone target is outside the working directory.',
      400,
    )
  }
}

/**
 * Clone one URL into an unused directory inside the Session directory.
 * @param cwd - absolute Session working directory.
 * @param url - validated remote URL.
 * @param target - absolute destination inside `cwd`.
 * @returns the repository-relative destination with `/` separators.
 */
export async function cloneRepository(cwd: string, url: string, target: string): Promise<string> {
  if (isOutsideRoot(cwd, target)) {
    throw new GitGraphError(
      'path-outside-repository',
      'The clone target is outside the working directory.',
      400,
    )
  }
  await assertAbsentOfSymlinks(cwd, target)
  const path = relative(cwd, target).split(sep).join('/')
  if (existsSync(target)) {
    throw new GitGraphError('clone-target-exists', `"${path}" already exists.`, 409)
  }
  await runRemote(cwd, ['clone', '--', url, target])
  return path
}
