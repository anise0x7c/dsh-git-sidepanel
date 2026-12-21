/**
 * Programmatic control of one real, isolated DSH web instance for tests.
 *
 * Every run gets its own DSH_HOME under `<DSH_TEST_HOME>/runs/<timestamp>-<random>`
 * and a fresh `git-sidepanel-test` profile that links this repository as a
 * bundle. The daily installation and daily data directory are never touched:
 * configuration comes from `resolveDshTestConfig`, the child receives an
 * explicit `DSH_HOME`, and the URL is parsed from the child's own stdout.
 */
import { type ChildProcess, spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { cp, mkdir, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { performance } from 'node:perf_hooks'
import { stripVTControlCharacters } from 'node:util'
import { type DshTestConfig, DshTestConfigError, resolveDshTestConfig } from './config.ts'

const PROFILE_NAME = 'git-sidepanel-test'
const PLUGIN_PACKAGE = 'dsh-git-sidepanel'
const RPC_PATH = '/api/dsh-git-sidepanel/rpc'
const HEALTH_PATH = '/api/dsh-git-sidepanel/health'
const DEFAULT_STARTUP_TIMEOUT_MS = 30_000
const DEFAULT_STOP_TIMEOUT_MS = 5_000

/**
 * Profile patch layer that disables the first-run onboarding dialogs.
 *
 * The plain Web client shows a preview notice (ui-settings-general) and a
 * credential onboarding step (ui-settings-models). Acknowledging the notice and
 * turning off credential onboarding in the dedicated profile keeps them from
 * covering the page. No localized text is involved.
 */
const PROFILE_PATCH = `# Test-only profile layer: acknowledge the preview notice and disable
# first-run credential onboarding so no dialog covers the page.
- id: ui-settings-general
  name: '@deepseek-ai/dsh-client-ui-settings-general'
  config:
    welcomeNoticeVersion: '2026-09-28.1'
- id: ui-settings-models
  name: '@deepseek-ai/dsh-client-ui-settings-models'
  config:
    credentialOnboarding: false
- id: ui-settings-account
  name: '@deepseek-ai/dsh-client-ui-settings-account'
  config:
    version: 1
    step: done
    usage: compact
    developerTools: false
`

/** Error raised when a real DSH instance cannot start, talk or stop cleanly. */
export class DshTestInstanceError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DshTestInstanceError'
  }
}

/** One HTTP response with its parsed JSON body. */
export interface HttpResult<T> {
  readonly status: number
  readonly body: T
}

/** Body of the plugin health route. */
export interface HealthBody {
  readonly ok: boolean
  readonly service?: string
}

/** Plugin RPC envelope: `{ ok: true, value }` or `{ ok: false, error }`. */
export type PluginEnvelope<T = unknown> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } }

/** One entry of DSH's `pluginInventory/list` snapshot. */
export interface PluginInventoryEntry {
  readonly entryId: string
  readonly moduleName: string
  readonly enabled: boolean
  readonly fiberPhase: string | null
  readonly diagnostic?: string
  readonly meta?: {
    readonly title?: unknown
    readonly description?: unknown
    readonly icon?: string
    readonly error?: string
  }
}

/** Snapshot returned by `pluginInventory/list`. */
export interface PluginInventorySnapshot {
  readonly entries: readonly PluginInventoryEntry[]
  readonly managementAvailable?: boolean
  readonly agentPresets?: unknown
}

/** Value of the `workspace/create` Remote method. */
export interface WorkspaceCreateValue {
  readonly workspace: {
    readonly workspaceId: string
    readonly path: string
    readonly title: string
    readonly sessionIds: readonly string[]
    readonly createdAt: string
    readonly updatedAt: string
  }
  readonly created: boolean
}

/** Value of the `session/create` Remote method. */
export interface SessionCreateValue {
  readonly sessionId: string
  readonly agentPreset?: string
}

/** DSH Remote HTTP envelope returned inside a 200 response. */
export type RemoteEnvelope<T = unknown> =
  | {
      readonly type: 'server-response'
      readonly rpcId: string
      readonly result: { readonly ok: true; readonly value: T }
    }
  | {
      readonly type: 'server-response'
      readonly rpcId: string
      readonly result: {
        readonly ok: false
        readonly error: {
          readonly code: string
          readonly message: string
          readonly details?: unknown
        }
      }
    }

/** Options accepted by `createSession`; `workspaceId` and `cwd` are exclusive. */
export type CreateSessionOptions =
  | { readonly workspaceId: string; readonly cwd?: undefined; readonly agentPreset?: string }
  | { readonly cwd: string; readonly workspaceId?: undefined; readonly agentPreset?: string }

/** Options for `raw`; custom fields control the request's auth and trust headers. */
export interface RawRequestInit extends Omit<RequestInit, 'headers'> {
  /** Attach the authenticated DSH cookie (default true). */
  readonly cookie?: boolean
  /** Attach the plugin trust header `x-dsh-git-sidepanel: 1` (default true). */
  readonly trust?: boolean
  /** `Origin` header value; `false` omits it (default: the instance origin). */
  readonly origin?: string | false
  readonly headers?: HeadersInit
}

/** Options accepted by `startDsh`. */
export interface StartDshOptions {
  /** Startup timeout in milliseconds (default 30s or DSH_TEST_STARTUP_TIMEOUT_MS). */
  readonly startupTimeoutMs?: number
  /** Graceful shutdown timeout in milliseconds (default 5s or DSH_TEST_STOP_TIMEOUT_MS). */
  readonly stopTimeoutMs?: number
  /** Keep the per-run directory after stop (default DSH_TEST_KEEP=1). */
  readonly keep?: boolean
  /** Profile name inside the per-run DSH_HOME (default git-sidepanel-test). */
  readonly profileName?: string
  /** Environment to use; defaults to process.env. */
  readonly env?: NodeJS.ProcessEnv
}

interface ProcessOutput {
  stdout: string
  stderr: string
}

interface DshTestInstanceInit {
  readonly config: DshTestConfig
  readonly baseUrl: string
  readonly tokenUrl: string
  readonly cookie: string
  readonly runDir: string
  readonly profileDir: string
  readonly pid: number
  readonly startupMs: number
  readonly child: ChildProcess
  readonly keep: boolean
  readonly stopTimeoutMs: number
  readonly output: ProcessOutput
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function tailText(text: string, limit: number): string {
  if (text.length <= limit) return text
  return `…${text.slice(text.length - limit)}`
}

function readTimeout(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === '') return fallback
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new DshTestConfigError(
      `Invalid timeout value ${JSON.stringify(value)}; expected a positive number of milliseconds.`,
    )
  }
  return parsed
}

function runStamp(now: Date): string {
  const pad = (value: number, width = 2): string => String(value).padStart(width, '0')
  return [
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`,
    `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`,
    pad(now.getMilliseconds(), 3),
  ].join('-')
}

function assertPluginArtifacts(workspaceRoot: string): void {
  const missing = ['index.js', 'client.js'].filter((name) => {
    const candidate = path.join(workspaceRoot, name)
    try {
      return !statSync(candidate).isFile()
    } catch {
      return true
    }
  })
  if (missing.length > 0) {
    throw new DshTestInstanceError(
      `Plugin artifacts are missing (${missing.join(', ')}) in ${workspaceRoot}. Run \`pnpm build\` first.`,
    )
  }
}

function toLinkSpecifier(workspaceRoot: string): string {
  return `link:${workspaceRoot.replace(/\\/g, '/')}`
}

async function createProfile(
  profileDir: string,
  profileName: string,
  workspaceRoot: string,
): Promise<void> {
  const nodeModulesDir = path.join(profileDir, 'node_modules')
  await mkdir(nodeModulesDir, { recursive: true })
  const manifest = {
    name: `dsh-profile-${profileName}`,
    private: true,
    dependencies: {
      [PLUGIN_PACKAGE]: toLinkSpecifier(workspaceRoot),
    },
    dsh: {
      profile: {
        bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', PLUGIN_PACKAGE],
      },
    },
  }
  await writeFile(
    path.join(profileDir, 'package.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8',
  )
  await writeFile(path.join(profileDir, 'cordis.patch.yml'), PROFILE_PATCH, 'utf8')
  await linkPluginPackage(nodeModulesDir, workspaceRoot)
}

async function linkPluginPackage(nodeModulesDir: string, workspaceRoot: string): Promise<void> {
  const linkPath = path.join(nodeModulesDir, PLUGIN_PACKAGE)
  try {
    await symlink(workspaceRoot, linkPath, process.platform === 'win32' ? 'junction' : 'dir')
    return
  } catch (linkError) {
    if (process.platform === 'win32') {
      try {
        await symlink(workspaceRoot, linkPath, 'dir')
        return
      } catch {
        // Fall through to the copy fallback.
      }
    }
    try {
      await copyPluginPackage(linkPath, workspaceRoot)
    } catch (copyError) {
      throw new DshTestInstanceError(
        `Could not link the plugin package into ${nodeModulesDir}: ${errorMessage(linkError)}. ` +
          `The copy fallback also failed: ${errorMessage(copyError)}. ` +
          'Enable directory symlinks or junctions for this profile directory.',
      )
    }
  }
}

function resolvePackageJsonPath(packageName: string, fromDirectory: string): string | undefined {
  let current = path.resolve(fromDirectory)
  for (;;) {
    const candidate = path.join(current, 'node_modules', ...packageName.split('/'), 'package.json')
    if (existsSync(candidate)) return candidate
    const parent = path.dirname(current)
    if (parent === current) return undefined
    current = parent
  }
}

async function copyPackageClosure(
  packageName: string,
  fromDirectory: string,
  targetNodeModules: string,
  seen: Set<string>,
): Promise<void> {
  if (seen.has(packageName)) return
  seen.add(packageName)
  const packageJsonPath = resolvePackageJsonPath(packageName, fromDirectory)
  if (packageJsonPath === undefined) {
    throw new Error(`cannot resolve dependency ${packageName} from ${fromDirectory}`)
  }
  const sourceDir = path.dirname(packageJsonPath)
  const destinationDir = path.join(targetNodeModules, ...packageName.split('/'))
  await mkdir(path.dirname(destinationDir), { recursive: true })
  await cp(sourceDir, destinationDir, { recursive: true, dereference: true, force: true })
  const manifest = JSON.parse(await readFile(packageJsonPath, 'utf8')) as {
    dependencies?: Record<string, string>
  }
  for (const dependency of Object.keys(manifest.dependencies ?? {})) {
    await copyPackageClosure(dependency, sourceDir, targetNodeModules, seen)
  }
}

/**
 * Fallback for hosts where creating directory links is not permitted: copy the
 * built plugin files and the runtime dependency closure into the profile.
 * @param destinationDir - plugin directory inside the profile's node_modules.
 * @param workspaceRoot - repository root holding the built artifacts.
 */
async function copyPluginPackage(destinationDir: string, workspaceRoot: string): Promise<void> {
  await mkdir(destinationDir, { recursive: true })
  for (const name of [
    'package.json',
    'index.js',
    'client.js',
    'cordis.patch.yml',
    'icon.svg',
    'LICENSE',
  ]) {
    const source = path.join(workspaceRoot, name)
    if (existsSync(source)) await cp(source, path.join(destinationDir, name), { force: true })
  }
  for (const directory of ['locale', 'assets']) {
    const source = path.join(workspaceRoot, directory)
    if (existsSync(source)) {
      await cp(source, path.join(destinationDir, directory), { recursive: true, force: true })
    }
  }
  const manifest = JSON.parse(await readFile(path.join(workspaceRoot, 'package.json'), 'utf8')) as {
    dependencies?: Record<string, string>
  }
  const targetNodeModules = path.join(destinationDir, 'node_modules')
  const seen = new Set<string>()
  for (const dependency of Object.keys(manifest.dependencies ?? {})) {
    await copyPackageClosure(dependency, workspaceRoot, targetNodeModules, seen)
  }
}

function buildChildEnv(base: NodeJS.ProcessEnv, runDir: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base, DSH_HOME: runDir }
  // Variables injected for the daily instance's agent shells must not leak into
  // the isolated child. DSH_HOME and --profile are the only inputs it reads.
  delete env.DSH_PROFILE
  delete env.DSH_PROFILE_DIR
  delete env.DSH_WEB_URL
  delete env.DSH_SESSION_ID
  delete env.DSH_INSTALL_DIR
  delete env.DSH_SHELL
  return env
}

function extractTokenUrl(output: string): string | undefined {
  const clean = stripVTControlCharacters(output)
  const match = /dsh web:\s*(https?:\/\/[^\s]+)/.exec(clean)
  const candidate = match?.[1]
  if (candidate === undefined) return undefined
  try {
    const url = new URL(candidate)
    if (url.searchParams.get('token') === null || url.searchParams.get('token') === '') {
      return undefined
    }
    return url.href
  } catch {
    return undefined
  }
}

async function readStartupLogs(runDir: string): Promise<string> {
  const logsDir = path.join(runDir, 'logs')
  let names: string[]
  try {
    names = (await readdir(logsDir, { withFileTypes: true }))
      .filter((entry) => entry.isFile() && /^startup-.*\.log$/.test(entry.name))
      .map((entry) => entry.name)
      .sort()
  } catch {
    return ''
  }
  const tails: string[] = []
  for (const name of names.slice(-3)) {
    try {
      const text = await readFile(path.join(logsDir, name), 'utf8')
      tails.push(`--- logs/${name} (tail) ---\n${tailText(text, 4000)}`)
    } catch {
      // Ignore a log that rotated or could not be read.
    }
  }
  return tails.join('\n')
}

function formatStartupFailure(summary: string, stderr: string, logs: string): string {
  const parts = [summary]
  if (stderr.trim() === '') {
    parts.push('--- stderr ---\n(empty)')
  } else {
    parts.push(`--- stderr (tail) ---\n${tailText(stderr, 4000)}`)
  }
  if (logs.trim() === '') {
    parts.push('--- startup logs ---\n(none found under <DSH_HOME>/logs/startup-*.log)')
  } else {
    parts.push(logs)
  }
  return parts.join('\n')
}

function waitForTokenUrl(
  child: ChildProcess,
  runDir: string,
  timeoutMs: number,
  output: ProcessOutput,
): Promise<string> {
  return new Promise((resolve, reject) => {
    let settled = false
    const cleanup = (): void => {
      clearTimeout(timer)
      child.off('exit', onExit)
      child.off('error', onError)
    }
    const fail = (summary: string): void => {
      if (settled) return
      settled = true
      cleanup()
      void readStartupLogs(runDir).then((logs) => {
        reject(new DshTestInstanceError(formatStartupFailure(summary, output.stderr, logs)))
      })
    }
    const onData = (chunk: string): void => {
      output.stdout += chunk
      if (settled) return
      const url = extractTokenUrl(output.stdout)
      if (url !== undefined) {
        settled = true
        cleanup()
        resolve(url)
      }
    }
    const onStderr = (chunk: string): void => {
      output.stderr += chunk
    }
    const onExit = (code: number | null, signal: NodeJS.Signals | null): void => {
      fail(
        `DSH exited before printing its web URL (code=${code ?? 'null'}, signal=${signal ?? 'null'}).`,
      )
    }
    const onError = (error: Error): void => {
      fail(`Failed to spawn DSH: ${error.message}`)
    }
    const timer = setTimeout(() => {
      fail(`DSH did not print its web URL within ${timeoutMs}ms.`)
    }, timeoutMs)
    child.stdout?.on('data', onData)
    child.stderr?.on('data', onStderr)
    child.once('exit', onExit)
    child.once('error', onError)
    const early = extractTokenUrl(output.stdout)
    if (early !== undefined) {
      settled = true
      cleanup()
      resolve(early)
    }
  })
}

async function authenticate(tokenUrl: string): Promise<string> {
  const response = await fetch(tokenUrl, { redirect: 'manual' })
  await response.body?.cancel().catch(() => undefined)
  if (response.status < 200 || response.status >= 400) {
    throw new DshTestInstanceError(
      `DSH token exchange failed with HTTP ${response.status}; no authenticated cookie was issued.`,
    )
  }
  const headers = response.headers as Headers & { getSetCookie?: () => string[] }
  const setCookies =
    typeof headers.getSetCookie === 'function'
      ? headers.getSetCookie()
      : [response.headers.get('set-cookie') ?? '']
  for (const value of setCookies) {
    const pair = value.split(';', 1)[0]?.trim() ?? ''
    if (pair.startsWith('dsh-auth-') && pair.includes('=')) return pair
  }
  throw new DshTestInstanceError(
    `DSH token exchange (HTTP ${response.status}) did not return a dsh-auth cookie.`,
  )
}

function waitForExit(child: ChildProcess, timeoutMs: number): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true)
  return new Promise((resolve) => {
    const onExit = (): void => {
      clearTimeout(timer)
      resolve(true)
    }
    const timer = setTimeout(() => {
      child.off('exit', onExit)
      resolve(false)
    }, timeoutMs)
    child.once('exit', onExit)
  })
}

function signalProcessTree(child: ChildProcess, signal: NodeJS.Signals): void {
  const pid = child.pid
  if (process.platform === 'win32') {
    if (signal === 'SIGKILL' && pid !== undefined) {
      spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      })
      return
    }
    try {
      child.kill(signal)
    } catch {
      // The process may already be gone.
    }
    return
  }
  if (pid !== undefined) {
    try {
      process.kill(-pid, signal)
      return
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') {
        try {
          child.kill(signal)
        } catch {
          // The process may already be gone.
        }
      }
      return
    }
  }
  try {
    child.kill(signal)
  } catch {
    // The process may already be gone.
  }
}

function isProcessGroupAlive(pid: number): boolean {
  try {
    process.kill(-pid, 0)
    return true
  } catch {
    return false
  }
}

async function terminateChild(child: ChildProcess, timeoutMs: number): Promise<void> {
  const pid = child.pid
  if (child.exitCode === null && child.signalCode === null) {
    signalProcessTree(child, 'SIGTERM')
    const exited = await waitForExit(child, timeoutMs)
    if (!exited) {
      signalProcessTree(child, 'SIGKILL')
      await waitForExit(child, 2000)
    }
  }
  // A detached child is its own process group leader. Reap any descendant that
  // outlived the leader so a test run cannot leave a process tree behind.
  if (process.platform !== 'win32' && pid !== undefined && isProcessGroupAlive(pid)) {
    try {
      process.kill(-pid, 'SIGKILL')
    } catch {
      // The group ended between the probe and the signal.
    }
  }
}

async function removeRunDir(runDir: string): Promise<void> {
  await rm(runDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 })
}

async function readJson<T>(response: Response, label: string): Promise<T> {
  const text = await response.text()
  try {
    return JSON.parse(text) as T
  } catch {
    throw new DshTestInstanceError(
      `Expected JSON from ${label} (HTTP ${response.status}), received: ${text.slice(0, 300)}`,
    )
  }
}

function unwrapRemote<T>(method: string, response: HttpResult<RemoteEnvelope<T>>): T {
  if (response.status !== 200) {
    throw new DshTestInstanceError(`Remote ${method} failed with HTTP ${response.status}.`)
  }
  const { body } = response
  if (body.type !== 'server-response') {
    throw new DshTestInstanceError(`Remote ${method} returned an unexpected envelope.`)
  }
  if (!body.result.ok) {
    throw new DshTestInstanceError(
      `Remote ${method} failed: ${body.result.error.code}: ${body.result.error.message}`,
    )
  }
  return body.result.value
}

/**
 * One running isolated DSH instance plus its HTTP helpers.
 */
export class DshTestInstance {
  readonly config: DshTestConfig
  readonly baseUrl: string
  readonly tokenUrl: string
  readonly cookie: string
  /** Per-run DSH_HOME directory; removed on stop unless kept. */
  readonly runDir: string
  readonly profileDir: string
  readonly pid: number
  readonly startupMs: number
  readonly node: string
  readonly dshVersion: string
  private readonly child: ChildProcess
  private readonly keep: boolean
  private readonly stopTimeoutMs: number
  private readonly output: ProcessOutput
  private rpcCounter = 0
  private stopPromise: Promise<void> | undefined

  constructor(init: DshTestInstanceInit) {
    this.config = init.config
    this.baseUrl = init.baseUrl
    this.tokenUrl = init.tokenUrl
    this.cookie = init.cookie
    this.runDir = init.runDir
    this.profileDir = init.profileDir
    this.pid = init.pid
    this.startupMs = init.startupMs
    this.node = init.config.node
    this.dshVersion = init.config.dshVersion
    this.child = init.child
    this.keep = init.keep
    this.stopTimeoutMs = init.stopTimeoutMs
    this.output = init.output
  }

  /** Everything the DSH child has written to stdout so far. */
  get stdout(): string {
    return this.output.stdout
  }

  /** Everything the DSH child has written to stderr so far. */
  get stderr(): string {
    return this.output.stderr
  }

  /** Exit code of the DSH child once it has exited; null while running or after a signal. */
  get exitCode(): number | null {
    return this.child.exitCode
  }

  /** Signal that terminated the DSH child, when it did not exit normally. */
  get signalCode(): NodeJS.Signals | null {
    return this.child.signalCode
  }

  /**
   * Send one raw HTTP request to the instance.
   * @param pathname - path relative to the instance origin, or an absolute URL.
   * @param init - request options plus cookie/trust/origin switches.
   * @returns the fetch response.
   */
  async raw(pathname: string, init: RawRequestInit = {}): Promise<Response> {
    const {
      cookie = true,
      trust = true,
      origin = this.baseUrl,
      headers: extraHeaders,
      ...requestInit
    } = init
    const headers = new Headers(extraHeaders)
    if (cookie) headers.set('cookie', this.cookie)
    else headers.delete('cookie')
    if (trust) headers.set('x-dsh-git-sidepanel', '1')
    else headers.delete('x-dsh-git-sidepanel')
    if (origin !== false) headers.set('origin', origin)
    else headers.delete('origin')
    const url = /^https?:\/\//i.test(pathname)
      ? pathname
      : `${this.baseUrl}${pathname.startsWith('/') ? pathname : `/${pathname}`}`
    return fetch(url, { ...requestInit, headers })
  }

  /**
   * Call the plugin health route with the authenticated, trusted headers.
   * @returns HTTP status and parsed body.
   */
  async health(): Promise<HttpResult<HealthBody>> {
    const response = await this.raw(HEALTH_PATH, { method: 'GET' })
    const body = await readJson<HealthBody>(response, 'plugin health')
    return { status: response.status, body }
  }

  /**
   * Call one plugin RPC operation.
   * @param op - operation name.
   * @param params - remaining payload fields such as `sessionId` and `repoId`.
   * @returns HTTP status and parsed plugin envelope.
   */
  async rpc<T = unknown>(
    op: string,
    params: Record<string, unknown> = {},
  ): Promise<HttpResult<PluginEnvelope<T>>> {
    const response = await this.raw(RPC_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...params, op }),
    })
    const body = await readJson<PluginEnvelope<T>>(response, `plugin rpc ${op}`)
    return { status: response.status, body }
  }

  /**
   * Call one plugin RPC operation and unwrap a successful value, throwing on
   * an HTTP or plugin failure.
   * @param op - operation name.
   * @param params - remaining payload fields.
   * @returns the operation value.
   */
  async rpcValue<T = unknown>(op: string, params: Record<string, unknown> = {}): Promise<T> {
    const response = await this.rpc<T>(op, params)
    if (response.status !== 200) {
      throw new DshTestInstanceError(`Plugin RPC ${op} failed with HTTP ${response.status}.`)
    }
    if (!response.body.ok) {
      throw new DshTestInstanceError(
        `Plugin RPC ${op} failed: ${response.body.error.code}: ${response.body.error.message}`,
      )
    }
    return response.body.value
  }

  /**
   * Call one DSH Remote method through the HTTP envelope.
   * @param method - Remote method name, for example `workspace/create`.
   * @param args - arguments placed under `payload.args`.
   * @returns HTTP status and parsed server-response envelope.
   */
  async api<T = unknown>(
    method: string,
    args: Record<string, unknown> = {},
  ): Promise<HttpResult<RemoteEnvelope<T>>> {
    this.rpcCounter += 1
    const rpcId = String(this.rpcCounter)
    const response = await this.raw(`/api/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        type: 'client-request',
        rpcId,
        method,
        payload: { args },
      }),
      trust: false,
    })
    const body = await readJson<RemoteEnvelope<T>>(response, `remote ${method}`)
    return { status: response.status, body }
  }

  /**
   * Register or resolve a Workspace for an existing directory.
   * @param directory - absolute directory path.
   * @returns the workspace id.
   */
  async createWorkspace(directory: string): Promise<string> {
    const response = await this.api<WorkspaceCreateValue>('workspace/create', {
      request: { path: directory },
    })
    return unwrapRemote('workspace/create', response).workspace.workspaceId
  }

  /**
   * Create a Session in a Workspace or directly at a directory.
   * @param options - exactly one of `workspaceId` or `cwd`.
   * @returns the session id.
   */
  async createSession(options: CreateSessionOptions): Promise<string> {
    const response = await this.api<SessionCreateValue>('session/create', { request: options })
    return unwrapRemote('session/create', response).sessionId
  }

  /**
   * Read DSH's plugin inventory snapshot.
   * @returns the inventory snapshot.
   */
  async pluginInventory(): Promise<PluginInventorySnapshot> {
    const response = await this.api<PluginInventorySnapshot>('pluginInventory/list', {})
    return unwrapRemote('pluginInventory/list', response)
  }

  /**
   * Stop the instance: SIGTERM, wait, SIGKILL on timeout, then remove the run
   * directory unless DSH_TEST_KEEP=1 was requested. Safe to call repeatedly.
   */
  async stop(): Promise<void> {
    this.stopPromise ??= this.performStop()
    return this.stopPromise
  }

  private async performStop(): Promise<void> {
    await terminateChild(this.child, this.stopTimeoutMs)
    if (!this.keep) await removeRunDir(this.runDir)
  }
}

/**
 * Start one isolated real DSH web instance.
 * @param options - timeouts, profile name and environment overrides.
 * @returns a running instance with HTTP helpers and cleanup.
 */
export async function startDsh(options: StartDshOptions = {}): Promise<DshTestInstance> {
  const env = options.env ?? process.env
  const config = resolveDshTestConfig({ env })
  assertPluginArtifacts(config.workspaceRoot)
  const keep = options.keep ?? env.DSH_TEST_KEEP === '1'
  const startupTimeoutMs =
    options.startupTimeoutMs ??
    readTimeout(env.DSH_TEST_STARTUP_TIMEOUT_MS, DEFAULT_STARTUP_TIMEOUT_MS)
  const stopTimeoutMs =
    options.stopTimeoutMs ?? readTimeout(env.DSH_TEST_STOP_TIMEOUT_MS, DEFAULT_STOP_TIMEOUT_MS)
  const profileName = options.profileName ?? PROFILE_NAME

  const runsDir = path.join(config.home, 'runs')
  await mkdir(runsDir, { recursive: true })
  const runDir = path.join(runsDir, `${runStamp(new Date())}-${randomBytes(4).toString('hex')}`)
  await mkdir(runDir, { recursive: true })
  const profileDir = path.join(runDir, 'profiles', profileName)
  const output: ProcessOutput = { stdout: '', stderr: '' }
  const startedAt = performance.now()
  let child: ChildProcess | undefined
  try {
    await createProfile(profileDir, profileName, config.workspaceRoot)
    child = spawn(
      config.node,
      [config.cliPath, '--profile', profileName, '--no-open', '--host', '127.0.0.1', '--port', '0'],
      {
        cwd: runDir,
        env: buildChildEnv(env, runDir),
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
        windowsHide: true,
      },
    )
    if (child.stdout === null || child.stderr === null) {
      throw new DshTestInstanceError('DSH was spawned without piped stdout/stderr.')
    }
    // Keep a listener after startup too: a later kill failure must not turn
    // into an unhandled 'error' event that crashes the test process.
    child.on('error', () => undefined)
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    const tokenUrl = await waitForTokenUrl(child, runDir, startupTimeoutMs, output)
    const cookie = await authenticate(tokenUrl)
    const pid = child.pid
    if (pid === undefined) {
      throw new DshTestInstanceError('DSH process started without a pid.')
    }
    const baseUrl = new URL(tokenUrl).origin
    const startupMs = Math.round(performance.now() - startedAt)
    return new DshTestInstance({
      config,
      baseUrl,
      tokenUrl,
      cookie,
      runDir,
      profileDir,
      pid,
      startupMs,
      child,
      keep,
      stopTimeoutMs,
      output,
    })
  } catch (error) {
    if (child !== undefined) await terminateChild(child, stopTimeoutMs)
    const summary = errorMessage(error)
    const hasDiagnostics = summary.includes('--- startup logs ---')
    const logs = hasDiagnostics ? '' : await readStartupLogs(runDir)
    if (!keep) await removeRunDir(runDir)
    if (hasDiagnostics) throw error
    throw new DshTestInstanceError(formatStartupFailure(summary, output.stderr, logs))
  }
}
