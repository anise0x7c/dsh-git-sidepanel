/**
 * Minimal loopback Host server and HTTP call helpers for route tests.
 */
import { createServer } from 'node:http'
import type { HostContext, WebServerRoute } from '../../src/host/context.ts'
import { apply } from '../../src/host-entry.ts'
import type {
  GitGraphOperation,
  GitGraphRpcValues,
  RepositoriesResult,
} from '../../src/shared/git.ts'

export const RPC_PATH = '/api/dsh-git-sidepanel/rpc'
export const HEALTH_PATH = '/api/dsh-git-sidepanel/health'

/** One RPC response envelope plus the HTTP status. */
export type RpcReply<T> =
  | { ok: true; value: T }
  | { ok: false; error: { code: string; message: string } }

export interface RpcResult<T> {
  status: number
  body: RpcReply<T>
}

export interface HostServer {
  baseUrl: string
  close(): Promise<void>
}

const TRUSTED_HEADERS = { 'x-dsh-git-sidepanel': '1' }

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

function createContext(
  sessions: Record<string, string>,
  routes: Map<string, WebServerRoute>,
): HostContext {
  const lookup = (id: string): { header: { cwd: string } } | undefined => {
    const cwd = sessions[id]
    return cwd === undefined ? undefined : { header: { cwd } }
  }
  const getService = (name: string): unknown => {
    if (name === 'sessions') return { get: lookup }
    if (name === 'workingDirectory') {
      return {
        get: (session: { header?: { cwd?: string } }) => session.header?.cwd,
      }
    }
    if (name === 'sessionPersistence') return { stat: async (id: string) => lookup(id) }
    return undefined
  }
  return {
    effect(setup) {
      const cleanup = setup()
      return () => {
        if (typeof cleanup === 'function') cleanup()
      }
    },
    webServer: {
      register(route) {
        if (routes.has(route.path)) throw new Error(`duplicate route ${route.path}`)
        routes.set(route.path, route)
        return () => {
          routes.delete(route.path)
        }
      },
    },
    get: getService as HostContext['get'],
  }
}

/** Start the plugin's real routes on one loopback HTTP server. */
export async function startHost(sessions: Record<string, string>): Promise<HostServer> {
  const routes = new Map<string, WebServerRoute>()
  const dispose = apply(createContext(sessions, routes))
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname
    const route = routes.get(path)
    if (route === undefined) {
      response.writeHead(404)
      response.end()
      return
    }
    void route.handler(request, response)
  })
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => {
        server.off('error', reject)
        resolve()
      })
    })
  } catch (error) {
    dispose()
    throw error
  }
  const address = server.address()
  if (address === null || typeof address !== 'object') {
    server.close()
    dispose()
    throw new Error('the Host test server has no TCP address')
  }
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    async close() {
      await new Promise<void>((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      })
      dispose()
    },
  }
}

/** Run one test against a single Session whose directory is `cwd`. */
export async function withHost(
  cwd: string,
  run: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const host = await startHost({ 'session-1': cwd })
  try {
    await run(host.baseUrl)
  } finally {
    await host.close()
  }
}

/** Send one raw RPC request; only the headers passed here (plus JSON) are sent. */
export async function sendRpc<T = unknown>(
  baseUrl: string,
  payload: unknown,
  headers: Record<string, string> = {},
): Promise<RpcResult<T>> {
  const response = await fetch(`${baseUrl}${RPC_PATH}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(payload),
  })
  return { status: response.status, body: (await response.json()) as RpcReply<T> }
}

async function repositoryIdFor(baseUrl: string, sessionId: string): Promise<string | null> {
  const reply = await sendRpc<RepositoriesResult>(
    baseUrl,
    { sessionId, op: 'repositories' },
    TRUSTED_HEADERS,
  )
  if (!reply.body.ok) return null
  const entry =
    reply.body.value.repositories.find((candidate) => candidate.containsSession) ??
    reply.body.value.repositories[0]
  if (entry === undefined) return null
  return entry.repoId
}

/**
 * Call one operation through the trusted route, filling in the repository
 * identity discovery assigned for the Session when the payload omits it.
 */
export async function call<Operation extends GitGraphOperation>(
  baseUrl: string,
  op: Operation,
  payload: Record<string, unknown> = {},
  sessionId = 'session-1',
): Promise<RpcResult<GitGraphRpcValues[Operation]>> {
  let next = payload
  if (!SESSION_OPERATIONS.has(op) && payload.repoId === undefined) {
    const repoId = await repositoryIdFor(baseUrl, sessionId)
    if (repoId !== null) next = { ...payload, repoId }
  }
  return sendRpc<GitGraphRpcValues[Operation]>(baseUrl, { ...next, sessionId, op }, TRUSTED_HEADERS)
}
