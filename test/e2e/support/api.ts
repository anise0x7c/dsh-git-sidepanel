/**
 * Contract between the browser harness and the Playwright specs.
 *
 * The harness runs the built `client.js` inside a real Chromium page with real
 * React and a minimal DSH-shaped host. This module is type-only from the
 * harness's point of view: no runtime values cross the browser boundary.
 */

/** One RPC request recorded by the harness fetch wrapper. */
export interface E2eRpcCall {
  /** Operation named by the request body. */
  readonly op: string
  /** Full parsed request body; includes Session, repository and panel ids. */
  readonly body: Readonly<Record<string, unknown>>
  /** Answer of a `watch` request, when one arrived. */
  watch?: {
    readonly watching?: boolean
    readonly worktree?: number
    readonly references?: number
    readonly error?: { readonly code?: string; readonly message?: string }
  }
}

/** One host notification delivered through the shared service fallback. */
export interface E2eNotice {
  /** Monotonic notice sequence. */
  readonly id: number
  /** Notice text. */
  readonly text: string
  /** Whether the host presents it as a success. */
  readonly success: boolean
}

/** One page opened by the panel's tab actions. */
export interface E2eOpenedTab {
  /** Tab kind the panel asked to open. */
  readonly kind: string
  /** Navigation options passed with the tab. */
  readonly options?: Readonly<Record<string, unknown>>
}

/** Global control surface exposed by the harness page. */
export interface E2eApi {
  /** Boot status: the specs wait for `ready` and fail loudly on `error`. */
  status: 'loading' | 'ready' | 'error'
  /** Human-readable boot or render failure. */
  error: string | null
  /** Session id the harness renders. */
  readonly sessionId: string
  /** Loader registration id the built client bundle declared. */
  moduleId: string | null
  /** RPC requests the panel made, in call order. */
  readonly calls: readonly E2eRpcCall[]
  /** Notices the host-backed notification fallback displayed. */
  readonly notices: readonly E2eNotice[]
  /** Tabs the diff action asked the right Sidebar to open. */
  readonly openedTabs: readonly E2eOpenedTab[]
  /** Whether the plugin and React root are mounted. */
  mounted: boolean
  /** Unmount React and dispose every plugin registration, releasing watches. */
  unmount(): void
}

/** Loader registration `client.js` hands to `window.__ModuleLoader__.load`. */
export interface E2eLoaderRegistration {
  /** Package id declared by the build wrapper. */
  readonly id: string
  /** Factory receiving the browser module table's `require`. */
  readonly factory: (require: (specifier: string) => unknown) => unknown
}

declare global {
  interface Window {
    __E2E__: E2eApi
    __ModuleLoader__?: {
      load(registration: E2eLoaderRegistration): void
    }
  }
}
