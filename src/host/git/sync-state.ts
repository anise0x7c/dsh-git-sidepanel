/**
 * Lightweight repository row state: adaptive Sync/Publish action and upstream
 * divergence for the Repositories partition.
 *
 * One `for-each-ref` reads only local branch tips and their tracking metadata
 * instead of scanning the whole working tree; only a branch without an
 * upstream asks `git remote` for the configured remote names. Results are
 * cached for a short TTL and invalidated when the repository's HEAD, config or
 * relevant refs change on disk (including changes made outside the plugin) or
 * when a write operation names the repository.
 */
import { lstat, readFile, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { RepositorySyncState } from '../../shared/git.ts'
import { gitFailure, runGit } from './exec.ts'

/** How long one sync-state answer is reused before the repository is re-read. */
export const SYNC_STATE_TTL_MS = 5_000

/** Branch metadata read by one `git for-each-ref` call. */
const BRANCH_FORMAT =
  '%(HEAD)%00%(refname)%00%(upstream)%00%(upstream:remotename)%00%(upstream:track)'

/** Optional cache and clock overrides, used by tests. */
export interface SyncStateOptions {
  /** Cache lifetime in milliseconds. */
  readonly ttlMs?: number
  /** Current time source; defaults to `Date.now`. */
  readonly now?: () => number
}

/** Git metadata directories of one repository. */
interface MetadataDirs {
  readonly gitDir: string
  readonly commonDir: string
}

/** One parsed local branch and its upstream metadata. */
interface BranchRecord {
  readonly current: boolean
  readonly refName: string
  readonly upstream: string
  readonly upstreamRemote: string
  readonly track: string
}

/** Uncached answer plus the dependency information needed to cache it. */
interface RawSyncRead {
  readonly state: RepositorySyncState
  readonly dirs: MetadataDirs | null
  readonly currentRef: string | null
  readonly upstreamRef: string | null
}

/** One cached sync-state answer with its on-disk fingerprint. */
interface CachedSyncState {
  readonly state: RepositorySyncState
  readonly dependencies: readonly string[]
  readonly signature: string
  readonly expiresAt: number
}

const cache = new Map<string, CachedSyncState>()
const pending = new Map<string, Promise<RawSyncRead>>()

/**
 * Drop one repository's cached row state after a relevant write.
 * @param root - canonical repository root.
 */
export function invalidateSyncState(root: string): void {
  cache.delete(root)
}

/** Drop every cached row state; used when a plugin instance is disposed in tests. */
export function clearSyncStateCache(): void {
  cache.clear()
}

/**
 * Parse `git for-each-ref` branch lines written with {@link BRANCH_FORMAT}.
 * @param stdout - NUL-separated fields, one branch per line.
 * @returns local branch records in Git's ref order.
 */
export function parseBranchRecords(stdout: string): BranchRecord[] {
  const records: BranchRecord[] = []
  for (const line of stdout.split('\n')) {
    if (line === '') continue
    const fields = line.split('\0')
    if (fields.length < 5) continue
    const [head = '', refName = '', upstream = '', upstreamRemote = '', track = ''] = fields
    if (!refName.startsWith('refs/heads/')) continue
    records.push({
      current: head === '*',
      refName,
      upstream,
      upstreamRemote,
      track,
    })
  }
  return records
}

/**
 * Read the configured remote names only.
 * @param root - canonical repository root.
 * @returns true when at least one remote is configured.
 */
async function hasRemote(root: string): Promise<boolean> {
  const result = await runGit(root, ['remote'])
  if (!result.ok) throw gitFailure(result, 'remote')
  return result.stdout.split('\n').some((line) => line.trim() !== '')
}

/**
 * Parse one upstream track field into ahead and behind counts.
 * @param track - `%(upstream:track)` value such as `[ahead 1, behind 2]`.
 * @returns non-negative counts; `[gone]` and equal tips yield zeros.
 */
function parseTrack(track: string): { ahead: number; behind: number } {
  const ahead = /ahead (\d+)/.exec(track)?.[1]
  const behind = /behind (\d+)/.exec(track)?.[1]
  return {
    ahead: ahead === undefined ? 0 : Number(ahead),
    behind: behind === undefined ? 0 : Number(behind),
  }
}

/**
 * Resolve the repository's Git metadata directories without running Git.
 * @param root - canonical repository root.
 * @returns absolute Git directories, or null when they cannot be read.
 */
async function metadataDirsOf(root: string): Promise<MetadataDirs | null> {
  const dotGit = join(root, '.git')
  try {
    const info = await lstat(dotGit)
    if (info.isDirectory()) return { gitDir: dotGit, commonDir: dotGit }
    if (!info.isFile()) return null
    const text = await readFile(dotGit, 'utf8')
    const match = /^gitdir:\s*(.+?)\s*$/m.exec(text)
    if (match?.[1] === undefined) return null
    const gitDir = resolve(root, match[1])
    let commonDir = gitDir
    try {
      const commonText = await readFile(join(gitDir, 'commondir'), 'utf8')
      const line = commonText.trim().split('\n')[0]?.trim() ?? ''
      if (line !== '') commonDir = resolve(gitDir, line)
    } catch {
      // A submodule has no commondir file; its Git directory is its own.
    }
    return { gitDir, commonDir }
  } catch {
    return null
  }
}

/**
 * Read the ref HEAD points at through its symbolic reference, if any.
 * @param dirs - Git metadata directories.
 * @returns full ref name such as `refs/heads/main`, or null for a detached HEAD.
 */
async function headRefOf(dirs: MetadataDirs | null): Promise<string | null> {
  if (dirs === null) return null
  try {
    const text = await readFile(join(dirs.gitDir, 'HEAD'), 'utf8')
    const match = /^ref:\s*(.+?)\s*$/m.exec(text)
    return match?.[1] ?? null
  } catch {
    return null
  }
}

/**
 * Read one repository's row state without consulting the cache.
 * @param root - canonical repository root.
 * @returns state and the metadata that determines it.
 */
async function readRawSyncState(root: string): Promise<RawSyncRead> {
  const result = await runGit(root, ['for-each-ref', `--format=${BRANCH_FORMAT}`, 'refs/heads'])
  if (!result.ok) throw gitFailure(result, 'for-each-ref')
  const dirs = await metadataDirsOf(root)
  const branches = parseBranchRecords(result.stdout)
  const current = branches.find((branch) => branch.current)
  if (current === undefined) {
    // Detached HEAD and an unborn branch both have no usable row action.
    return {
      state: { action: 'none', ahead: 0, behind: 0 },
      dirs,
      currentRef: await headRefOf(dirs),
      upstreamRef: null,
    }
  }
  if (current.upstream === '') {
    const action = (await hasRemote(root)) ? 'publish' : 'none'
    return {
      state: { action, ahead: 0, behind: 0 },
      dirs,
      currentRef: current.refName,
      upstreamRef: null,
    }
  }
  // An upstream that names a local branch (`.`) or no remote is not a usable
  // remote action, even if the repository has other remotes configured.
  const usableRemote = current.upstreamRemote !== '' && current.upstreamRemote !== '.'
  if (!usableRemote) {
    return {
      state: { action: 'none', ahead: 0, behind: 0 },
      dirs,
      currentRef: current.refName,
      upstreamRef: current.upstream,
    }
  }
  const counts = parseTrack(current.track)
  return {
    state: { action: 'sync', ahead: counts.ahead, behind: counts.behind },
    dirs,
    currentRef: current.refName,
    upstreamRef: current.upstream,
  }
}

/**
 * Turn one ref name into its loose-ref path below the common Git directory.
 * @param dirs - Git metadata directories.
 * @param refName - full spelling such as `refs/heads/main`.
 * @returns absolute path, or null when the spelling is not a safe ref path.
 */
function refPathOf(dirs: MetadataDirs, refName: string): string | null {
  if (!refName.startsWith('refs/')) return null
  const parts = refName.split('/')
  if (parts.some((part) => part === '' || part === '.' || part === '..')) return null
  return join(dirs.commonDir, ...parts)
}

/**
 * Files and refs whose on-disk fingerprint must stay unchanged for a cached
 * answer to remain valid.
 * @param raw - uncached answer.
 * @returns unique absolute paths to inspect.
 */
function dependenciesOf(raw: RawSyncRead): string[] {
  const { dirs } = raw
  if (dirs === null) return []
  const paths = new Set<string>([
    join(dirs.gitDir, 'HEAD'),
    join(dirs.commonDir, 'config'),
    join(dirs.commonDir, 'packed-refs'),
  ])
  if (raw.currentRef !== null) {
    const path = refPathOf(dirs, raw.currentRef)
    if (path !== null) paths.add(path)
  }
  if (raw.upstreamRef !== null) {
    const path = refPathOf(dirs, raw.upstreamRef)
    if (path !== null) paths.add(path)
  }
  return [...paths]
}

/**
 * Fingerprint a set of paths using inode, size and nanosecond timestamps.
 * @param paths - paths to inspect; missing paths are part of the fingerprint too.
 * @returns stable fingerprint string.
 */
async function fingerprint(paths: readonly string[]): Promise<string> {
  const parts: string[] = []
  for (const path of paths) {
    try {
      const info = await stat(path, { bigint: true })
      parts.push(`${path}\0${info.ino}\0${info.size}\0${info.mtimeNs}\0${info.ctimeNs}`)
    } catch {
      parts.push(`${path}\0missing`)
    }
  }
  return parts.join('\n')
}

/**
 * Read the adaptive row action and upstream divergence of one repository.
 *
 * The answer is reused for a short TTL while the metadata fingerprint is
 * unchanged; any external branch, upstream or remote change invalidates it on
 * the next read. A concurrent read of the same root shares one Git probe.
 * @param root - canonical repository root.
 * @param options - cache lifetime and clock overrides.
 * @returns the row's action and ahead/behind counts.
 */
export async function readSyncState(
  root: string,
  options: SyncStateOptions = {},
): Promise<RepositorySyncState> {
  const ttlMs = options.ttlMs ?? SYNC_STATE_TTL_MS
  const now = options.now ?? Date.now
  const cached = cache.get(root)
  if (cached !== undefined && now() < cached.expiresAt) {
    const signature = await fingerprint(cached.dependencies)
    if (signature === cached.signature) return cached.state
    cache.delete(root)
  }
  let reading = pending.get(root)
  if (reading === undefined) {
    reading = readRawSyncState(root)
    pending.set(root, reading)
    const settle = (): void => {
      if (pending.get(root) === reading) pending.delete(root)
    }
    reading.then(settle, settle)
  }
  const raw = await reading
  const dependencies = dependenciesOf(raw)
  if (dependencies.length > 0) {
    cache.set(root, {
      state: raw.state,
      dependencies,
      signature: await fingerprint(dependencies),
      expiresAt: now() + ttlMs,
    })
  }
  return raw.state
}
