/**
 * Bounded in-memory output channels for the panel's Git work and commit-message
 * generation.
 *
 * The Host half writes one entry for every Git invocation, for the
 * repository-discovery milestones and for each commit-message generation step,
 * and the browser reads one channel at a time through the guarded RPC. Entries
 * belong to the Session that caused them, so two panels cannot read each
 * other's commands, and each channel is capped so a long-running Host cannot
 * grow it without bound.
 *
 * The channels are deliberately small: they record command lines, durations,
 * exit codes, the first line of Git's error text and generation milestones,
 * never command stdout, diff text or a generated message.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import type { OutputChannel, OutputEntry, OutputLevel, OutputResult } from '../shared/git.ts'

/** Entries each channel retains before discarding the oldest. */
export const MAX_OUTPUT_ENTRIES = 1_000

/** Entries one `output` read returns at most. */
const MAX_OUTPUT_PAGE = 500

/** One retained entry, tagged with the Session that wrote it. */
interface BufferedEntry extends OutputEntry {
  readonly sessionId: string
  readonly channel: OutputChannel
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
 * @param channel - channel the entry belongs to.
 * @param level - entry severity.
 * @param scope - short source tag.
 * @param message - display line.
 */
export function logOutput(
  channel: OutputChannel,
  level: OutputLevel,
  scope: string,
  message: string,
): void {
  const sessionId = sessionScope.getStore()?.sessionId
  if (sessionId === undefined || message === '') return
  entries.push({ seq: nextSequence, at: Date.now(), level, scope, message, sessionId, channel })
  nextSequence += 1
  // The cap is per channel, so a busy Git channel can never evict the only
  // trace of a failed generation.
  let channelEntries = 0
  for (const entry of entries) if (entry.channel === channel) channelEntries += 1
  if (channelEntries > MAX_OUTPUT_ENTRIES) {
    const oldest = entries.findIndex((entry) => entry.channel === channel)
    if (oldest !== -1) entries.splice(oldest, 1)
  }
}

/**
 * Record an informational line for the active Session.
 * @param scope - short source tag.
 * @param message - display line.
 */
export function logInfo(scope: string, message: string): void {
  logOutput('git', 'info', scope, message)
}

/**
 * Record a warning line for the active Session.
 * @param scope - short source tag.
 * @param message - display line.
 */
export function logWarning(scope: string, message: string): void {
  logOutput('git', 'warning', scope, message)
}

/**
 * Record an error line for the active Session.
 * @param scope - short source tag.
 * @param message - display line.
 */
export function logError(scope: string, message: string): void {
  logOutput('git', 'error', scope, message)
}

/**
 * Record an informational line about commit-message generation.
 * @param scope - short source tag.
 * @param message - display line.
 */
export function logCommitInfo(scope: string, message: string): void {
  logOutput('commit', 'info', scope, message)
}

/**
 * Record an error from commit-message generation.
 * @param scope - short source tag.
 * @param message - display line.
 */
export function logCommitError(scope: string, message: string): void {
  logOutput('commit', 'error', scope, message)
}

/**
 * Read one channel's entries for this Session after a cursor.
 * @param sessionId - Session whose entries to read.
 * @param channel - channel to read.
 * @param since - last sequence the reader saw; zero for the first read.
 * @returns entries, the next cursor and whether older entries were dropped.
 */
export function readOutput(sessionId: string, channel: OutputChannel, since: number): OutputResult {
  const channelEntries = entries.filter((entry) => entry.channel === channel)
  const oldest = channelEntries[0]?.seq
  // A cursor beyond the newest retained sequence means the channel restarted
  // or another panel cleared it; read from the beginning instead of waiting
  // for the new sequence to catch up with the stale cursor.
  const latest = channelEntries.at(-1)?.seq ?? 0
  const effectiveSince = since > latest ? 0 : since
  const truncated = effectiveSince > 0 && oldest !== undefined && effectiveSince < oldest
  const page: OutputEntry[] = []
  for (const entry of channelEntries) {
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
 * Remove one Session's retained entries from one channel without disturbing
 * any other Session's sequence or entries, or the other channel.
 * @param sessionId - Session whose entries to remove.
 * @param channel - channel to clear.
 */
export function clearOutput(sessionId: string, channel: OutputChannel): void {
  entries = entries.filter((entry) => entry.sessionId !== sessionId || entry.channel !== channel)
}
