/**
 * Shared helpers for the real-DSH integration tests.
 *
 * These helpers stay thin: they poll the real plugin health route, read the
 * page's boot payload, open a workspace-backed Session, and assert that every
 * temporary repository, directory, run directory and DSH process is gone after
 * cleanup.
 */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import type { RepositoriesResult, RepositoryEntry } from '../../../src/shared/git.ts'
import type { GitRepo } from './git-repo.ts'
import type { DshTestInstance } from './instance.ts'

/**
 * Poll an asynchronous check until it returns a value or the timeout expires.
 * @param label - human-readable description of what is awaited.
 * @param timeoutMs - maximum wait in milliseconds.
 * @param check - returns a value on success or undefined to keep polling.
 * @returns the first value the check returned.
 */
export async function waitFor<T>(
  label: string,
  timeoutMs: number,
  check: () => Promise<T | undefined>,
): Promise<T> {
  const deadline = Date.now() + timeoutMs
  let lastError: unknown
  while (Date.now() < deadline) {
    try {
      const value = await check()
      if (value !== undefined) return value
    } catch (error) {
      lastError = error
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 100))
  }
  const detail =
    lastError === undefined
      ? ''
      : `: ${lastError instanceof Error ? lastError.message : String(lastError)}`
  throw new Error(`Timed out after ${timeoutMs}ms waiting for ${label}${detail}`)
}

/**
 * Whether a process id still exists.
 * @param pid - process id to probe.
 * @returns true when the process exists.
 */
export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** One client entry of the page's boot payload. */
export interface BootEntry {
  readonly id?: unknown
  readonly url?: unknown
  readonly rev?: unknown
  readonly inject?: unknown
  readonly external?: unknown
  readonly immediately?: unknown
  readonly config?: unknown
}

/** The subset of the page boot payload the tests inspect. */
export interface BootPayload {
  readonly entries?: readonly BootEntry[]
}

/**
 * Extract the boot payload embedded in a real DSH page.
 * @param html - page HTML.
 * @returns the parsed boot payload.
 */
export function extractBootPayload(html: string): BootPayload {
  const marker = 'globalThis["__DSH_BOOT__"] = '
  const start = html.indexOf(marker)
  assert.notEqual(start, -1, 'page HTML carries the __DSH_BOOT__ payload')
  const end = html.indexOf('</script>', start)
  assert.notEqual(end, -1, '__DSH_BOOT__ script closes')
  const payload = html
    .slice(start + marker.length, end)
    .trim()
    .replace(/;$/, '')
  return JSON.parse(payload) as BootPayload
}

/**
 * Wait until the loaded plugin's health route answers on the real Host.
 * @param instance - running real DSH instance.
 */
export async function waitForPlugin(instance: DshTestInstance): Promise<void> {
  const health = await waitFor('the plugin health route', 10_000, async () => {
    const result = await instance.health()
    return result.status === 200 ? result : undefined
  })
  assert.deepEqual(health.body, { ok: true, service: 'dsh-git-sidepanel' })
}

/** A Workspace and Session bound to one directory. */
export interface SessionFixture {
  readonly workspaceId: string
  readonly sessionId: string
}

/**
 * Register a Workspace for a directory and create a Session inside it.
 * @param instance - running real DSH instance.
 * @param directory - absolute workspace directory.
 * @returns the workspace and session identities.
 */
export async function openWorkspaceSession(
  instance: DshTestInstance,
  directory: string,
): Promise<SessionFixture> {
  const workspaceId = await instance.createWorkspace(directory)
  const sessionId = await instance.createSession({ workspaceId })
  return { workspaceId, sessionId }
}

/**
 * Ask the Host to discover repositories for one Session.
 * @param instance - running real DSH instance.
 * @param sessionId - Session identity.
 * @returns the discovery result.
 */
export async function discoverRepositories(
  instance: DshTestInstance,
  sessionId: string,
): Promise<RepositoriesResult> {
  return instance.rpcValue<RepositoriesResult>('repositories', { sessionId })
}

/**
 * Pick the discovered repository that contains the Session directory.
 * @param result - discovery result.
 * @returns the containing repository entry.
 */
export function containingRepository(result: RepositoriesResult): RepositoryEntry {
  const entry = result.repositories.find((candidate) => candidate.containsSession)
  assert.ok(
    entry,
    `no repository contains the Session directory: ${JSON.stringify(
      result.repositories.map((candidate) => candidate.relativePath),
    )}`,
  )
  return entry
}

/**
 * Dispose every temporary fixture, stop the DSH instance and assert no residue.
 * @param instance - running instance, when one was started.
 * @param repositories - temporary Git repositories to remove.
 * @param temporaryDirectories - additional temporary roots to remove.
 */
export async function cleanupDshTest(
  instance: DshTestInstance | undefined,
  repositories: readonly GitRepo[],
  temporaryDirectories: readonly string[] = [],
): Promise<void> {
  for (const repository of repositories) await repository.dispose()
  for (const directory of temporaryDirectories) {
    await rm(directory, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 })
  }
  if (instance !== undefined) await instance.stop()
  for (const repository of repositories) {
    assert.equal(existsSync(repository.dir), false, 'the temporary repository was removed')
  }
  for (const directory of temporaryDirectories) {
    assert.equal(existsSync(directory), false, 'the temporary directory was removed')
  }
  if (instance !== undefined) {
    if (process.env.DSH_TEST_KEEP !== '1') {
      assert.equal(existsSync(instance.runDir), false, 'the DSH run directory was removed on stop')
    }
    assert.equal(isProcessAlive(instance.pid), false, 'the DSH process exited')
  }
}
