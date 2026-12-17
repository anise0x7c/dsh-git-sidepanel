/**
 * Pure availability rules of the menu commands.
 *
 * Every guard answers the same two questions in the same order: is the panel
 * idle, and does the repository offer what this command needs. Keeping them
 * here means a menu row never re-spells `detached`, `unborn` or `upstream`.
 */

import type { CommandContext, CommandGuard } from './context.ts'

/**
 * Whether one command may start right now.
 * @param guard - what the command needs.
 * @param context - what this panel render offers.
 * @returns true when the panel is idle and the repository satisfies the guard.
 */
export function allows(guard: CommandGuard, context: CommandContext): boolean {
  const { repo, refs } = context
  if (guard === 'none') return true
  if (refs.busy.current !== null) return false
  if (guard === 'idle') return true
  if (guard === 'no-repository') return repo === null
  if (repo === null) return false
  if (guard === 'commit') return repo.headOid !== null
  if (guard === 'rebase') return repo.state === 'rebase'
  if (guard === 'repository') return true
  if (guard === 'named') return repo.branch !== null
  if (guard === 'head') return repo.unborn !== true && repo.headOid !== null
  if (repo.detached === true || repo.unborn === true) return false
  if (guard === 'branch') return true
  return repo.upstream !== null && repo.upstream !== undefined
}
