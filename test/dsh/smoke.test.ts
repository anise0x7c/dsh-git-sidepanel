/**
 * Real-DSH smoke test: start an isolated DSH Web instance, load this plugin
 * through its dedicated profile, drive the plugin's real Host routes with a
 * temporary Git repository and assert the trust fence.
 *
 * Requires DSH_TEST_INSTALL_DIR (a dedicated DSH 0.3.x copy) and DSH_TEST_HOME
 * (a dedicated data directory). Missing configuration fails loudly; nothing
 * falls back to the daily installation or daily data directory.
 */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { realpath } from 'node:fs/promises'
import { basename } from 'node:path'
import { test } from '@playwright/test'
import type { RepositoriesResult, StatusResult } from '../../src/shared/git.ts'
import { createGitRepo, type GitRepo } from './support/git-repo.ts'
import { type DshTestInstance, startDsh } from './support/instance.ts'

let instance: DshTestInstance | undefined
let repo: GitRepo | undefined

test.afterAll(async () => {
  await repo?.dispose()
  await instance?.stop()
})

async function waitFor<T>(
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
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  const detail =
    lastError === undefined
      ? ''
      : `: ${lastError instanceof Error ? lastError.message : String(lastError)}`
  throw new Error(`Timed out after ${timeoutMs}ms waiting for ${label}${detail}`)
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function extractBootPayload(html: string): {
  readonly entries?: ReadonlyArray<{
    readonly id?: unknown
    readonly url?: unknown
    readonly inject?: unknown
    readonly external?: unknown
  }>
} {
  const marker = 'globalThis["__DSH_BOOT__"] = '
  const start = html.indexOf(marker)
  assert.notEqual(start, -1, 'page HTML carries the __DSH_BOOT__ payload')
  const end = html.indexOf('</script>', start)
  assert.notEqual(end, -1, '__DSH_BOOT__ script closes')
  const payload = html
    .slice(start + marker.length, end)
    .trim()
    .replace(/;$/, '')
  return JSON.parse(payload) as {
    readonly entries?: ReadonlyArray<{
      readonly id?: unknown
      readonly url?: unknown
      readonly inject?: unknown
      readonly external?: unknown
    }>
  }
}

test('real DSH loads dsh-git-sidepanel and serves its guarded RPC routes', async () => {
  const dsh = await startDsh()
  instance = dsh
  console.log(
    `DSH ${dsh.dshVersion} ready in ${dsh.startupMs}ms at ${dsh.baseUrl} (run ${dsh.runDir})`,
  )
  assert.match(dsh.baseUrl, /^http:\/\/127\.0\.0\.1:\d+$/)

  // Health route: the plugin is mounted and reachable with trusted headers.
  let lastHealthStatus = 0
  const health = await waitFor('the plugin health route', 10_000, async () => {
    const result = await dsh.health()
    lastHealthStatus = result.status
    return result.status === 200 ? result : undefined
  })
  assert.equal(lastHealthStatus, 200)
  assert.equal(health.status, 200)
  assert.deepEqual(health.body, { ok: true, service: 'dsh-git-sidepanel' })

  // Plugin inventory: the bundle is enabled and its fiber is active.
  const inventory = await waitFor(
    'dsh-git-sidepanel active in pluginInventory/list',
    10_000,
    async () => {
      const snapshot = await dsh.pluginInventory()
      const found = snapshot.entries.find(
        (candidate) => candidate.moduleName === 'dsh-git-sidepanel',
      )
      return found?.enabled === true && found.fiberPhase === 'active' ? snapshot : undefined
    },
  )
  const inventoryEntry = inventory.entries.find(
    (candidate) => candidate.moduleName === 'dsh-git-sidepanel',
  )
  assert.ok(inventoryEntry, 'pluginInventory/list includes dsh-git-sidepanel')
  assert.equal(inventoryEntry.enabled, true)
  assert.equal(inventoryEntry.fiberPhase, 'active')
  const meta = inventoryEntry.meta
  assert.ok(meta !== undefined, 'inventory entry carries meta')
  assert.ok(meta.title !== undefined, 'inventory meta carries a title')

  // Client boot payload: the plugin's browser entry is present with the
  // declared inject and external dependencies.
  const pageResponse = await dsh.raw('/', { method: 'GET', trust: false })
  assert.equal(pageResponse.status, 200)
  const boot = extractBootPayload(await pageResponse.text())
  assert.ok(Array.isArray(boot.entries), 'boot payload has entries')
  const clientEntry = boot.entries.find((candidate) => candidate.id === 'dsh-git-sidepanel')
  assert.ok(clientEntry, 'boot payload includes the dsh-git-sidepanel client entry')
  assert.match(String(clientEntry.url), /dsh-git-sidepanel\/client\.js/)
  assert.deepEqual(clientEntry.inject, [
    '@deepseek-ai/dsh-client-locale',
    '@deepseek-ai/dsh-client-ui-sidebar-right',
  ])
  assert.deepEqual(clientEntry.external, ['@deepseek-ai/dsh-client-ui-primitives'])

  // Real repository + real workspace/session + real repositories/status RPC.
  const gitRepo = await createGitRepo({ name: 'smoke' })
  repo = gitRepo
  await gitRepo.writeFile('src/hello.txt', 'hello\n')
  await gitRepo.stage('src/hello.txt')
  const commit = await gitRepo.commit('add hello')
  await gitRepo.writeFile('notes.txt', 'pending change\n')
  const canonicalRepoDir = await realpath(gitRepo.dir)

  const workspaceId = await dsh.createWorkspace(gitRepo.dir)
  const sessionId = await dsh.createSession({ workspaceId })
  assert.ok(workspaceId.length > 0)
  assert.ok(sessionId.length > 0)

  const repositories = await dsh.rpc<RepositoriesResult>('repositories', { sessionId })
  assert.equal(repositories.status, 200)
  assert.equal(repositories.body.ok, true)
  if (!repositories.body.ok) assert.fail('repositories RPC failed')
  assert.equal(repositories.body.value.sessionDirectory, canonicalRepoDir)
  const discovered = repositories.body.value.repositories.find(
    (candidate) => candidate.root === canonicalRepoDir,
  )
  assert.ok(discovered, 'repositories RPC discovers the temporary repository')
  assert.equal(discovered.containsSession, true)
  assert.equal(discovered.kind, 'repository')
  assert.equal(discovered.name, basename(gitRepo.dir))

  const status = await dsh.rpc<StatusResult>('status', {
    sessionId,
    repoId: discovered.repoId,
  })
  assert.equal(status.status, 200)
  assert.equal(status.body.ok, true)
  if (!status.body.ok) assert.fail('status RPC failed')
  assert.equal(status.body.value.repo.root, canonicalRepoDir)
  assert.equal(status.body.value.repo.branch, 'main')
  assert.equal(status.body.value.repo.headOid, commit)
  const changed = status.body.value.files.find((file) => file.path === 'notes.txt')
  assert.ok(changed, 'status lists the unstaged file')
  assert.equal(changed.untracked, true)

  // Trust fence: the plugin route refuses a missing trust header and the Host
  // refuses anonymous requests. Cross-origin and cross-site requests also fail.
  const untrusted = await dsh.raw('/api/dsh-git-sidepanel/health', { trust: false })
  assert.equal(untrusted.status, 403)
  assert.deepEqual(await untrusted.json(), {
    ok: false,
    error: { code: 'forbidden', message: 'Request refused.' },
  })
  const untrustedRpc = await dsh.raw('/api/dsh-git-sidepanel/rpc', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ op: 'repositories', sessionId }),
    trust: false,
  })
  assert.equal(untrustedRpc.status, 403)
  const crossOrigin = await dsh.raw('/api/dsh-git-sidepanel/health', {
    origin: 'http://127.0.0.1:1',
  })
  assert.equal(crossOrigin.status, 403)
  const crossSite = await dsh.raw('/api/dsh-git-sidepanel/health', {
    headers: { 'sec-fetch-site': 'cross-site' },
  })
  assert.equal(crossSite.status, 403)
  const anonymousHealth = await dsh.raw('/api/dsh-git-sidepanel/health', { cookie: false })
  assert.equal(anonymousHealth.status, 401)
  const anonymousPage = await dsh.raw('/', { cookie: false, trust: false })
  assert.equal(anonymousPage.status, 401)

  // Cleanup: the instance stops, its run directory disappears and its process
  // exits. The `test.afterAll()` hook repeats cleanup idempotently on failure paths.
  await gitRepo.dispose()
  assert.equal(existsSync(gitRepo.dir), false, 'temporary repository removed')
  await dsh.stop()
  if (process.env.DSH_TEST_KEEP !== '1') {
    assert.equal(existsSync(dsh.runDir), false, 'run directory removed on stop')
  }
  assert.equal(isProcessAlive(dsh.pid), false, 'DSH process exited')
})
