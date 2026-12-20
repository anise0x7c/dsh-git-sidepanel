/**
 * Session identity to working directory resolution.
 */
import type { HostContext } from './context.ts'
import { GitGraphError } from './errors.ts'

/**
 * Receives a working-directory lookup that failed before the header fallback.
 * @param reason - stable reason code.
 * @param detail - bounded failure text; never a path or a header value.
 */
export type SessionReporter = (reason: string, detail?: string) => void

/**
 * Resolve a Session's working directory without activating its Agent.
 *
 * The Session id is an addressing label, not caller authentication: the route
 * fence decides who may call this function, and a caller behind it can name any
 * Session it knows. Wire-shape validation happens in the dispatcher before this
 * lookup.
 * @param ctx - Host context.
 * @param sessionId - Session identity naming the directory to resolve.
 * @param report - receives a failed working-directory lookup.
 * @returns absolute directory.
 */
export async function resolveSessionDirectory(
  ctx: HostContext,
  sessionId: unknown,
  report?: SessionReporter,
): Promise<string> {
  if (typeof sessionId !== 'string' || sessionId === '') {
    throw new GitGraphError('bad-request', 'A Session identity is required.', 400)
  }
  const sessions = ctx.get('sessions')
  const session = sessions?.get?.(sessionId)
  if (session !== undefined) {
    const workingDirectory = ctx.get('workingDirectory')
    try {
      const directory = workingDirectory?.get?.(session)
      if (typeof directory === 'string' && directory !== '') return directory
    } catch (error) {
      // Fall through to the Session header.
      report?.(
        'working-directory-failed',
        error instanceof Error ? `${error.name}: ${error.message}` : String(error),
      )
    }
    const headerDirectory = session.header?.cwd
    if (typeof headerDirectory === 'string' && headerDirectory !== '') return headerDirectory
  }
  const persistence = ctx.get('sessionPersistence')
  if (persistence?.stat !== undefined) {
    const snapshot = await persistence.stat(sessionId)
    const directory = snapshot?.header?.cwd
    if (typeof directory === 'string' && directory !== '') return directory
  }
  throw new GitGraphError(
    'session-not-found',
    `Session "${sessionId}" has no working directory.`,
    404,
  )
}
