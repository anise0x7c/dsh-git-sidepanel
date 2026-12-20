/**
 * A real loopback Host server over a fake context for Host-half tests.
 *
 * The bundle's routes are registered exactly as the runtime would register
 * them, and the server is a real HTTP listener, so requests exercise the trust
 * fence, body reader and JSON envelope. `withSessionServer` also disposes the
 * plugin registrations, including the repository watch registry.
 */

import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import type { PluginConfig } from '../../src/host/config.ts'
import type {
  AgentDefaultModelService,
  ConnectionService,
  HostContext,
  LlmService,
  ModelRoute,
  SessionPersistenceService,
  SessionProjectionSnapshot,
  SessionProjectionsService,
  SessionsService,
  WebServerRoute,
  WorkingDirectoryService,
} from '../../src/host/context.ts'
import { apply } from '../../src/host-entry.ts'

/** Registered routes plus the plugin registration disposer. */
export interface TestHostServer {
  /** Routes by exact path. */
  routes: Map<string, WebServerRoute>
  /** The fake Host context the routes were registered against. */
  context: HostContext
  /** Remove the registered routes and dispose the watch registry. */
  dispose: () => void
}

/** Model services a Host test can provide to the fake context. */
export interface FakeModelServices {
  /** Model service a suggestion streams through; missing means unavailable. */
  readonly llm?: LlmService
  /** Profile default route; missing means the profile configures none. */
  readonly defaultSelection?: ModelRoute
  /** Route the live Session projects; missing means the Session projects none. */
  readonly sessionSelection?: ModelRoute
  /** Failure a broken Session projection service throws instead of answering. */
  readonly sessionSelectionError?: Error
  /**
   * Projection face the fake service exposes: 0.3.0's `getProjections` (the
   * default) or the 0.2.2 line's deprecated `snapshot`. The fake exposes one
   * face only, so a route read that names the other one fails the test.
   */
  readonly sessionSelectionFace?: 'getProjections' | 'snapshot'
  /** Failure a broken default-model service throws instead of answering. */
  readonly defaultSelectionError?: Error
}

/** Optional Host services beyond the Session and model ones. */
export interface FakeHostServices {
  /** Connection service the 0.2.2 admission fallback reads. */
  readonly connection?: ConnectionService | undefined
  /**
   * Failure the Session registry throws instead of answering, once. The next
   * lookup succeeds, so a test can record an unexpected dispatch failure and
   * then read the channel with the same Session.
   */
  readonly sessionsError?: Error
  /** Additional live Sessions and their working directories. */
  readonly sessionDirectories?: Readonly<Record<string, string>>
}

/** Every service the fake context's `get` may return. */
type FakeService =
  | ConnectionService
  | SessionsService
  | WorkingDirectoryService
  | SessionPersistenceService
  | SessionProjectionsService
  | AgentDefaultModelService
  | LlmService

/**
 * The projection service as the Host exposes it: methods on a service
 * instance, not standalone closures. Cordis hands out a traceable proxy whose
 * methods use `this`, so a detached method call throws on a live Host; a
 * closure here would hide that and let the read pass only in tests. The base
 * class carries the read; each face below exposes one method.
 */
class FakeProjectionService implements SessionProjectionsService {
  readonly #read: () => SessionProjectionSnapshot | undefined
  constructor(read: () => SessionProjectionSnapshot | undefined) {
    this.#read = read
  }
  getProjections(): SessionProjectionSnapshot | undefined {
    return this.#read()
  }
}

/** A 0.2.2 projection service: only the deprecated `snapshot` face exists. */
class FakeLegacyProjectionService implements SessionProjectionsService {
  readonly #read: () => SessionProjectionSnapshot | undefined
  constructor(read: () => SessionProjectionSnapshot | undefined) {
    this.#read = read
  }
  snapshot(): SessionProjectionSnapshot | undefined {
    return this.#read()
  }
}

/**
 * Build a fake Host context and register the bundle's routes with it.
 * @param cwd - Session working directory the fake services report.
 * @param models - optional model services, so suggestion tests can stream a
 * deterministic completion instead of calling a provider.
 * @param services - optional Connection service the admission fallback reads.
 * @param config - resolved configuration the plugin instance is applied with.
 * @returns the registered routes and their disposer.
 */
export function createFakeContext(
  cwd: string,
  models: FakeModelServices = {},
  services: FakeHostServices = {},
  config?: PluginConfig,
): TestHostServer {
  const routes = new Map<string, WebServerRoute>()
  const directories = new Map<string, string>([
    ['session-1', cwd],
    ...Object.entries(services.sessionDirectories ?? {}),
  ])
  let sessionsFailure = services.sessionsError
  function get(name: 'connection'): ConnectionService | undefined
  function get(name: 'sessions'): SessionsService | undefined
  function get(name: 'workingDirectory'): WorkingDirectoryService | undefined
  function get(name: 'sessionPersistence'): SessionPersistenceService | undefined
  function get(name: 'sessionProjections'): SessionProjectionsService | undefined
  function get(name: 'agentDefaultModel'): AgentDefaultModelService | undefined
  function get(name: 'llm'): LlmService | undefined
  function get(name: string): unknown
  function get(name: string): FakeService | undefined {
    if (name === 'connection') return services.connection
    if (name === 'sessions')
      return {
        get: (id: string) => {
          if (sessionsFailure !== undefined) {
            const failure = sessionsFailure
            sessionsFailure = undefined
            throw failure
          }
          const directory = directories.get(id)
          return directory === undefined ? undefined : { header: { cwd: directory } }
        },
      }
    if (name === 'workingDirectory')
      return {
        get: (session: { header?: { cwd?: string } }) => session.header?.cwd,
      }
    if (name === 'sessionPersistence')
      return {
        stat: async (id: string) => {
          const directory = directories.get(id)
          return directory === undefined ? undefined : { header: { cwd: directory } }
        },
      }
    if (name === 'sessionProjections') {
      const read = () => {
        const failure = models.sessionSelectionError
        if (failure !== undefined) throw failure
        const selection = models.sessionSelection
        return selection === undefined
          ? undefined
          : { values: { modelSelection: { next: selection } } }
      }
      return models.sessionSelectionFace === 'snapshot'
        ? new FakeLegacyProjectionService(read)
        : new FakeProjectionService(read)
    }
    if (name === 'agentDefaultModel')
      if (models.defaultSelectionError !== undefined) {
        const failure = models.defaultSelectionError
        return {
          currentSelection: () => {
            throw failure
          },
        }
      } else {
        return models.defaultSelection === undefined
          ? undefined
          : { currentSelection: () => models.defaultSelection }
      }
    if (name === 'llm') return models.llm
    return undefined
  }
  const ctx: HostContext = {
    effect(setup) {
      const disposer = setup()
      return () => {
        if (typeof disposer === 'function') disposer()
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
    get,
  }
  const dispose = apply(ctx, config)
  return { routes, context: ctx, dispose }
}

/**
 * Serve the registered routes through a real loopback server.
 * @param routes - routes returned by `createFakeContext`.
 * @param peer - Peer a 0.2.3-style Host passes to the handler; omit for 0.2.2.
 * @returns the unstarted server.
 */
export function routeServer(routes: Map<string, WebServerRoute>, peer?: unknown): Server {
  return createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname
    const route = routes.get(path)
    if (route === undefined) {
      response.writeHead(404)
      response.end()
      return
    }
    void route.handler(request, response, peer)
  })
}

/**
 * Read the bound port of a listening test server.
 * @param target - listening server.
 * @returns its TCP port.
 */
export function serverPort(target: Server): number {
  const address = target.address()
  assert.ok(address !== null && typeof address === 'object', 'the test server has no TCP address')
  return address.port
}

/**
 * Run an operation against one Session's real loopback server.
 * @param cwd - Session working directory.
 * @param operation - receives the server URL.
 * @returns the operation result.
 */
export async function withSessionServer<T>(
  cwd: string,
  operation: (baseUrl: string) => Promise<T>,
  models?: FakeModelServices,
  config?: PluginConfig,
): Promise<T> {
  const host = createFakeContext(cwd, models ?? {}, {}, config)
  const other = routeServer(host.routes)
  await new Promise<void>((resolve) => {
    other.listen(0, '127.0.0.1', resolve)
  })
  try {
    return await operation(`http://127.0.0.1:${serverPort(other)}`)
  } finally {
    await new Promise<void>((resolve) => {
      other.close(() => resolve())
    })
    host.dispose()
  }
}
