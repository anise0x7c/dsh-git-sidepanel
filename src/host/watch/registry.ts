/**
 * One filesystem watcher per repository the panel uses, shared by every panel
 * that reads that repository and released with the last of them.
 *
 * The host half runs Git and watches the repository; the browser half cannot.
 * This registry turns filesystem events into two monotonic counters — working
 * tree/index and references — that the browser reads through the guarded RPC.
 * A burst of events is coalesced with a short debounce so one checkout produces
 * one update instead of one per rewritten file.
 * Work-tree directories are chosen with Git's own ignore rules: a directory
 * whose untracked contents Git ignores and that holds no tracked files is not
 * entered, while non-ignored directories and directories with tracked files
 * are watched directory by directory under the directory bound.
 * A small set of common generated and dependency directory names is also
 * skipped as a budget safety net even when a repository's ignore rules do not
 * cover them.
 *
 * Watchers are lazy: nothing is watched until a panel subscribes, the watchers
 * are shared, and a subscription that stops polling expires so a crashed tab
 * cannot keep the Host watching forever. A watcher that cannot start (or dies)
 * reports `watching: false`, which tells the panel to fall back to its periodic
 * status check; the fallback itself is silent in the panel, so every failed
 * open, every watcher error and a Git directory that cannot be resolved also
 * write one warning with the failure code and no repository path. A failed open
 * and a missing Git directory happen inside the request, so they reach the
 * Session's Git channel; a watcher error arrives from the filesystem callback
 * after that request finished, so it is recorded in the plugin channel of each
 * Session currently subscribed to that repository. A failure that cannot be
 * tied to a subscribed Session is dropped rather than exposed anonymously.
 * Once watching is unavailable for a repository, its current subscriptions
 * stay on that fallback and later polls report `watching: false` without
 * repeating discovery, watcher setup or the same warning; releasing the last
 * subscription lets a later one try again.
 * Subscriptions are keyed by Session label and panel identity: that key keeps
 * one panel's release or watcher error from touching another label's
 * subscription, but it is not caller authentication behind the route fence.
 */
import { type Dirent, watch as fsWatch, lstatSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { sanitizeFailureText } from '../../shared/failure-text.ts'
import type { WatchState } from '../../shared/git.ts'
import { type GitDirectories, readGitDirectories, readIgnoredDirectories } from '../git/exec.ts'
import { logInfo, logPluginWarning, logWarning, runWithOutputSession } from '../output.ts'
import { classifyGitDirectoryEntry, classifyWorktreeEntry, type WatchChange } from './classify.ts'

/** Quiet period before a burst of filesystem events becomes one update. */
export const WATCH_DEBOUNCE_MS = 600

/** Time after the last poll at which a panel's subscription lapses. */
export const WATCH_IDLE_MS = 15_000

/**
 * Directory names the working-tree watcher never enters. `.git` is handled by
 * the metadata watchers; the remaining generated, dependency and cache names
 * keep a budget safety net for repositories whose ignore rules are absent or
 * incomplete.
 */
export const WATCH_EXCLUDED_DIRECTORIES: ReadonlySet<string> = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'target',
  'out',
  'coverage',
  '.next',
  '.nuxt',
  '.svelte-kit',
  '.turbo',
  '.cache',
  '.temp',
  '.parcel-cache',
  '.venv',
  'venv',
  '__pycache__',
])

/** Largest number of working-tree directories one watcher setup opens. */
export const WATCH_MAX_DIRECTORIES = 256

/** Deepest working-tree directory level one watcher setup follows. */
export const WATCH_MAX_DEPTH = 16

/** Optional timings, overridable so tests do not wait for the real values. */
export interface WatchTimings {
  /** Quiet period before a burst becomes one update. */
  readonly debounceMs?: number
  /** Time after the last poll at which a subscription lapses. */
  readonly idleMs?: number
  /** Maximum working-tree directories one watcher setup opens. */
  readonly maxDirectories?: number
  /** Maximum working-tree directory depth one watcher setup follows. */
  readonly maxDepth?: number
}

/** Minimal filesystem watcher handle owned by the registry. */
export interface WatcherHandle {
  /** Close the watcher, ignoring an already-closed one. */
  close(): void
  /** Listen for watcher failures. */
  on(event: 'error', listener: (error: unknown) => void): unknown
}

/**
 * Render a watcher failure for one log line without absolute paths.
 * @param error - thrown or emitted value.
 * @param sensitivePaths - absolute paths to replace with a placeholder.
 * @returns a bounded `code: message` line.
 */
function failureDetail(error: unknown, sensitivePaths: readonly string[] = []): string {
  let line: string
  if (error instanceof Error) {
    const code = (error as { code?: unknown }).code
    line =
      typeof code === 'string' && !error.message.startsWith(`${code}: `)
        ? `${code}: ${error.message}`
        : error.message
  } else {
    line = String(error)
  }
  // Filesystem errors often quote an absolute path in their message; replace
  // the known sensitive paths before generic path redaction clips the line.
  return sanitizeFailureText(line, { sensitivePaths })
}

/**
 * Read one directory's immediate subdirectories the worktree watcher may
 * descend into. Symbolic links and the hardcoded excluded directory names are
 * skipped; the caller also filters directories Git ignores, and an unreadable
 * directory simply contributes no children.
 * @param directory - absolute directory to inspect.
 * @returns child directory names in a stable order.
 */
function childDirectoryNames(directory: string): string[] {
  let entries: Dirent[]
  try {
    entries = readdirSync(directory, { withFileTypes: true })
  } catch {
    return []
  }
  return entries
    .filter((entry) => entry.isDirectory() && !WATCH_EXCLUDED_DIRECTORIES.has(entry.name))
    .map((entry) => entry.name)
    .sort((left, right) => (left < right ? -1 : left > right ? 1 : 0))
}

/**
 * Optional discovery and watcher injection.
 *
 * Tests use it to hold repository discovery open and to make watcher lifetime
 * observable; the defaults run the real Git lookup and `fs.watch`.
 */
export interface WatchRegistryDeps {
  /** Resolve a repository's work-tree and common Git metadata directories. */
  readonly readGitDirectories?: (root: string) => Promise<GitDirectories | null>
  /** Read the work-tree directories Git reports as ignored under a root. */
  readonly readIgnoredDirectories?: (
    root: string,
    within?: string,
  ) => Promise<ReadonlySet<string> | null>
  /** Start one filesystem watcher. */
  readonly watch?: (
    path: string,
    options: { recursive: boolean; persistent: boolean },
    listener: (event: string, filename: string | null) => void,
  ) => WatcherHandle
}

/** Result for a directory that is not a repository or cannot be watched. */
function idleState(): WatchState {
  return { watching: false, worktree: 0, references: 0 }
}

/** One panel's subscription to a repository. */
interface PanelSubscription {
  /** Repository root the panel subscribed to. */
  readonly root: string
  /** Session label the subscription is keyed by. */
  readonly sessionId: string
  /** Host-assigned repository identity the subscription was opened for. */
  readonly target: string
  /** Last time the panel polled. */
  seenAt: number
}

/** Latest watch intent of one Session panel, checked by stale async work. */
interface PendingWatch {
  /** Identity of the newest request. */
  readonly token: object
  /** Subscription target that request names. */
  readonly target: string
}

/** One watched repository and its change counters. */
interface WatchedRepository {
  /** Absolute repository root. */
  readonly root: string
  /** Open filesystem watchers. */
  watchers: WatcherHandle[]
  /** Panel ids currently subscribed. */
  panels: Set<string>
  /** Working tree/index counter. */
  worktree: number
  /** `HEAD`/reference counter. */
  references: number
  /** Whether a working-tree change is waiting for the debounce to finish. */
  pendingWorktree: boolean
  /** Whether a reference change is waiting for the debounce to finish. */
  pendingReferences: boolean
  /** Debounce timer, or null when nothing is pending. */
  flushTimer: ReturnType<typeof setTimeout> | null
  /** Subscription-expiry timer, or null when nothing is scheduled. */
  expiryTimer: ReturnType<typeof setTimeout> | null
  /** Whether the watchers were closed. */
  closed: boolean
  /** Whether the watchers are still usable; false after a budget stop. */
  active: boolean
}

/** The watch registry the RPC dispatcher borrows. */
export interface RepositoryWatchRegistry {
  /**
   * Subscribe one panel to a resolved repository root, or refresh an existing
   * subscription and report the current counters.
   * @param root - resolved repository root.
   * @param panel - panel identity used for the subscription.
   * @param sessionId - Session label the subscription is keyed by.
   * @param target - Host-assigned repository identity the panel watches.
   * @returns the repository's counters, or an idle state when it is not watched.
   */
  watch(root: string, panel: string, sessionId: string, target: string): Promise<WatchState>
  /**
   * Remove one Session panel's subscription when its target still matches the
   * named target, releasing the repository when it was the last one. Unknown,
   * foreign or stale targets are ignored.
   * @param sessionId - Session label whose panel subscription to remove.
   * @param panel - panel identity.
   * @param target - subscription target the release names, when present.
   */
  unwatch(sessionId: string, panel: string, target?: string): void
  /** Close every watcher and timer; the registry cannot be used afterwards. */
  dispose(): void
}

/**
 * Create the watch registry. It owns only filesystem watchers and timers; Git
 * reads happen elsewhere, on demand, when the browser sees a counter move.
 * @param timings - debounce and subscription-lifetime overrides.
 * @param deps - optional discovery and watcher injection for tests.
 * @returns the registry.
 */
export function createRepositoryWatchRegistry(
  timings: WatchTimings = {},
  deps: WatchRegistryDeps = {},
): RepositoryWatchRegistry {
  const debounceMs = timings.debounceMs ?? WATCH_DEBOUNCE_MS
  const idleMs = timings.idleMs ?? WATCH_IDLE_MS
  const maxDirectories = timings.maxDirectories ?? WATCH_MAX_DIRECTORIES
  const maxDepth = timings.maxDepth ?? WATCH_MAX_DEPTH
  const readGitDirs = deps.readGitDirectories ?? readGitDirectories
  const readIgnoredDirs = deps.readIgnoredDirectories ?? readIgnoredDirectories
  const startWatch: NonNullable<WatchRegistryDeps['watch']> =
    deps.watch ??
    ((path, options, listener) => {
      const watcher = fsWatch(path, options, (event, filename) =>
        listener(event, typeof filename === 'string' ? filename : null),
      )
      return {
        close: () => watcher.close(),
        on: (event, onError) => watcher.on(event, onError),
      }
    })
  const repositories = new Map<string, WatchedRepository>()
  // Subscriptions are keyed by Session and panel together, so two Sessions
  // that happen to use the same panel identity never share or release each
  // other's subscription.
  const subscriptions = new Map<string, PanelSubscription>()
  /** Latest watch intent per Session panel; stale async work checks it. */
  const panelTokens = new Map<string, PendingWatch>()
  let disposed = false
  const now = (): number => Date.now()

  /**
   * Combine one Session and panel identity into a map key.
   * @param sessionId - Session label the subscription is keyed by.
   * @param panel - panel identity.
   * @returns collision-free subscription key.
   */
  function subscriptionKey(sessionId: string, panel: string): string {
    return JSON.stringify([sessionId, panel])
  }

  /**
   * Sessions currently subscribed to one repository.
   * @param repo - repository record.
   * @returns unique Session identities in subscription order.
   */
  function subscribedSessions(repo: WatchedRepository): string[] {
    const sessions = new Set<string>()
    for (const key of repo.panels) {
      const subscription = subscriptions.get(key)
      if (subscription !== undefined) sessions.add(subscription.sessionId)
    }
    return [...sessions]
  }

  /**
   * Stop a repository's watchers after a runtime budget stop while keeping the
   * repository record and its subscriptions so the panel sees `watching:false`
   * and falls back to polling without repeated setup churn.
   * @param repo - repository record.
   * @param label - path-free watcher name for the warning.
   */
  function degrade(repo: WatchedRepository, label: string): void {
    if (repo.closed || !repo.active) return
    repo.active = false
    stopWatchers(repo)
    const message = `Repository watcher stopped (${label}); live updates fall back to the periodic check`
    for (const sessionId of subscribedSessions(repo)) {
      logPluginWarning('watch', message, sessionId)
    }
  }

  /**
   * Open the watchers of one repository. The working tree is watched directory
   * by directory, skipping the Git directory and directories Git reports as
   * ignored without tracked contents, with a bounded directory budget; a
   * linked worktree also watches its own Git directory, the common Git
   * directory's metadata and both refs trees. When the working tree exceeds
   * the budget, setup rejects instead of exhausting inotify watches and the
   * panel falls back to polling.
   * @param repo - repository record.
   * @param directories - absolute work-tree and common Git directories.
   * @param ignoredDirectories - repository-relative ignored directory paths.
   * @returns true when the working-tree and metadata watchers started.
   */
  function open(
    repo: WatchedRepository,
    directories: GitDirectories,
    ignoredDirectories: ReadonlySet<string>,
  ): boolean {
    const { gitDir, commonDir } = directories
    const commonRefs = join(commonDir, 'refs')
    const ownRefs = join(gitDir, 'refs')
    const sensitivePaths = [...new Set([repo.root, gitDir, commonDir, commonRefs, ownRefs])]
    const watchedWorktreeDirs = new Set<string>()
    const skippedDirectories = new Set(ignoredDirectories)
    const checkingDirectories = new Set<string>()
    let worktreeDirectoryCount = 0
    let budgetExceeded = false
    repo.watchers = []
    const relativeDirectory = (absolute: string): string =>
      relative(repo.root, absolute).split(sep).join('/')
    // An emitted error stops the watchers but keeps the repository record and
    // its subscriptions, so polls report the fallback without retrying setup
    // on every tick. The error itself is recorded per subscribed Session.
    const fail = (): void => {
      if (repo.closed || !repo.active) return
      repo.active = false
      stopWatchers(repo)
    }
    const reportError = (label: string, error: unknown): void => {
      const message = `Repository watcher failed (${label}): ${failureDetail(error, sensitivePaths)}`
      for (const sessionId of subscribedSessions(repo)) {
        logPluginWarning('watch', message, sessionId)
      }
    }
    const addWatcher = (
      path: string,
      label: string,
      recursive: boolean,
      onEvent: (filename: string | null) => void,
      required: boolean,
    ): boolean => {
      if (repo.closed || !repo.active) return false
      const watcher = openWatcher(
        path,
        label,
        recursive,
        onEvent,
        fail,
        (error) => reportError(label, error),
        sensitivePaths,
      )
      if (watcher === null) return !required
      if (repo.closed || !repo.active) {
        closeWatchers([watcher])
        return false
      }
      repo.watchers.push(watcher)
      return true
    }
    const metadataEvent = (filename: string | null): void => {
      onEntry(repo, classifyGitDirectoryEntry(filename))
    }
    const referencesEvent = (): void => {
      onEntry(repo, 'references')
    }
    const isGitEvent = (filename: string | null): boolean => {
      if (typeof filename !== 'string' || filename === '') return false
      const first = filename.split(/[\\/]/).find((segment) => segment !== '')
      return first === '.git'
    }
    const watchWorktreeDirectory = (directory: string, depth: number): boolean => {
      if (repo.closed || !repo.active) return false
      if (watchedWorktreeDirs.has(directory)) return true
      if (budgetExceeded) return false
      if (depth > maxDepth || worktreeDirectoryCount >= maxDirectories) {
        budgetExceeded = true
        return false
      }
      const onEvent = (filename: string | null): void => {
        if (repo.closed || !repo.active) return
        if (isGitEvent(filename)) return
        if (typeof filename === 'string' && filename !== '') {
          const first = filename.split(/[\\/]/).find((segment) => segment !== '')
          if (first !== undefined) {
            const child = join(directory, first)
            const relativeChild = relativeDirectory(child)
            let isDirectory = false
            try {
              isDirectory = lstatSync(child).isDirectory()
            } catch {
              isDirectory = false
            }
            if (
              isDirectory &&
              !WATCH_EXCLUDED_DIRECTORIES.has(first) &&
              !watchedWorktreeDirs.has(child) &&
              !skippedDirectories.has(relativeChild) &&
              !checkingDirectories.has(relativeChild)
            ) {
              // A non-excluded directory created after setup follows the
              // current Git ignore rules: a fully ignored directory stays
              // unwatched, and any other directory is attached with its
              // existing descendants once Git answers.
              checkingDirectories.add(relativeChild)
              void (async () => {
                let ignored: ReadonlySet<string> | null = null
                try {
                  ignored = await readIgnoredDirs(repo.root, `${relativeChild}/`)
                } catch {
                  ignored = null
                }
                checkingDirectories.delete(relativeChild)
                if (repo.closed || !repo.active) return
                if (ignored?.has(relativeChild) === true) {
                  skippedDirectories.add(relativeChild)
                  return
                }
                if (watchedWorktreeDirs.has(child)) return
                const attached = watchWorktreeDirectory(child, depth + 1)
                if (!attached && repo.active && !repo.closed) {
                  degrade(repo, budgetExceeded ? 'working tree directory limit' : 'working tree')
                }
              })()
            }
          }
        }
        onEntry(repo, classifyWorktreeEntry(filename))
      }
      const watcher = openWatcher(
        directory,
        'working tree',
        false,
        onEvent,
        fail,
        (error) => reportError('working tree', error),
        sensitivePaths,
      )
      if (watcher === null) return false
      if (repo.closed || !repo.active) {
        closeWatchers([watcher])
        return false
      }
      watchedWorktreeDirs.add(directory)
      worktreeDirectoryCount += 1
      repo.watchers.push(watcher)
      for (const name of childDirectoryNames(directory)) {
        const child = join(directory, name)
        if (skippedDirectories.has(relativeDirectory(child))) continue
        if (!watchWorktreeDirectory(child, depth + 1)) return false
      }
      return true
    }
    if (!watchWorktreeDirectory(repo.root, 0)) {
      if (budgetExceeded) {
        logWarning(
          'watch',
          'Repository watcher directory limit reached; live updates fall back to the periodic check',
        )
      }
      return false
    }
    if (!addWatcher(gitDir, 'Git metadata', false, metadataEvent, true)) return false
    if (
      commonDir !== gitDir &&
      !addWatcher(commonDir, 'common Git metadata', false, metadataEvent, true)
    ) {
      return false
    }
    // The refs tree is separate from the metadata directory: branch updates
    // live below it and would otherwise not reach the non-recursive watcher.
    // It is optional, because a repository without a loose-ref directory still
    // writes `packed-refs`, which the metadata watcher covers.
    addWatcher(commonRefs, 'references', true, referencesEvent, false)
    if (ownRefs !== commonRefs) {
      addWatcher(ownRefs, 'worktree references', true, referencesEvent, false)
    }
    return true
  }

  /**
   * Start one watcher, treating "cannot watch" as an unavailable watcher.
   * @param path - directory to watch.
   * @param label - path-free watcher name for log lines.
   * @param recursive - whether to watch the tree below it.
   * @param onEvent - classification callback.
   * @param onFailure - watcher error callback.
   * @param onError - receives the emitted error before teardown.
   * @param sensitivePaths - absolute paths to hide in failure text.
   * @returns the watcher, or null when it could not start.
   */
  function openWatcher(
    path: string,
    label: string,
    recursive: boolean,
    onEvent: (filename: string | null) => void,
    onFailure: () => void,
    onError: (error: unknown) => void,
    sensitivePaths: readonly string[],
  ): WatcherHandle | null {
    try {
      const watcher = startWatch(path, { recursive, persistent: false }, (_event, filename) => {
        onEvent(filename)
      })
      watcher.on('error', (error: unknown) => {
        // The event arrives from the fs callback, outside any request's output
        // scope, so it is bound to the repository's subscribed Sessions.
        onError(error)
        onFailure()
      })
      return watcher
    } catch (error) {
      logWarning('watch', `Could not watch ${label}: ${failureDetail(error, sensitivePaths)}`)
      return null
    }
  }

  /**
   * Close a list of watchers, ignoring watchers that are already gone.
   * @param watchers - watchers to close.
   */
  function closeWatchers(watchers: readonly WatcherHandle[]): void {
    for (const watcher of watchers) {
      try {
        watcher.close()
      } catch {
        // Closing an already-closed watcher is not a failure.
      }
    }
  }

  /**
   * Close a repository's watchers and clear its pending change timers while
   * keeping the record and its subscriptions on the fallback state.
   * @param repo - repository record.
   */
  function stopWatchers(repo: WatchedRepository): void {
    if (repo.flushTimer !== null) clearTimeout(repo.flushTimer)
    repo.flushTimer = null
    repo.pendingWorktree = false
    repo.pendingReferences = false
    const watchers = repo.watchers
    repo.watchers = []
    closeWatchers(watchers)
  }

  /**
   * Record one event and restart the debounce window.
   * @param repo - repository that changed.
   * @param change - classification of the event.
   */
  function onEntry(repo: WatchedRepository, change: WatchChange): void {
    if (repo.closed || !repo.active || change === 'ignore') return
    if (change === 'worktree') repo.pendingWorktree = true
    else repo.pendingReferences = true
    if (repo.flushTimer !== null) clearTimeout(repo.flushTimer)
    repo.flushTimer = setTimeout(() => {
      repo.flushTimer = null
      if (repo.closed) return
      if (repo.pendingWorktree) repo.worktree += 1
      if (repo.pendingReferences) repo.references += 1
      repo.pendingWorktree = false
      repo.pendingReferences = false
    }, debounceMs)
    repo.flushTimer.unref?.()
  }

  /**
   * Read one repository's counters.
   * @param repo - repository record.
   * @returns wire value.
   */
  function stateOf(repo: WatchedRepository): WatchState {
    return {
      watching: !repo.closed && repo.active,
      worktree: repo.worktree,
      references: repo.references,
    }
  }

  /**
   * Release every subscription of one repository and close its watchers.
   * @param repo - repository record.
   */
  function closeRepository(repo: WatchedRepository): void {
    if (repo.closed) return
    repo.closed = true
    repo.active = false
    if (repo.flushTimer !== null) clearTimeout(repo.flushTimer)
    if (repo.expiryTimer !== null) clearTimeout(repo.expiryTimer)
    repo.flushTimer = null
    repo.expiryTimer = null
    closeWatchers(repo.watchers)
    repo.watchers = []
    for (const key of repo.panels) subscriptions.delete(key)
    repo.panels.clear()
    if (repositories.get(repo.root) === repo) repositories.delete(repo.root)
  }

  /**
   * Schedule the next subscription expiration of one repository.
   * @param repo - repository record.
   */
  function scheduleExpiry(repo: WatchedRepository): void {
    if (repo.closed) return
    if (repo.expiryTimer !== null) clearTimeout(repo.expiryTimer)
    repo.expiryTimer = null
    if (repo.panels.size === 0) {
      closeRepository(repo)
      return
    }
    let earliest = Number.POSITIVE_INFINITY
    for (const key of repo.panels) {
      const subscription = subscriptions.get(key)
      if (subscription !== undefined) {
        earliest = Math.min(earliest, subscription.seenAt + idleMs)
      }
    }
    if (!Number.isFinite(earliest)) {
      closeRepository(repo)
      return
    }
    repo.expiryTimer = setTimeout(
      () => {
        repo.expiryTimer = null
        expire(repo)
      },
      Math.max(0, earliest - now()),
    )
    repo.expiryTimer.unref?.()
  }

  /**
   * Drop the subscriptions that stopped polling since the last deadline.
   * @param repo - repository record.
   */
  function expire(repo: WatchedRepository): void {
    if (repo.closed) return
    const deadline = now() - idleMs
    for (const key of [...repo.panels]) {
      const subscription = subscriptions.get(key)
      if (subscription === undefined || subscription.seenAt <= deadline) {
        subscriptions.delete(key)
        repo.panels.delete(key)
      }
    }
    if (repo.panels.size === 0) closeRepository(repo)
    else scheduleExpiry(repo)
  }

  /**
   * Remove one panel's subscription and release the repository if it was last.
   * @param key - combined Session and panel key.
   */
  function detach(key: string): void {
    const subscription = subscriptions.get(key)
    if (subscription === undefined) return
    subscriptions.delete(key)
    const repo = repositories.get(subscription.root)
    if (repo === undefined) return
    repo.panels.delete(key)
    if (repo.panels.size === 0) closeRepository(repo)
    else scheduleExpiry(repo)
  }

  /**
   * Find or open the watched repository for one root.
   * @param root - repository root.
   * @param directories - absolute work-tree and common Git directories.
   * @param ignoredDirectories - repository-relative ignored directory paths.
   * @returns repository record, inactive when watching is unavailable.
   */
  function obtain(
    root: string,
    directories: GitDirectories | null,
    ignoredDirectories: ReadonlySet<string>,
  ): WatchedRepository {
    const existing = repositories.get(root)
    if (existing !== undefined && !existing.closed) return existing
    const repo: WatchedRepository = {
      root,
      watchers: [],
      panels: new Set(),
      worktree: 0,
      references: 0,
      pendingWorktree: false,
      pendingReferences: false,
      flushTimer: null,
      expiryTimer: null,
      closed: false,
      active: directories !== null,
    }
    if (directories !== null && open(repo, directories, ignoredDirectories)) {
      repositories.set(root, repo)
      return repo
    }
    // Remember a repository that cannot be watched (missing metadata, a
    // watcher that cannot start, or an exceeded directory budget) so its
    // subscription keeps reporting the fallback without repeating discovery
    // and setup on every poll. Releasing the last subscription forgets it.
    repo.active = false
    stopWatchers(repo)
    repositories.set(root, repo)
    return repo
  }

  /**
   * Subscribe one panel inside its Session's output scope, so setup notes and
   * failures are bound even when the registry is used directly.
   * @param root - resolved repository root.
   * @param panel - panel identity used for the subscription.
   * @param sessionId - Session label the subscription is keyed by.
   * @param target - Host-assigned repository identity the panel watches.
   * @returns the repository's counters, or an idle state when it is not watched.
   */
  async function watchSession(
    root: string,
    panel: string,
    sessionId: string,
    target: string,
  ): Promise<WatchState> {
    if (disposed) return idleState()
    const key = subscriptionKey(sessionId, panel)
    const token: object = {}
    panelTokens.set(key, { token, target })
    const isCurrent = (): boolean => panelTokens.get(key)?.token === token
    try {
      // A normal poll refreshes the existing subscription without touching
      // repository discovery or watcher life. It also supersedes any older
      // in-flight request for the same panel.
      const known = subscriptions.get(key)
      if (
        known !== undefined &&
        known.root === root &&
        known.sessionId === sessionId &&
        known.target === target
      ) {
        const repo = repositories.get(known.root)
        if (repo !== undefined && !repo.closed) {
          known.seenAt = now()
          repo.panels.add(key)
          scheduleExpiry(repo)
          return stateOf(repo)
        }
      }
      logInfo('model', 'Initial repository scan started')
      logInfo('model', 'Opened repository')
      // Disposal and newer watch/unwatch calls win over every pending step.
      if (disposed || !isCurrent()) return idleState()
      const directories = await readGitDirs(root)
      if (disposed || !isCurrent()) return idleState()
      // Moving inside the same repository keeps its watchers alive.
      const existing = subscriptions.get(key)
      if (
        existing !== undefined &&
        existing.root === root &&
        existing.sessionId === sessionId &&
        existing.target === target
      ) {
        const repo = repositories.get(root)
        if (repo !== undefined && !repo.closed) {
          existing.seenAt = now()
          repo.panels.add(key)
          scheduleExpiry(repo)
          return stateOf(repo)
        }
      }
      let ignoredDirectories: ReadonlySet<string> = new Set()
      if (directories !== null) {
        const ignored = await readIgnoredDirs(root)
        if (disposed || !isCurrent()) return idleState()
        if (ignored === null) {
          logWarning(
            'watch',
            'Git ignore rules could not be read; watching the working tree without ignored-directory skips',
          )
        } else {
          ignoredDirectories = ignored
        }
      }
      // Only a current request may replace the old subscription; an obsolete
      // one returning idle must never detach the newer subscription.
      if (directories === null) {
        logWarning(
          'watch',
          'Git metadata directory could not be read for the repository; live updates fall back to the periodic check',
        )
      }
      detach(key)
      const repo = obtain(root, directories, ignoredDirectories)
      logInfo(
        'model',
        `Initial repository scan completed - repositories (${repo.active ? 1 : 0}), closed repositories (0)`,
      )
      subscriptions.set(key, { root, sessionId, target, seenAt: now() })
      repo.panels.add(key)
      scheduleExpiry(repo)
      return stateOf(repo)
    } finally {
      if (isCurrent()) panelTokens.delete(key)
    }
  }

  return {
    watch(root: string, panel: string, sessionId: string, target: string): Promise<WatchState> {
      return runWithOutputSession(sessionId, () => watchSession(root, panel, sessionId, target))
    },
    unwatch(sessionId: string, panel: string, target?: string): void {
      if (disposed || target === undefined) return
      const key = subscriptionKey(sessionId, panel)
      const pending = panelTokens.get(key)
      const subscription = subscriptions.get(key)
      // A release names the current subscription target. A late release for a
      // repository the panel already switched away from must not cancel a
      // newer pending watch or detach the newer subscription.
      const currentTarget = pending?.target ?? subscription?.target
      if (currentTarget === undefined || currentTarget !== target) return
      if (pending !== undefined) panelTokens.delete(key)
      detach(key)
    },
    dispose(): void {
      if (disposed) return
      disposed = true
      panelTokens.clear()
      for (const repo of [...repositories.values()]) closeRepository(repo)
      subscriptions.clear()
    },
  }
}
