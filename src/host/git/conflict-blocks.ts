/**
 * Working-copy conflict blocks: find Git conflict markers, classify their
 * lines by side and replace one block with the chosen side or both sides.
 *
 * Lines keep their original line endings so a replacement only changes the
 * conflict block, not the rest of the file.
 */
import type {
  ConflictBlockChoice,
  ConflictBlockInfo,
  ConflictLineInfo,
  ConflictLineRole,
  ConflictMarkerKind,
} from '../../shared/git.ts'

/** Shortest Git conflict marker run this parser recognizes. */
const MIN_MARKER_LENGTH = 7

/** One physical line with its separator retained for verbatim replacement. */
interface RawLine {
  /** The complete line including its line ending. */
  readonly raw: string
  /** The line without its `\r?\n` ending. */
  readonly content: string
}

/** One parsed conflict block with the raw lines each side keeps. */
export interface ConflictBlock extends ConflictBlockInfo {
  /** One-based line number of the closing marker. */
  readonly endLine: number
  /** Zero-based index of the opening marker line. */
  readonly lineStart: number
  /** Zero-based index of the closing marker line. */
  readonly lineEnd: number
  /** Raw lines between the opening marker and the separator (or base marker). */
  readonly ours: readonly string[]
  /** Raw lines between the base marker and the separator. */
  readonly base: readonly string[]
  /** Raw lines between the separator and the closing marker. */
  readonly theirs: readonly string[]
}

/** Conflict blocks and per-line roles parsed from one working file. */
export interface ParsedConflictFile {
  /** Closed blocks in file order. */
  readonly blocks: readonly ConflictBlock[]
  /** Role of each line that belongs to a closed block, keyed by 1-based line. */
  readonly lineRoles: ReadonlyMap<number, ConflictLineInfo>
}

/**
 * Split text into lines while preserving every line ending.
 * @param text - file content.
 * @returns physical lines with their original separators.
 */
function splitLines(text: string): RawLine[] {
  if (text === '') return []
  const rawLines = text.split(/(?<=\n)/)
  if (rawLines[rawLines.length - 1] === '') rawLines.pop()
  return rawLines.map((raw) => {
    const withoutNewline = raw.endsWith('\n') ? raw.slice(0, -1) : raw
    return {
      raw,
      content: withoutNewline.endsWith('\r') ? withoutNewline.slice(0, -1) : withoutNewline,
    }
  })
}

/**
 * Count a Git marker run at the start of a line.
 * @param text - line content without its ending.
 * @param marker - marker character.
 * @returns the run length when the line is that marker plus optional label, else 0.
 */
function markerRun(text: string, marker: string): number {
  let count = 0
  while (text.charAt(count) === marker) count += 1
  if (count < MIN_MARKER_LENGTH) return 0
  const rest = text.slice(count)
  if (rest !== '' && !rest.startsWith(' ')) return 0
  return count
}

/**
 * Read the separator line length.
 * @param text - line content without its ending.
 * @returns run length when the line is only `=` markers, else 0.
 */
function separatorLength(text: string): number {
  let count = 0
  while (text.charAt(count) === '=') count += 1
  return count >= MIN_MARKER_LENGTH && count === text.length ? count : 0
}

/**
 * Classify the lines of one complete conflict block.
 * @param startIndex - zero-based opening marker line.
 * @param closeIndex - zero-based closing marker line.
 * @param baseIndex - zero-based base marker line, or null without a base section.
 * @param separatorIndex - zero-based separator line.
 * @param lineRoles - map receiving each line's block and role.
 * @param blockIndex - zero-based index of the block.
 */
function assignLineRoles(
  startIndex: number,
  closeIndex: number,
  baseIndex: number | null,
  separatorIndex: number,
  lineRoles: Map<number, ConflictLineInfo>,
  blockIndex: number,
): void {
  const set = (line: number, role: ConflictLineRole, marker?: ConflictMarkerKind): void => {
    lineRoles.set(
      line,
      marker === undefined ? { block: blockIndex, role } : { block: blockIndex, role, marker },
    )
  }
  set(startIndex + 1, 'marker', 'open')
  if (baseIndex !== null) set(baseIndex + 1, 'marker', 'base')
  set(separatorIndex + 1, 'marker', 'separator')
  set(closeIndex + 1, 'marker', 'close')
  for (let index = startIndex + 1; index < separatorIndex; index += 1) {
    if (index === baseIndex) continue
    set(index + 1, baseIndex !== null && index > baseIndex ? 'base' : 'ours')
  }
  for (let index = separatorIndex + 1; index < closeIndex; index += 1) {
    set(index + 1, 'theirs')
  }
}

/**
 * Parse every complete conflict block in one working file.
 * @param text - file content.
 * @returns blocks and the role of every line in them.
 */
export function parseConflictFile(text: string): ParsedConflictFile {
  const lines = splitLines(text)
  const blocks: ConflictBlock[] = []
  const lineRoles = new Map<number, ConflictLineInfo>()
  let index = 0
  while (index < lines.length) {
    const opening = markerRun(lines[index]?.content ?? '', '<')
    if (opening === 0) {
      index += 1
      continue
    }
    const startIndex = index
    let phase: 'ours' | 'base' | 'theirs' = 'ours'
    let baseIndex: number | null = null
    let separatorIndex = -1
    let closeIndex = -1
    const ours: string[] = []
    const base: string[] = []
    const theirs: string[] = []
    let malformed = false
    let cursor = startIndex + 1
    while (cursor < lines.length) {
      const rawLine = lines[cursor]
      if (rawLine === undefined) break
      const content = rawLine.content
      if (markerRun(content, '<') !== 0) {
        malformed = true
        break
      }
      if (phase === 'ours') {
        if (markerRun(content, '|') === opening) {
          baseIndex = cursor
          phase = 'base'
        } else if (separatorLength(content) === opening) {
          separatorIndex = cursor
          phase = 'theirs'
        } else if (markerRun(content, '>') === opening) {
          malformed = true
          break
        } else {
          ours.push(rawLine.raw)
        }
      } else if (phase === 'base') {
        if (separatorLength(content) === opening) {
          separatorIndex = cursor
          phase = 'theirs'
        } else if (markerRun(content, '>') === opening) {
          malformed = true
          break
        } else {
          base.push(rawLine.raw)
        }
      } else if (markerRun(content, '>') === opening) {
        closeIndex = cursor
        break
      } else if (separatorLength(content) === opening || markerRun(content, '|') === opening) {
        malformed = true
        break
      } else {
        theirs.push(rawLine.raw)
      }
      cursor += 1
    }
    if (malformed || closeIndex === -1 || separatorIndex === -1) {
      // Leave malformed marker text untouched; the outer scan can still find
      // a later complete block.
      index += 1
      continue
    }
    const blockIndex = blocks.length
    assignLineRoles(startIndex, closeIndex, baseIndex, separatorIndex, lineRoles, blockIndex)
    blocks.push({
      index: blockIndex,
      startLine: startIndex + 1,
      endLine: closeIndex + 1,
      marker: lines[startIndex]?.content ?? '',
      lineStart: startIndex,
      lineEnd: closeIndex,
      ours,
      base,
      theirs,
    })
    index = closeIndex + 1
  }
  return { blocks, lineRoles }
}

/**
 * Replace one parsed conflict block with the chosen side or both sides.
 * @param text - file content the block was parsed from.
 * @param block - parsed conflict block to replace.
 * @param choice - side or sides to keep, in current-then-incoming order.
 * @returns the rewritten file content.
 */
export function replaceConflictBlock(
  text: string,
  block: ConflictBlock,
  choice: ConflictBlockChoice,
): string {
  const lines = splitLines(text)
  const replacement =
    choice === 'ours'
      ? block.ours
      : choice === 'theirs'
        ? block.theirs
        : [...block.ours, ...block.theirs]
  return [
    ...lines.slice(0, block.lineStart).map((line) => line.raw),
    ...replacement,
    ...lines.slice(block.lineEnd + 1).map((line) => line.raw),
  ].join('')
}
