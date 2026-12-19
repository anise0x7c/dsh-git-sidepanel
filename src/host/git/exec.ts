/**
 * Git process execution and repository discovery.
 *
 * Every command runs through `execFile` with an explicit argument vector —
 * never through a shell — in a pinned, non-interactive environment. Every
 * invocation also carries `--literal-pathspecs`, so a browser-supplied filename
 * is never reinterpreted as a Git pattern or pathspec magic.
 */
import { execFile } from 'node:child_process'
import { GitGraphError } from '../errors.ts'
import { logError, logInfo, logWarning } from '../output.ts'

const DEFAULT_TIMEOUT_MS = 20_000
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024
/**
 * Global Git option making every pathspec literal.
 *
 * It is passed as an argument rather than exported through the parent
 * environment, so only this bundle's invocations change behavior.
 */
const LITERAL_PATHSPECS = '--literal-pathspecs'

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
    parts.push(argument.replace(/\/\/[^/\s@]+@/g, '//***@').replace(/\s+/g, ' '))
  }
  const line = parts.join(' ')
  return line.length > 500 ? `${line.slice(0, 497)}...` : line
}

/**
 * Write one finished invocation to the active Session's output channel.
 * @param args - Git arguments.
 * @param result - finished invocation.
 * @param durationMs - wall-clock duration.
 */
function recordGitRun(args: readonly string[], result: GitResult, durationMs: number): void {
  const code = result.code === undefined ? '' : ` (${String(result.code)})`
  // Never log stdout: a failed read can carry repository content in it.
  const detail = result.stderr.trim().split('\n')[0]?.trim() ?? ''
  const message = `> git ${displayArguments(args)}${code} [${Math.max(0, durationMs)}ms]${
    detail === '' ? '' : `: ${detail.length > 300 ? `${detail.slice(0, 297)}...` : detail}`
  }`
  if (result.ok) logInfo('git', message)
  else if (typeof result.code === 'string' || result.timedOut) logError('git', message)
  else logWarning('git', message)
}

/** Exit code Git reported, a spawn error code, or undefined on success. */
export type GitExitCode = number | string | undefined

/** One finished Git invocation. */
export interface GitResult {
  /** Whether the command exited zero. */
  ok: boolean
  /** Standard output. */
  stdout: string
  /** Standard error. */
  stderr: string
  /** Exit code or spawn error code; undefined on success. */
  code: GitExitCode
  /** Whether the invocation was killed after its timeout. */
  timedOut: boolean
}

/** Optional overrides for one Git invocation. */
export interface GitRunOptions {
  /** Kill the command after this many milliseconds. */
  timeout?: number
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
  return new Promise((resolveRun) => {
    execFile(
      'git',
      [LITERAL_PATHSPECS, ...args],
      {
        cwd,
        timeout: options.timeout ?? DEFAULT_TIMEOUT_MS,
        maxBuffer: MAX_OUTPUT_BYTES,
        windowsHide: true,
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: '0',
          GIT_MERGE_AUTOEDIT: 'no',
          GIT_OPTIONAL_LOCKS: '0',
          GIT_PAGER: 'cat',
          LC_ALL: 'C',
          LANG: 'C',
        },
      },
      (error, stdout, stderr) => {
        const result: GitResult = {
          ok: error === null,
          stdout: typeof stdout === 'string' ? stdout : '',
          stderr: typeof stderr === 'string' ? stderr : '',
          code: error === null ? undefined : (error.code ?? undefined),
          timedOut: error !== null && error.killed === true,
        }
        recordGitRun(args, result, Date.now() - startedAt)
        resolveRun(result)
      },
    )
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
  if (typeof result.code === 'string')
    throw new GitGraphError('git-unavailable', 'Git could not be run on the Host.', 503)
  const detail = result.stderr.trim() || result.stdout.trim() || `git ${args[0] ?? ''} failed`
  throw new GitGraphError('git-command-failed', detail, 409)
}

/**
 * Classify one invocation that had to answer.
 *
 * A spawn failure means Git cannot run on the Host at all, and a killed
 * command never answers. Every other non-zero exit is an unexpected Git
 * failure. Callers that accept a negative answer — a missing ref, a detached
 * HEAD — check that exit code first and only pass the rest here.
 * @param result - finished invocation.
 * @param command - Git subcommand used when Git printed no detail.
 * @returns stable failure describing the abnormal exit.
 */
export function gitFailure(result: GitResult, command: string): GitGraphError {
  if (typeof result.code === 'string')
    return new GitGraphError('git-unavailable', 'Git could not be run on the Host.', 503)
  if (result.timedOut)
    return new GitGraphError('git-command-failed', `git ${command} did not finish in time.`, 409)
  const detail = result.stderr.trim() || result.stdout.trim()
  return new GitGraphError('git-command-failed', detail || `git ${command} failed`, 409)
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
  if (result.code === 128 && NOT_A_WORK_TREE.test(result.stderr)) return null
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
