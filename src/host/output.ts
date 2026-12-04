/**
 * Bounded in-memory output channel for the panel's Git work.
 *
 * The Host half writes one entry for every Git invocation and for the
 * repository-discovery milestones, and the browser reads the entries through
 * the guarded RPC. Entries belong to the Session that caused them, so two
 * panels cannot read each other's commands, and the buffer is capped so a
 * long-running Host cannot grow it without bound.
 *
 * The channel is deliberately small: it records command lines, durations,
 * exit codes and the first line of Git's error text, never command stdout.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import type { OutputEntry, OutputLevel, OutputResult } from '../shared/git.ts'

/** Entries the channel retains before discarding the oldest. */
export const MAX_OUTPUT_ENTRIES = 1_000

/** Entries one `output` read returns at most. */
const MAX_OUTPUT_PAGE = 500

/** One retained entry, tagged with the Session that wrote it. */
interface BufferedEntry extends OutputEntry {
  readonly sessionId: string
}

/** The Session active for one asynchronous request. */
interface OutputScope {
  readonly sessionId: string
}

const sessionScope = new AsyncLocalStorage<OutputScope>()

let entries: BufferedEntry[] = []
let nextSequence = 1

/**
 * Empty the channel and reset its sequence.
 *
 * Called when one plugin instance is applied: each loaded instance starts a
 * fresh channel, and tests get an isolated buffer.
 */
export function resetOutput(): void {
  entries = []
  nextSequence = 1
}

/**
 * Run one asynchronous operation with its Session tagged for the output
 * channel. Git calls made below it keep the tag through their callbacks.
 * @param sessionId - Session that owns the work.
 * @param run - operation to run.
 * @returns the operation's result.
 */
export function runWithOutputSession<T>(sessionId: string, run: () => T): T {
  return sessionScope.run({ sessionId }, run)
}

/**
 * Append one entry for the active Session. Calls outside a Session are ignored,
 * so a Git read made without a request cannot leak into any panel's channel.
 * @param level - entry severity.
 * @param scope - short source tag.
 * @param message - display line.
 */
export function logOutput(level: OutputLevel, scope: string, message: string): void {
  const sessionId = sessionScope.getStore()?.sessionId
  if (sessionId === undefined || message === '') return
  entries.push({ seq: nextSequence, at: Date.now(), level, scope, message, sessionId })
  nextSequence += 1
  if (entries.length > MAX_OUTPUT_ENTRIES) entries.splice(0, entries.length - MAX_OUTPUT_ENTRIES)
}

/**
 * Record an informational line for the active Session.
 * @param scope - short source tag.
 * @param message - display line.
 */
export function logInfo(scope: string, message: string): void {
  logOutput('info', scope, message)
}

/**
 * Record a warning line for the active Session.
 * @param scope - short source tag.
 * @param message - display line.
 */
export function logWarning(scope: string, message: string): void {
  logOutput('warning', scope, message)
}

/**
 * Record an error line for the active Session.
 * @param scope - short source tag.
 * @param message - display line.
 */
export function logError(scope: string, message: string): void {
  logOutput('error', scope, message)
}

/**
 * Read this Session's entries after a cursor.
 * @param sessionId - Session whose entries to read.
 * @param since - last sequence the reader saw; zero for the first read.
 * @returns entries, the next cursor and whether older entries were dropped.
 */
export function readOutput(sessionId: string, since: number): OutputResult {
  const oldest = entries[0]?.seq
  // A cursor beyond the newest retained sequence means the channel restarted
  // or another panel cleared it; read from the beginning instead of waiting
  // for the new sequence to catch up with the stale cursor.
  const latest = entries.at(-1)?.seq ?? 0
  const effectiveSince = since > latest ? 0 : since
  const truncated = effectiveSince > 0 && oldest !== undefined && effectiveSince < oldest
  const page: OutputEntry[] = []
  for (const entry of entries) {
    if (entry.sessionId !== sessionId || entry.seq <= effectiveSince) continue
    page.push({
      seq: entry.seq,
      at: entry.at,
      level: entry.level,
      scope: entry.scope,
      message: entry.message,
    })
    if (page.length >= MAX_OUTPUT_PAGE) break
  }
  return {
    entries: page,
    cursor: page.at(-1)?.seq ?? effectiveSince,
    truncated,
  }
}

/**
 * Remove one Session's retained entries without disturbing any other Session's
 * sequence or entries.
 * @param sessionId - Session whose entries to remove.
 */
export function clearOutput(sessionId: string): void {
  entries = entries.filter((entry) => entry.sessionId !== sessionId)
}
