/**
 * Minimal structural view of the Host context this bundle uses.
 *
 * The Host half is loaded by DSH's Cordis loader, but it needs only three
 * capabilities: `ctx.effect` for scoped cleanup, `ctx.webServer.register` for
 * the guarded route family, and `ctx.get` for the Host services it reads.
 * Declaring just those keeps the source independent of the runtime's full
 * Context and service class generics, while still matching the live services
 * structurally.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'

/** One route handler as the web server invokes it. */
export type RequestHandler = (
  request: IncomingMessage,
  response: ServerResponse,
  /** Admitted Peer the Host passes after enforcing the route's auth policy. */
  peer?: unknown,
) => void | Promise<void>

/** Access policy the Host applies before a route handler runs. */
export type WebAuthPolicy = 'anonymous' | 'required' | 'deny'

/** One route registration accepted by the Host web server. */
export interface WebServerRoute {
  /** Match the path exactly or as a path prefix. */
  kind: 'exact' | 'prefix'
  /** Absolute route path. */
  path: string
  /** Admitted-Peer policy; the Host defaults an omitted policy to `required`. */
  auth?: WebAuthPolicy
  /** Handler owned by the registering plugin. */
  handler: RequestHandler
}

/** The subset of the Host web server service the bundle registers with. */
export interface WebServerService {
  /** Register one route; returns the disposer that removes it. */
  register(route: WebServerRoute): () => void
}

/** The Session header fields used for working-directory fallback. */
export interface SessionHeader {
  /** Absolute Session working directory, when the header records one. */
  cwd?: string
}

/** One live Session object as `sessions.get` returns it. */
export interface SessionLike {
  /** Session header. */
  header?: SessionHeader
}

/** The subset of the Session registry the bundle reads. */
export interface SessionsService {
  /** Look up one live Session by id. */
  get?: (sessionId: string) => SessionLike | undefined
}

/** The subset of the working-directory service the bundle reads. */
export interface WorkingDirectoryService {
  /** Resolve one Session's working directory. */
  get?: (session: SessionLike) => string | undefined
}

/** One persisted Session snapshot header. */
export interface SessionSnapshot {
  /** Persisted header. */
  header?: SessionHeader
}

/** The subset of the Session persistence service the bundle reads. */
export interface SessionPersistenceService {
  /** Read one persisted Session snapshot. */
  stat?: (sessionId: string) => Promise<SessionSnapshot | undefined>
}

/** One model route: the provider, model and optional reasoning effort. */
export interface ModelRoute {
  /** Provider id the Host routes the model call through. */
  readonly provider: string
  /** Model id within that provider. */
  readonly model: string
  /** Catalog reasoning effort, when the route has one. */
  readonly reasoningEffort?: string
}

/** Current default route for one-shot model operations. */
export interface AgentDefaultModelService {
  /** Read the configured default route, or undefined when none is set. */
  currentSelection(): ModelRoute | undefined
}

/** The pending or last used model selection one Session projects. */
export interface SessionModelSelection {
  readonly provider?: unknown
  readonly model?: unknown
  readonly reasoningEffort?: unknown
}

/** One projection snapshot: only the model selection key is read. */
export interface SessionProjectionSnapshot {
  readonly values?: {
    readonly modelSelection?: {
      /** Pending selection, which wins over the last used one. */
      readonly next?: SessionModelSelection
    }
  }
}

/**
 * The subset of the Session projection service the bundle reads. DSH 0.3
 * exposes the read face as `getProjections`; its deprecated `snapshot` forwarder
 * is not used.
 */
export interface SessionProjectionsService {
  /** Read one projection snapshot for a Session the registry returned. */
  getProjections: (
    subject: SessionLike,
    keys?: readonly string[],
  ) => SessionProjectionSnapshot | undefined
}

/** One Model Call message: a user turn carrying text parts. */
export interface LlmMessage {
  /** Stable id the Host records for the turn. */
  readonly id?: string
  /** Only a user turn is sent. */
  readonly role: 'user'
  /** Text parts of the turn. */
  readonly content: readonly { readonly type: 'text'; readonly text: string }[]
  /** Provenance the Host attributes the turn to. */
  readonly source?: { readonly kind: 'user' }
}

/** Minimal request accepted by the DSH language-model service. */
export interface LlmGenerateOptions {
  /** Route the Host calls. */
  readonly provider: string
  /** Model id within that provider. */
  readonly model: string
  /** Catalog reasoning effort, when the route has one. */
  readonly reasoningEffort?: string
  /** System instructions. */
  readonly system?: string
  /** One user turn with the change excerpt. */
  readonly messages: readonly LlmMessage[]
  /** Sampling temperature. */
  readonly temperature?: number
  /** Output token cap. */
  readonly maxTokens?: number
  /** Abort signal owned by the caller's deadline. */
  readonly signal?: AbortSignal
  /** Session the call is attributed to. */
  readonly sessionId?: string
}

/** Stream fragments returned by the Host's language-model service. */
export type LlmStreamChunk =
  | { readonly type: 'text-delta'; readonly text: string }
  | {
      readonly type: 'finish'
      readonly reason: {
        readonly kind: string
        readonly failure?: { readonly message?: unknown }
      }
    }

/** One provider route the model service advertises. */
export interface LlmProviderInfo {
  /** Provider route id. */
  readonly id: string
  /** Display name. */
  readonly name: string
}

/** One model a provider advertises. */
export interface LlmModelInfo {
  /** Model id passed to the route. */
  readonly id: string
  /** Display name. */
  readonly name: string
}

/** Only the APIs required to generate a commit message. */
export interface LlmService {
  /** Stream one completion. */
  stream(options: LlmGenerateOptions): AsyncIterable<LlmStreamChunk>
  /** Registered provider routes; absent on a service that cannot list them. */
  listProviders?(): readonly LlmProviderInfo[]
  /** Models one provider advertises; absent on a service that cannot list them. */
  listModels?(provider: string): Promise<readonly LlmModelInfo[]>
}

/** Cordis effect setup may return nothing or a lifetime-owned disposer. */
// biome-ignore lint/suspicious/noConfusingVoidType: void models setup callbacks with no return value.
export type EffectCleanup = void | (() => void)

/** The Host context methods the bundle depends on. */
export interface HostContext {
  /** Run one scoped registration and return its disposer. */
  effect(setup: () => EffectCleanup, label?: string): () => void
  /** Host web server service. */
  readonly webServer: WebServerService
  /** Live Session registry. */
  get(name: 'sessions'): SessionsService | undefined
  /** Session working-directory service. */
  get(name: 'workingDirectory'): WorkingDirectoryService | undefined
  /** Session persistence service. */
  get(name: 'sessionPersistence'): SessionPersistenceService | undefined
  /** Session projections, read for the model selection one Session uses. */
  get(name: 'sessionProjections'): SessionProjectionsService | undefined
  /** Configured default model selection; optional for installations without one. */
  get(name: 'agentDefaultModel'): AgentDefaultModelService | undefined
  /** DSH model router; optional for installations without an available model. */
  get(name: 'llm'): LlmService | undefined
  /** Any other service; the bundle does not use one. */
  get(name: string): unknown
}
