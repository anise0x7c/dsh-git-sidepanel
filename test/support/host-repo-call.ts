/**
 * Test helper that fills in the Host-assigned repository identity the way the
 * browser's discovery step does, so Host tests written against the repository
 * operations can omit it unless they are testing identity behavior.
 */

/** Operations that address a Session rather than one repository. */
const SESSION_OPERATIONS = new Set([
  'repositories',
  'repository-sync-states',
  'ai-commit-prompt',
  'ai-commit-models',
  'clone',
  'init',
  'unwatch',
  'output',
  'clear-output',
])

/**
 * Resolve the current repository identity for one Session on a test server.
 * @param baseUrl - test server URL.
 * @param sessionId - Session identity.
 * @returns the containing repository identity, or null outside a repository.
 */
export async function discoverRepositoryId(
  baseUrl: string,
  sessionId = 'session-1',
): Promise<string | null> {
  const response = await fetch(`${baseUrl}/api/dsh-git-sidepanel/rpc`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-dsh-git-sidepanel': '1' },
    body: JSON.stringify({ sessionId, op: 'repositories', scope: 'current' }),
  })
  const body = (await response.json()) as {
    ok?: boolean
    value?: {
      repositories?: Array<{ repoId: string; containsSession: boolean }>
    }
  }
  if (body.ok !== true) return null
  const list = body.value?.repositories ?? []
  return (list.find((entry) => entry.containsSession) ?? list[0])?.repoId ?? null
}

/**
 * Add `repoId` to one repository-scoped request payload when it is absent.
 * @param baseUrl - test server URL.
 * @param sessionId - Session identity.
 * @param op - operation name.
 * @param payload - operation payload.
 * @returns the payload with the identity filled in when one resolves.
 */
export async function withRepositoryId(
  baseUrl: string,
  sessionId: string,
  op: string,
  payload: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if (SESSION_OPERATIONS.has(op) || payload.repoId !== undefined) return payload
  const repoId = await discoverRepositoryId(baseUrl, sessionId)
  return repoId === null ? payload : { ...payload, repoId }
}
