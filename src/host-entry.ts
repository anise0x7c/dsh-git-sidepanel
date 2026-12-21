/**
 * Host half of the Git graph bundle: entry and route assembly.
 *
 * The browser half is a pure renderer: it asks this half for structured
 * repository state and operations over one guarded `/api/dsh-git-sidepanel` route
 * family. Both routes declare `auth: 'required'`: a 0.2.3-or-newer Host turns
 * that into an owner-Peer admission step before the fence below runs, while a
 * 0.2.2 Host ignores the field and passes no Peer, so the handler applies the
 * Host Connection admission step itself after the fence. Every Git command
 * runs in the Session's working directory, with the workspace filesystem's
 * permissions, and never through a shell.
 *
 * This entry owns only the guard, the HTTP method checks, and the wire
 * envelope; the operations themselves live under `src/host/`.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { requestAdmissionRejection } from './host/admission.ts'
import type { PluginConfig } from './host/config.ts'
import type { HostContext } from './host/context.ts'
import { GitGraphError, normalizeFailure } from './host/errors.ts'
import { readJsonBody, sendJson } from './host/http/respond.ts'
import { isTrustedRequest } from './host/http/trust.ts'
import { logPluginError, logPluginWarning, reasonLine, resetOutput } from './host/output.ts'
import { createRepositoryDirectory } from './host/repository-directory.ts'
import { runWithRequestSignal } from './host/request-signal.ts'
import { dispatch, HEALTH_PATH, RPC_PATH } from './host/rpc.ts'
import { createRepositoryWatchRegistry } from './host/watch/registry.ts'

/**
 * Configuration schema of the loader row; the settings page edits its
 * `aiCommit` section live. Re-exported from the Host half only: a browser half
 * that exports its own schema cannot receive the synchronized values.
 */
export { Config } from './host/config.ts'

/**
 * Host services this bundle cannot run without. Connection is read through
 * `ctx.get` instead of injected because it is optional: a composition without
 * it keeps the local trust fence as the gate.
 */
export const inject = ['webServer'] as const

/**
 * Answer a request the trust fence or the Host admission step refused.
 * @param response - Node response.
 * @param status - HTTP status to answer with.
 */
function refuse(response: ServerResponse, status = 403): void {
  sendJson(response, status, {
    ok: false,
    error: { code: 'forbidden', message: 'Request refused.' },
  })
}

/**
 * Run the guard both routes share: the local trust fence first, then the Host
 * Connection admission a 0.2.2 WebServer leaves to the handler.
 *
 * Every refusal that is not a plain rejection is recorded in the plugin
 * channel. The raw Host and Origin values never are: they are attacker
 * controlled, and the reason code is enough to tell a malformed request from a
 * cross-origin one.
 * @param ctx - Host context.
 * @param request - Node request.
 * @param response - Node response, answered when the request is refused.
 * @param peer - Peer the WebServer admitted, when it did.
 * @returns true when the request was refused and the response is complete.
 */
function guardRequest(
  ctx: HostContext,
  request: IncomingMessage,
  response: ServerResponse,
  peer: unknown,
): boolean {
  if (!isTrustedRequest(request, (reason) => logPluginWarning('trust', reason))) {
    refuse(response)
    return true
  }
  const rejection = requestAdmissionRejection(
    ctx.get('connection'),
    request,
    peer,
    (reason, detail) => logPluginWarning('admission', reasonLine(reason, detail)),
  )
  if (rejection !== undefined) {
    refuse(response, rejection)
    return true
  }
  return false
}

/**
 * Register the guarded route family.
 * @param ctx - Host context.
 * @param config - resolved configuration of this plugin instance.
 * @returns disposer removing both routes.
 */
export function apply(ctx: HostContext, config?: PluginConfig): () => void {
  // Each loaded plugin instance starts a fresh output channel.
  resetOutput()
  // One registry per plugin instance: every panel of every Session shares the
  // watchers of a repository, and unloading the plugin closes all of them.
  const registry = createRepositoryWatchRegistry()
  // One repository identity key per plugin instance: identities stay stable
  // across requests for this instance and stop authenticating when it unloads.
  const directory = createRepositoryDirectory()
  const disposeWatch = ctx.effect(() => () => registry.dispose(), 'git-sidepanel: repository watch')

  const disposeHealth = ctx.effect(
    () =>
      ctx.webServer.register({
        kind: 'exact',
        path: HEALTH_PATH,
        auth: 'required',
        handler: (request, response, peer) => {
          if (guardRequest(ctx, request, response, peer)) return
          if (request.method !== 'GET' && request.method !== 'HEAD') {
            response.writeHead(405, { allow: 'GET, HEAD' })
            response.end()
            return
          }
          sendJson(response, 200, { ok: true, service: 'dsh-git-sidepanel' })
        },
      }),
    'git-sidepanel: health route',
  )

  const disposeRpc = ctx.effect(
    () =>
      ctx.webServer.register({
        kind: 'exact',
        path: RPC_PATH,
        auth: 'required',
        handler: async (request, response, peer) => {
          if (guardRequest(ctx, request, response, peer)) return
          if (request.method !== 'POST') {
            response.writeHead(405, { allow: 'POST' })
            response.end()
            return
          }
          const abort = new AbortController()
          const abortRequest = (): void => {
            if (!abort.signal.aborted) abort.abort()
          }
          const onRequestAborted = (): void => abortRequest()
          const onResponseClose = (): void => {
            if (!response.writableEnded && !response.writableFinished) abortRequest()
          }
          request.on('aborted', onRequestAborted)
          response.on('close', onResponseClose)
          if (request.aborted || request.destroyed || response.destroyed) abortRequest()
          try {
            const payload = await readJsonBody(request, (reason, detail) =>
              logPluginWarning('body', reasonLine(reason, detail)),
            )
            if (payload === null) {
              if (!response.destroyed && !response.writableEnded) {
                sendJson(response, 400, {
                  ok: false,
                  error: { code: 'bad-request', message: 'A JSON object body is required.' },
                })
              }
              return
            }
            try {
              const value = await runWithRequestSignal(abort.signal, () =>
                dispatch(ctx, payload, registry, directory, config),
              )
              if (!response.destroyed && !response.writableEnded) {
                sendJson(response, 200, { ok: true, value })
              }
            } catch (error) {
              // Normalizing an unexpected exception bounds and redacts its
              // message, so neither the response nor the plugin log carries a
              // raw stack, filesystem path or oversized error text.
              const failure = normalizeFailure(error)
              // A failure the plugin named was answered from a known cause: the
              // browser shows its message and, for Git work, the Git channel
              // already recorded the command. Only an unexpected exception would
              // otherwise leave no Host-side trace — and logging the named ones
              // would let a broken workspace fill the channel with one repeated
              // poll failure.
              if (!(error instanceof GitGraphError)) {
                // This catch runs outside `runWithOutputSession`, so the entry
                // carries the Session id itself.
                logPluginError(
                  'dispatch',
                  reasonLine(failure.code, failure.message),
                  typeof payload.sessionId === 'string' ? payload.sessionId : undefined,
                )
              }
              if (!response.destroyed && !response.writableEnded) {
                sendJson(response, failure.status, {
                  ok: false,
                  error: { code: failure.code, message: failure.message },
                })
              }
            }
          } finally {
            request.off('aborted', onRequestAborted)
            response.off('close', onResponseClose)
          }
        },
      }),
    'git-sidepanel: rpc route',
  )

  return () => {
    disposeRpc()
    disposeHealth()
    disposeWatch()
  }
}
