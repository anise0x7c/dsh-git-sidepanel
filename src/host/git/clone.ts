/**
 * Clone a remote repository into the Session working directory.
 *
 * The command runs before repository discovery, so a Session outside a
 * repository can use it. The destination was resolved inside the Session
 * directory by the wire layer; this module rechecks containment and that the
 * destination is still unused before Git runs.
 */
import { existsSync } from 'node:fs'
import { relative, sep } from 'node:path'
import { GitGraphError } from '../errors.ts'
import { isOutsideRoot } from './paths.ts'
import { runRemote } from './remotes.ts'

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
  const path = relative(cwd, target).split(sep).join('/')
  if (existsSync(target)) {
    throw new GitGraphError('clone-target-exists', `"${path}" already exists.`, 409)
  }
  await runRemote(cwd, ['clone', '--', url, target])
  return path
}
