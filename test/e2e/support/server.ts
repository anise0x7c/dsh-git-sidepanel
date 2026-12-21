/**
 * Loopback test server for the real-browser E2E harness.
 *
 * It loads the built Host entry, registers its real guarded RPC routes against
 * a minimal Host context whose Session map is supplied by the test, and serves
 * the built `client.js`, the bundled harness script and a Harness page with
 * DSH-like light and dark theme tokens. The server never runs a shell; Git work
 * happens through the real Host dispatch against temporary repositories.
 */

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = path.resolve(fileURLToPath(new URL('../../../', import.meta.url)))

/** One route registered by the built Host entry. */
interface RegisteredRoute {
  readonly kind: 'exact' | 'prefix'
  readonly path: string
  readonly handler: (
    request: import('node:http').IncomingMessage,
    response: import('node:http').ServerResponse,
    peer?: unknown,
  ) => void | Promise<void>
}

/** Shape of the built Host entry. */
interface HostEntryModule {
  apply(context: unknown, config?: unknown): () => void
}

/** Running E2E host server plus its Session registration helpers. */
export interface E2eHostServer {
  /** Loopback origin the harness pages navigate to. */
  readonly baseUrl: string
  /** Map one Session id to a temp workspace directory for this server. */
  addSession(sessionId: string, directory: string): void
  /** Drop one Session id after a test finishes. */
  removeSession(sessionId: string): void
  /** Close the listener and dispose the plugin's routes and watchers. */
  close(): Promise<void>
}

const PAGE_CSS = `
:root, body {
  --dsw-alias-label-primary: #1f2328;
  --dsw-alias-label-primary-foreground: #ffffff;
  --dsw-alias-label-secondary: #57606a;
  --dsw-alias-label-tertiary: #6e7781;
  --dsw-alias-label-caption: #6e7781;
  --dsw-alias-label-dimmed: #8c959f;
  --dsw-alias-bg-base: #ffffff;
  --dsw-alias-bg-layer-1: #ffffff;
  --dsw-alias-bg-layer-2: #f6f8fa;
  --dsw-alias-bg-layer-3: #eaeef2;
  --dsw-alias-bg-module-platform: #f6f8fa;
  --dsw-alias-border-l1: #d0d7de;
  --dsw-alias-border-l2: #d8dee4;
  --dsw-alias-border-l3: #d0d7de;
  --dsw-alias-border-l4: #afb8c1;
  --dsw-alias-interactive-bg-hover: rgba(208, 215, 222, 0.32);
  --dsw-alias-interactive-bg-hover-solid: #eaeef2;
  --dsw-alias-button-primary-fill: #0969da;
  --dsw-alias-button-primary-hover: #0860ca;
  --dsw-alias-state-business-primary: #0969da;
  --dsw-alias-state-error-primary: #cf222e;
  --dsw-alias-state-error-secondary: #a40e26;
  --dsw-alias-state-success-primary: #1a7f37;
  --dsw-alias-state-warn-primary: #9a6700;
  --dsw-alias-state-warn-label: #9a6700;
  --dsw-alias-settings-card-fill: #f6f8fa;
  --dsw-alias-settings-card-stroke: #d0d7de;
  --dsw-alias-markdown-code-block: #f6f8fa;
  --dsw-alias-file-diff-added-bg: #e6ffec;
  --dsw-alias-file-diff-added-gutter: #ccffd8;
  --dsw-alias-file-diff-added-marker: #1a7f37;
  --dsw-alias-file-diff-deleted-bg: #ffebe9;
  --dsw-alias-file-diff-deleted-gutter: #ffd7d5;
  --dsw-alias-file-diff-deleted-marker: #cf222e;
  --dsw-alias-scrollbar-bg-l2: rgba(31, 35, 40, 0.2);
  --dsw-alias-scrollbar-hover-l2: rgba(31, 35, 40, 0.35);
  --dsw-focus-ring-width: 2px;
  --dsw-focus-ring-color: #0969da;
  --dsw-radius-sm: 4px;
  --dsw-radius-md: 6px;
  --dsw-radius-lg: 8px;
  --dsw-radius-xl: 12px;
  --dsw-font-xs-13: 400 13px/20px system-ui, sans-serif;
  --dsw-font-xs-13-line-height: 20px;
  --dsw-font-xs-strong-13: 600 13px/20px system-ui, sans-serif;
  --dsw-font-xxs-12: 400 12px/18px system-ui, sans-serif;
  --dsw-font-xxs-strong-12: 600 12px/18px system-ui, sans-serif;
  --dsw-font-xxxs-11: 400 11px/16px system-ui, sans-serif;
  --dsw-font-xxxs-strong-11: 600 11px/16px system-ui, sans-serif;
  --dsw-font-s-strong-14: 600 14px/20px system-ui, sans-serif;
  --dsw-elevation-soft: 0 1px 2px rgba(0, 0, 0, 0.08);
  --dsw-elevation-prominent: 0 8px 24px rgba(0, 0, 0, 0.16);
  --dsw-specific-menu: rgba(255, 255, 255, 0.94);
  --dsw-specific-input-major: #ffffff;
  --dsw-menu-backdrop-filter: blur(12px);
  --ds-ease-in-out: cubic-bezier(0.2, 0, 0, 1);
}
body[data-ds-dark-theme] {
  --dsw-alias-label-primary: #e6edf3;
  --dsw-alias-label-primary-foreground: #0d1117;
  --dsw-alias-label-secondary: #b1bac4;
  --dsw-alias-label-tertiary: #8b949e;
  --dsw-alias-label-caption: #8b949e;
  --dsw-alias-label-dimmed: #6e7681;
  --dsw-alias-bg-base: #0d1117;
  --dsw-alias-bg-layer-1: #161b22;
  --dsw-alias-bg-layer-2: #21262d;
  --dsw-alias-bg-layer-3: #30363d;
  --dsw-alias-bg-module-platform: #161b22;
  --dsw-alias-border-l1: #30363d;
  --dsw-alias-border-l2: #21262d;
  --dsw-alias-border-l3: #30363d;
  --dsw-alias-border-l4: #484f58;
  --dsw-alias-interactive-bg-hover: rgba(177, 186, 196, 0.12);
  --dsw-alias-interactive-bg-hover-solid: #30363d;
  --dsw-alias-button-primary-fill: #2f81f7;
  --dsw-alias-button-primary-hover: #388bfd;
  --dsw-alias-state-business-primary: #2f81f7;
  --dsw-alias-state-error-primary: #f85149;
  --dsw-alias-state-error-secondary: #ff7b72;
  --dsw-alias-state-success-primary: #3fb950;
  --dsw-alias-state-warn-primary: #d29922;
  --dsw-alias-state-warn-label: #e3b341;
  --dsw-alias-settings-card-fill: #161b22;
  --dsw-alias-settings-card-stroke: #30363d;
  --dsw-alias-markdown-code-block: #161b22;
  --dsw-alias-file-diff-added-bg: #12261e;
  --dsw-alias-file-diff-added-gutter: #1b472a;
  --dsw-alias-file-diff-added-marker: #3fb950;
  --dsw-alias-file-diff-deleted-bg: #25171c;
  --dsw-alias-file-diff-deleted-gutter: #4c1d22;
  --dsw-alias-file-diff-deleted-marker: #f85149;
  --dsw-alias-scrollbar-bg-l2: rgba(230, 237, 243, 0.2);
  --dsw-alias-scrollbar-hover-l2: rgba(230, 237, 243, 0.35);
  --dsw-focus-ring-color: #2f81f7;
  --dsw-specific-menu: rgba(22, 27, 34, 0.94);
  --dsw-specific-input-major: #0d1117;
}
* { box-sizing: border-box; }
html, body { margin: 0; width: 100%; height: 100%; }
body {
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font: var(--dsw-font-xs-13);
}
#root { width: 420px; height: 100%; display: flex; flex-direction: column; }
`

const PAGE_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>dsh-git-sidepanel E2E harness</title>
<style>${PAGE_CSS}</style>
</head>
<body>
<div id="root"></div>
<script src="/harness.js"></script>
</body>
</html>
`

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
}

/** Build one loopback server with the real built Host routes registered. */
export async function startE2eHost(): Promise<E2eHostServer> {
  const hostEntry = (await import(
    pathToFileURL(path.join(repoRoot, 'index.js')).href
  )) as HostEntryModule
  const sessions = new Map<string, string>()
  const routes = new Map<string, RegisteredRoute>()

  const context = {
    effect(setup: () => unknown): () => void {
      const cleanup = setup()
      return () => {
        if (typeof cleanup === 'function') cleanup()
      }
    },
    webServer: {
      register(route: RegisteredRoute): () => void {
        if (routes.has(route.path)) throw new Error(`duplicate route ${route.path}`)
        routes.set(route.path, route)
        return () => {
          routes.delete(route.path)
        }
      },
    },
    get(name: string): unknown {
      if (name === 'sessions') {
        return {
          get(id: string) {
            const directory = sessions.get(id)
            return directory === undefined ? undefined : { header: { cwd: directory } }
          },
        }
      }
      if (name === 'workingDirectory') {
        return {
          get(session: { readonly header?: { readonly cwd?: string } }) {
            return session.header?.cwd
          },
        }
      }
      if (name === 'sessionPersistence') {
        return {
          async stat(id: string) {
            const directory = sessions.get(id)
            return directory === undefined ? undefined : { header: { cwd: directory } }
          },
        }
      }
      return undefined
    },
  }

  const dispose = hostEntry.apply(context)

  const server: Server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1')
    const pathname = url.pathname
    if (pathname === '/') {
      response.writeHead(200, {
        'content-type': CONTENT_TYPES['.html'] ?? 'text/html',
        'cache-control': 'no-store',
      })
      response.end(PAGE_HTML)
      return
    }
    if (pathname === '/harness.js' || pathname === '/client.js') {
      const file =
        pathname === '/harness.js'
          ? path.join(repoRoot, '.temp', 'e2e', 'harness.js')
          : path.join(repoRoot, 'client.js')
      void readFile(file)
        .then((content) => {
          response.writeHead(200, {
            'content-type': CONTENT_TYPES['.js'] ?? 'text/javascript',
            'cache-control': 'no-store',
          })
          response.end(content)
        })
        .catch((error: unknown) => {
          response.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
          response.end(
            `cannot read ${file}: ${error instanceof Error ? error.message : String(error)}`,
          )
        })
      return
    }
    if (pathname === '/favicon.ico') {
      response.writeHead(204)
      response.end()
      return
    }
    const route = routes.get(pathname)
    if (route !== undefined) {
      void Promise.resolve(route.handler(request, response)).catch((error: unknown) => {
        if (!response.headersSent) response.writeHead(500)
        if (!response.writableEnded) {
          response.end(error instanceof Error ? error.message : String(error))
        }
      })
      return
    }
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
    response.end('not found')
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  assert.ok(address !== null && typeof address === 'object', 'E2E server has no TCP address')
  const baseUrl = `http://127.0.0.1:${address.port}`

  return {
    baseUrl,
    addSession(sessionId, directory) {
      sessions.set(sessionId, directory)
    },
    removeSession(sessionId) {
      sessions.delete(sessionId)
    },
    async close() {
      await new Promise<void>((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      })
      dispose()
    },
  }
}
