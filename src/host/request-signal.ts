/**
 * Per-request cancellation signal propagated through asynchronous Host work.
 *
 * The route handler creates one controller per RPC request and runs dispatch
 * inside this scope. Git invocations read the active signal, so aborting the
 * request terminates any process group it started; responses that finish
 * normally never trigger it.
 */
import { AsyncLocalStorage } from 'node:async_hooks'

const requestScope = new AsyncLocalStorage<AbortSignal>()

/**
 * Run one asynchronous operation with a request cancellation signal.
 * @param signal - request signal, or undefined for a bare operation.
 * @param run - operation to run.
 * @returns the operation's result.
 */
export function runWithRequestSignal<T>(signal: AbortSignal | undefined, run: () => T): T {
  return signal === undefined ? run() : requestScope.run(signal, run)
}

/**
 * Read the cancellation signal of the current request, when there is one.
 * @returns active request signal, or undefined outside a request scope.
 */
export function currentRequestSignal(): AbortSignal | undefined {
  return requestScope.getStore()
}
