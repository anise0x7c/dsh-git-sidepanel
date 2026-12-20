/**
 * Bounded in-memory output channels for the panel's Git work, commit-message
 * generation and the plugin's own diagnostics.
 *
 * The Host half writes one entry for every Git invocation, for the
 * repository-discovery milestones and for each commit-message generation step,
 * and the browser reads one channel at a time through the guarded RPC. Entries
 * belong to the Session that caused them, so two panels cannot read each
 * other's commands, and each channel is capped so a long-running Host cannot
 * grow it without bound.
 *
 * Every entry belongs to one Session. The Git and AI commit channels only take
 * the active Session; the `plugin` channel takes an explicit Session identity
 * or the active one. Work that cannot be bound to a Session is dropped instead
 * of being stored as an unowned row, so no panel can read or clear another
 * Session's entries or anonymous rows that belong to none of them.
 *
 * The channels are deliberately small: they record command lines, durations,
 * exit codes, the first line of Git's error text, generation milestones and
 * failure reasons, never command stdout, diff text, prompts or a generated
 * message.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import type { OutputChannel, OutputEntry, OutputLevel, OutputResult } from '../shared/git.ts'

/** Entries each channel retains before discarding the oldest. */
export const MAX_OUTPUT_ENTRIES = 1_000

/** Entries one `output` read returns at most. */
const MAX_OUTPUT_PAGE = 500

/** Longest failure text one output line carries. */
export const MAX_FAILURE_TEXT = 300

/**
 * Bound one failure line for the output channels.
 * @param text - failure text, already free of repository content.
 * @returns the text, clipped with an ellipsis when it is too long.
 */
export function clipFailureText(text: string): string {
  return text.length > MAX_FAILURE_TEXT ? `${text.slice(0, MAX_FAILURE_TEXT - 1)}…` : text
}

/**
 * Render a stable reason code and its optional detail as one bounded line.
 * @param reason - stable reason code.
 * @param detail - optional detail, such as a byte count or an error code.
 * @returns the display line.
 */
export function reasonLine(reason: string, detail?: string): string {
  if (detail === undefined || detail === '') return reason
  return clipFailureText(`${reason}: ${detail}`)
}

/** One retained entry, tagged with the Session that wrote it. */
interface BufferedEntry extends OutputEntry {
  /** Session that wrote the entry. */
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
 * Append one entry for a Session. Git and commit entries require the active
 * Session; plugin entries take an explicitly named Session first and fall back
 * to the active one. Work with no Session is ignored rather than stored, so a
 * row without an owner can never leak into any panel's channel.
 * @param channel - channel the entry belongs to.
 * @param level - entry severity.
 * @param scope - short source tag.
 * @param message - display line.
 * @param sessionId - Session to tag a plugin entry with; takes precedence over
 *   the active Session.
 */
export function logOutput(
  channel: OutputChannel,
  level: OutputLevel,
  scope: string,
  message: string,
  sessionId?: string,
): void {
  const active = sessionScope.getStore()?.sessionId
  const owner = channel === 'plugin' ? (sessionId ?? active) : active
  if (owner === undefined || owner === '' || message === '') return
  entries.push({
    seq: nextSequence,
    at: Date.now(),
    level,
    scope,
    message,
    sessionId: owner,
    channel,
  })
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
 * Record a warning from commit-message generation.
 * @param scope - short source tag.
 * @param message - display line.
 */
export function logCommitWarning(scope: string, message: string): void {
  logOutput('commit', 'warning', scope, message)
}

/**
 * Record an informational plugin-plumbing line.
 * @param scope - short source tag.
 * @param message - display line.
 * @param sessionId - Session to tag the entry with; takes precedence over the
 *   active Session when both are present.
 */
export function logPluginInfo(scope: string, message: string, sessionId?: string): void {
  logOutput('plugin', 'info', scope, message, sessionId)
}

/**
 * Record a refused or degraded plugin-plumbing step.
 * @param scope - short source tag.
 * @param message - display line.
 * @param sessionId - Session to tag the entry with; takes precedence over the
 *   active Session when both are present.
 */
export function logPluginWarning(scope: string, message: string, sessionId?: string): void {
  logOutput('plugin', 'warning', scope, message, sessionId)
}

/**
 * Record a plugin-plumbing failure that lost an operation.
 * @param scope - short source tag.
 * @param message - display line.
 * @param sessionId - Session to tag the entry with; takes precedence over the
 *   active Session when both are present.
 */
export function logPluginError(scope: string, message: string, sessionId?: string): void {
  logOutput('plugin', 'error', scope, message, sessionId)
}

/**
 * Whether one reader may see an entry of a channel.
 * @param entry - retained entry.
 * @param sessionId - Session reading the channel.
 * @returns true when the entry belongs in the reader's page.
 */
function isVisible(entry: BufferedEntry, sessionId: string): boolean {
  return entry.sessionId === sessionId
}

/**
 * Read one channel's entries for this Session after a cursor.
 * @param sessionId - Session whose entries to read.
 * @param channel - channel to read.
 * @param since - last sequence the reader saw; zero for the first read.
 * @returns entries, the next cursor and whether older entries were dropped.
 */
export function readOutput(sessionId: string, channel: OutputChannel, since: number): OutputResult {
  const channelEntries = entries.filter(
    (entry) => entry.channel === channel && isVisible(entry, sessionId),
  )
  const oldest = channelEntries[0]?.seq
  // A cursor beyond the newest retained sequence means the channel restarted
  // or another panel cleared it; read from the beginning instead of waiting
  // for the new sequence to catch up with the stale cursor.
  const latest = channelEntries.at(-1)?.seq ?? 0
  const effectiveSince = since > latest ? 0 : since
  const truncated = effectiveSince > 0 && oldest !== undefined && effectiveSince < oldest
  const page: OutputEntry[] = []
  for (const entry of channelEntries) {
    if (entry.seq <= effectiveSince) continue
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
 * any other Session's sequence or entries, or the other channel. Entries of
 * other Sessions, including rows written without a Session (never retained),
 * are never touched.
 * @param sessionId - Session whose entries to remove.
 * @param channel - channel to clear.
 */
export function clearOutput(sessionId: string, channel: OutputChannel): void {
  entries = entries.filter((entry) => entry.channel !== channel || entry.sessionId !== sessionId)
}
