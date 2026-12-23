/**
 * Git process execution and repository discovery.
 *
 * Every command runs with an explicit argument vector — never through a shell
 * — in a controlled, non-interactive environment: inherited `GIT_*` variables
 * are discarded before the plugin's own non-interactive values are set. Every
 * invocation also carries `--literal-pathspecs` and `-c core.fsmonitor=false`
 * before its subcommand, so a browser-supplied filename is never a Git pattern
 * and repository-configured fsmonitor commands never run. Normal user and
 * repository configuration is preserved, including local hooks, credential
 * helpers and transports (the local trust boundary). On POSIX each command
 * owns a process group so a timeout also stops hook descendants that keep its
 * pipes open. Every failed invocation carries a structured failure reason so
 * spawn failures, timeouts, output limits and ordinary exits stay distinct.
 */

import { AsyncLocalStorage } from 'node:async_hooks'
import { type ChildProcess, spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { redactSensitiveText, sanitizeFailureText } from '../../shared/failure-text.ts'
import { GitGraphError } from '../errors.ts'
import { logError, logInfo, logWarning } from '../output.ts'
import { currentRequestSignal } from '../request-signal.ts'

const DEFAULT_TIMEOUT_MS = 20_000
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024
/** Grace after SIGTERM before the whole process group is killed outright. */
const KILL_GRACE_MS = 500
/** Final wait after SIGKILL before answering even if a pipe is still held. */
const FORCE_SETTLE_MS = 250
/**
 * Global Git options passed before every subcommand.
 *
 * They are arguments rather than exported through the parent environment, so
 * only this bundle's invocations change behavior.
 */
const GLOBAL_GIT_OPTIONS = ['--literal-pathspecs', '-c', 'core.fsmonitor=false'] as const

/**
 * Build the controlled environment for one Git invocation.
 *
 * Inherited `GIT_*` variables are dropped case-insensitively so Git-specific
 * targeting and configuration-injection variables cannot carry over on any
 * platform. The user's normal Git configuration files remain available.
 * @param source - inherited process environment.
 * @returns environment for the Git child process.
 */
function gitEnvironment(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined || key.toUpperCase().startsWith('GIT_')) continue
    environment[key] = value
  }
  environment.GIT_TERMINAL_PROMPT = '0'
  environment.GIT_MERGE_AUTOEDIT = 'no'
  environment.GIT_OPTIONAL_LOCKS = '0'
  environment.GIT_PAGER = 'cat'
  environment.LC_ALL = 'C'
  environment.LANG = 'C'
  return environment
}

/**
 * Render one Git argument for the output channel, hiding the value of a commit
 * or tag message and credentials embedded in a remote URL.
 * @param args - Git arguments without the leading global option.
 * @returns one display line of arguments.
 */
function displayArguments(args: readonly string[]): string {
  const parts: string[] = []
  let hideNext = false
  for (const argument of args) {
    if (hideNext) {
      parts.push('<message>')
      hideNext = false
      continue
    }
    if (argument === '-m' || argument === '--message') {
      parts.push(argument)
      hideNext = true
      continue
    }
    parts.push(redactSensitiveText(argument.replace(/\s+/g, ' ')))
  }
  const line = parts.join(' ')
  return line.length > 500 ? `${line.slice(0, 497)}...` : line
}

/**
 * Write one finished invocation to the active Session's output channel.
 * @param cwd - repository working directory used to relativize known paths.
 * @param args - Git arguments.
 * @param result - finished invocation.
 * @param durationMs - wall-clock duration.
 */
function recordGitRun(
  cwd: string,
  args: readonly string[],
  result: GitResult,
  durationMs: number,
): void {
  const failure = result.failure
  const code =
    failure === 'exit' || failure === 'spawn'
      ? result.code === undefined
        ? ''
        : ` (${String(result.code)})`
      : failure === undefined
        ? ''
        : ` (${failure})`
  // Never log stdout: a failed read can carry repository content in it.
  const detail = sanitizeFailureText(result.stderr.trim().split('\n')[0]?.trim() ?? '', {
    root: cwd,
    maxLength: 300,
    maxLines: 1,
  })
  const message = `> git ${displayArguments(args)}${code} [${Math.max(0, durationMs)}ms]${
    detail === '' ? '' : `: ${detail}`
  }`
  if (result.ok) logInfo('git', message)
  else if (failure === 'exit' || failure === 'cancelled') logWarning('git', message)
  else logError('git', message)
}

/** Exit code Git reported, a spawn error code, or undefined on success. */
export type GitExitCode = number | string | undefined

/** Structured classification of why a Git invocation failed. */
export type GitFailureKind = 'spawn' | 'timeout' | 'output-limit' | 'cancelled' | 'exit'

/** One finished Git invocation. */
export interface GitResult {
  /** Whether the command exited zero. */
  ok: boolean
  /** Standard output. */
  stdout: string
  /** Standard error. */
  stderr: string
  /** Exit code or spawn error code; undefined on success or after a bound stop. */
  code: GitExitCode
  /** Whether the invocation was killed after its timeout. */
  timedOut: boolean
  /** Whether an AbortSignal cancelled the invocation. */
  cancelled?: boolean
  /** Structured failure reason; undefined on success. */
  failure: GitFailureKind | undefined
}

/** Optional overrides for one Git invocation. */
export interface GitRunOptions {
  /** Kill the command after this many milliseconds. */
  timeout?: number
  /** Cancel the command and its process group when this signal aborts. */
  signal?: AbortSignal
  /**
   * Stop the command and report an output-limit failure after this many bytes
   * on either output stream. Defaults to the Host bound; tests inject a small
   * bound so an oversized status read can be exercised without a huge fixture.
   */
  maxOutputBytes?: number
}

/**
 * Signal a command and every descendant in its process group.
 * @param child - running command.
 * @param signal - signal to send.
 */
function signalProcessGroup(child: ChildProcess, signal: NodeJS.Signals): void {
  const pid = child.pid
  if (pid === undefined) return
  if (process.platform === 'win32') {
    try {
      child.kill(signal)
    } catch {
      // The process already ended.
    }
    return
  }
  try {
    process.kill(-pid, signal)
  } catch (error) {
    // ESRCH means the whole group already ended; other failures fall back to
    // the direct child so a platform quirk cannot leave it running.
    if ((error as NodeJS.ErrnoException).code === 'ESRCH') return
    try {
      child.kill(signal)
    } catch {
      // The process already ended.
    }
  }
}

/**
 * Whether any process remains in a POSIX process group.
 * @param pid - process-group leader id.
 * @returns true while the group still has a member.
 */
function processGroupAlive(pid: number): boolean {
  try {
    process.kill(-pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH'
  }
}

/**
 * Run Git without a shell.
 * @param cwd - working directory.
 * @param args - Git arguments.
 * @param options - timeout override.
 * @returns the finished invocation.
 */
export function runGit(
  cwd: string,
  args: readonly string[],
  options: GitRunOptions = {},
): Promise<GitResult> {
  const startedAt = Date.now()
  const maxOutputBytes =
    typeof options.maxOutputBytes === 'number' &&
    Number.isFinite(options.maxOutputBytes) &&
    options.maxOutputBytes > 0
      ? Math.floor(options.maxOutputBytes)
      : MAX_OUTPUT_BYTES
  // Abort callbacks may run from an unrelated HTTP event context; restore the
  // calling context so cancellation timers and logs keep the output Session.
  const preservedContext = AsyncLocalStorage.snapshot()
  const signals: AbortSignal[] = []
  const requestSignal = currentRequestSignal()
  for (const signal of [options.signal, requestSignal]) {
    if (signal !== undefined && !signals.includes(signal)) signals.push(signal)
  }
  return new Promise((resolveRun) => {
    let child: ChildProcess | undefined
    let settled = false
    let stopping = false
    let timedOut = false
    let cancelled = false
    let maxBufferExceeded = false
    let spawnErrorCode: string | undefined
    let exitCode: number | null = null
    let exitSignal: NodeJS.Signals | null = null
    let timeoutTimer: ReturnType<typeof setTimeout> | undefined
    let killTimer: ReturnType<typeof setTimeout> | undefined
    let settleTimer: ReturnType<typeof setTimeout> | undefined
    const abortListeners: Array<{ readonly signal: AbortSignal; readonly listener: () => void }> =
      []
    const stdoutChunks: Buffer[] = []
    const stderrChunks: Buffer[] = []
    let stdoutBytes = 0
    let stderrBytes = 0

    const clearTimers = (): void => {
      if (timeoutTimer !== undefined) clearTimeout(timeoutTimer)
      if (killTimer !== undefined) clearTimeout(killTimer)
      if (settleTimer !== undefined) clearTimeout(settleTimer)
      timeoutTimer = undefined
      killTimer = undefined
      settleTimer = undefined
    }

    const clearAbortListeners = (): void => {
      for (const entry of abortListeners) {
        entry.signal.removeEventListener('abort', entry.listener)
      }
      abortListeners.length = 0
    }

    const finish = (): void => {
      if (settled) return
      settled = true
      clearTimers()
      clearAbortListeners()
      child?.stdout?.destroy()
      child?.stderr?.destroy()
      child?.unref()
      const ok =
        spawnErrorCode === undefined &&
        !timedOut &&
        !cancelled &&
        !maxBufferExceeded &&
        exitCode === 0 &&
        exitSignal === null
      const failure: GitFailureKind | undefined = ok
        ? undefined
        : maxBufferExceeded
          ? 'output-limit'
          : cancelled
            ? 'cancelled'
            : timedOut
              ? 'timeout'
              : spawnErrorCode !== undefined
                ? 'spawn'
                : 'exit'
      const code: GitExitCode =
        failure === 'spawn'
          ? spawnErrorCode
          : failure === 'exit' && exitSignal === null
            ? (exitCode ?? undefined)
            : undefined
      const result: GitResult = {
        ok,
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
        code,
        timedOut,
        cancelled,
        failure,
      }
      recordGitRun(cwd, args, result, Date.now() - startedAt)
      resolveRun(result)
    }

    const stop = (reason: 'timeout' | 'maxBuffer' | 'cancelled'): void => {
      if (settled || stopping) return
      stopping = true
      if (reason === 'timeout') timedOut = true
      else if (reason === 'cancelled') cancelled = true
      else maxBufferExceeded = true
      clearTimers()
      if (child === undefined) {
        finish()
        return
      }
      signalProcessGroup(child, 'SIGTERM')
      killTimer = setTimeout(() => {
        if (settled) return
        if (child !== undefined) signalProcessGroup(child, 'SIGKILL')
        settleTimer = setTimeout(finish, FORCE_SETTLE_MS)
      }, KILL_GRACE_MS)
    }

    const collect = (chunk: Buffer, stream: 'stdout' | 'stderr'): void => {
      if (settled || stopping) return
      const chunks = stream === 'stdout' ? stdoutChunks : stderrChunks
      const current = stream === 'stdout' ? stdoutBytes : stderrBytes
      const remaining = maxOutputBytes - current
      if (chunk.length > remaining) {
        if (remaining > 0) chunks.push(chunk.subarray(0, remaining))
        if (stream === 'stdout') stdoutBytes = maxOutputBytes
        else stderrBytes = maxOutputBytes
        stop('maxBuffer')
        return
      }
      chunks.push(chunk)
      if (stream === 'stdout') stdoutBytes = current + chunk.length
      else stderrBytes = current + chunk.length
    }

    if (signals.some((signal) => signal.aborted)) {
      cancelled = true
      finish()
      return
    }
    for (const signal of signals) {
      const listener = (): void => {
        preservedContext(() => stop('cancelled'))
      }
      signal.addEventListener('abort', listener, { once: true })
      abortListeners.push({ signal, listener })
    }

    try {
      child = spawn('git', [...GLOBAL_GIT_OPTIONS, ...args], {
        cwd,
        detached: process.platform !== 'win32',
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: gitEnvironment(process.env),
      })
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      spawnErrorCode = typeof code === 'string' && code !== '' ? code : 'UNKNOWN'
      finish()
      return
    }

    child.stdout?.on('data', (chunk: Buffer) => collect(chunk, 'stdout'))
    child.stderr?.on('data', (chunk: Buffer) => collect(chunk, 'stderr'))
    child.stdout?.on('error', () => finish())
    child.stderr?.on('error', () => finish())
    child.on('error', (error) => {
      if (settled) return
      const code = (error as NodeJS.ErrnoException).code
      spawnErrorCode = typeof code === 'string' && code !== '' ? code : 'UNKNOWN'
      finish()
    })
    child.on('exit', (code, signal) => {
      exitCode = code
      exitSignal = signal
    })
    child.on('close', () => {
      // After a stop signal, a descendant that ignores SIGTERM may have
      // released the pipes yet still keep the group alive; wait for SIGKILL.
      const pid = child?.pid
      if (stopping && process.platform !== 'win32' && pid !== undefined && processGroupAlive(pid))
        return
      finish()
    })

    const timeoutMs = options.timeout ?? DEFAULT_TIMEOUT_MS
    if (timeoutMs > 0)
      timeoutTimer = setTimeout(() => preservedContext(() => stop('timeout')), timeoutMs)
  })
}

/**
 * Run Git and reject with a stable failure when it exits non-zero.
 * @param cwd - working directory.
 * @param args - Git arguments.
 * @param options - timeout override.
 * @returns standard output.
 */
export async function gitOrThrow(
  cwd: string,
  args: readonly string[],
  options: GitRunOptions = {},
): Promise<string> {
  const result = await runGit(cwd, args, options)
  if (result.ok) return result.stdout
  throw gitFailure(result, args[0] ?? 'command', undefined, cwd)
}

/**
 * Classify one failed invocation.
 *
 * A spawn failure means Git cannot run on the Host at all; a timeout and an
 * output-limit stop have their own stable failures; every other non-zero exit
 * is an ordinary Git command failure. Callers that accept a negative answer —
 * a missing ref, a detached HEAD — check {@link gitExitCode} first and only
 * pass the rest here, so a timeout or output limit is never read as an answer.
 * @param result - finished invocation.
 * @param command - Git subcommand used when Git printed no detail.
 * @param detail - optional detail for an ordinary exit failure.
 * @param root - known repository root for path redaction.
 * @returns stable failure describing why Git did not succeed.
 */
export function gitFailure(
  result: GitResult,
  command: string,
  detail?: string,
  root?: string,
): GitGraphError {
  if (result.failure === 'spawn')
    return new GitGraphError('git-unavailable', 'Git could not be run on the Host.', 503)
  if (result.failure === 'cancelled')
    return new GitGraphError('git-cancelled', `git ${command} was cancelled.`, 499)
  if (result.failure === 'timeout')
    return new GitGraphError('git-timeout', `git ${command} did not finish in time.`, 504)
  if (result.failure === 'output-limit')
    return new GitGraphError(
      'git-output-limit',
      `git ${command} produced more output than the Host can accept.`,
      409,
    )
  const raw = detail?.trim() || result.stderr.trim() || result.stdout.trim()
  const message = sanitizeFailureText(raw, { root })
  return new GitGraphError('git-command-failed', message || `git ${command} failed`, 409)
}

/**
 * The ordinary exit status of a failed invocation.
 *
 * A spawn failure keeps its spawn error code in `code`, while a timeout or
 * output-limit stop never produced an ordinary exit status; both return
 * undefined so callers cannot mistake them for a negative answer such as 1.
 * @param result - finished invocation.
 * @returns the non-zero exit code for an ordinary exit, otherwise undefined.
 */
export function gitExitCode(result: GitResult): number | undefined {
  if (result.ok || result.failure !== 'exit') return undefined
  return typeof result.code === 'number' ? result.code : undefined
}

/** Stderr Git prints when the directory simply is not a work tree. */
const NOT_A_WORK_TREE = /not a git repository|must be run in a work tree/i

/**
 * The repository root that contains one directory.
 * @param cwd - directory to inspect.
 * @returns absolute root, or null when the directory is not a work tree.
 * @throws GitGraphError when Git cannot run or fails for another reason.
 */
export async function findRepositoryRoot(cwd: string): Promise<string | null> {
  const result = await runGit(cwd, ['rev-parse', '--show-toplevel'])
  if (result.ok) {
    const root = result.stdout.trim().split('\n')[0]?.trim()
    return root === undefined || root === '' ? null : root
  }
  // A directory outside a work tree and a bare repository are legitimate
  // negative answers; every other 128 — dubious ownership, a bad config, an
  // unreadable metadata directory — must not read as "not a repository".
  if (gitExitCode(result) === 128 && NOT_A_WORK_TREE.test(result.stderr)) return null
  throw gitFailure(result, 'rev-parse')
}

/**
 * The absolute Git metadata directory of a repository.
 * @param root - repository root.
 * @returns absolute git directory, or null when Git cannot report one.
 */
export async function readGitDirectory(root: string): Promise<string | null> {
  const result = await runGit(root, ['rev-parse', '--absolute-git-dir'])
  if (!result.ok) return null
  const directory = result.stdout.trim()
  return directory === '' ? null : directory
}

/** Work-tree-specific and shared Git metadata directories of one repository. */
export interface GitDirectories {
  /** Git directory owned by this work tree (a linked worktree's own gitdir). */
  readonly gitDir: string
  /** Shared Git directory holding common configuration, objects and refs. */
  readonly commonDir: string
}

/**
 * Resolve both Git directories of a repository.
 *
 * A linked worktree has its own Git directory for `HEAD`, the index and
 * worktree state, while branches, tags and configuration live in the common
 * Git directory. Git reports the common directory relative to the working
 * directory in an ordinary checkout, so relative answers resolve against the
 * repository root.
 * @param root - absolute repository root.
 * @returns absolute Git directories, or null when Git cannot report them.
 */
export async function readGitDirectories(root: string): Promise<GitDirectories | null> {
  const result = await runGit(root, ['rev-parse', '--absolute-git-dir', '--git-common-dir'])
  if (!result.ok) return null
  const [gitDirLine = '', commonDirLine = ''] = result.stdout.trim().split('\n')
  const gitDir = gitDirLine.trim()
  const commonDir = commonDirLine.trim()
  if (gitDir === '' || commonDir === '') return null
  return { gitDir: resolve(root, gitDir), commonDir: resolve(root, commonDir) }
}

/**
 * Read the work-tree directories whose untracked contents Git reports as
 * ignored and that Git can prune without consulting their inside: a directory
 * containing a tracked file is not reported as a whole and stays watched, so
 * edits to tracked files under an ignored path still refresh the panel.
 *
 * Only directory entries from the standard ignore rules (nested `.gitignore`,
 * `.git/info/exclude`, the configured global excludes file) are returned; the
 * paths are repository-relative and use forward slashes without a trailing
 * slash. Ignored single files are not returned because they do not change
 * which directories the watcher opens.
 * @param root - repository root.
 * @param within - optional repository-relative directory pathspec to limit
 *   the listing to one newly created directory and its descendants.
 * @returns ignored directory paths, or null when Git cannot report them.
 */
export async function readIgnoredDirectories(
  root: string,
  within?: string,
): Promise<ReadonlySet<string> | null> {
  const args = ['ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z']
  if (within !== undefined) args.push('--', within)
  const result = await runGit(root, args)
  if (!result.ok) return null
  const ignored = new Set<string>()
  for (const entry of result.stdout.split('\0')) {
    if (!entry.endsWith('/')) continue
    const directory = entry.slice(0, -1)
    if (directory !== '') ignored.add(directory)
  }
  return ignored
}
