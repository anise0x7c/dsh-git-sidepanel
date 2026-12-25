/**
 * Render the unified diff the Host returns, coalescing hunk lines into rows.
 */

import * as React from 'react'
import { MAX_RENDERED_DIFF_LINES } from '../constants.ts'
import type { DiffResult } from '../types/domain.ts'
import type { LocaleBinder } from '../types/dsh.ts'
import classes from './DiffPanel.module.css'

/** Rendered diff body and the line-number gutter width it needs. */
export interface RenderedDiff {
  /** Rows placed directly in the diff body grid. */
  readonly content: React.ReactNode
  /** Widest rendered line number in digits; zero when no lines render. */
  readonly gutterDigits: number
}

/** One row of the diff body before it is turned into elements. */
type DiffBodyRow =
  | { readonly kind: 'hunk'; readonly key: string; readonly header: string }
  | { readonly kind: 'note'; readonly key: string; readonly text: string }
  | {
      readonly kind: 'line'
      readonly key: string
      readonly type: ' ' | '-' | '+'
      readonly oldNumber: string
      readonly newNumber: string
      readonly text: string
    }

/**
 * Render one diff payload.
 * @param t - locale binder.
 * @param diff - parsed diff, or null before a target is chosen.
 * @returns the diff body and the digit count its line-number gutters need.
 */
export function renderDiff(t: LocaleBinder, diff: DiffResult | null | undefined): RenderedDiff {
  if (diff === null || diff === undefined)
    return {
      content: <div className={classes.diffNote}>{t('diff.empty')}</div>,
      gutterDigits: 0,
    }
  if (diff.binary === true)
    return {
      content: <div className={classes.diffNote}>{t('diff.binary')}</div>,
      gutterDigits: 0,
    }
  const hunks = Array.isArray(diff.hunks) ? diff.hunks : []
  if (hunks.length === 0) {
    // A pure rename has no line changes; Git reports the two paths instead.
    if (typeof diff.renameFrom === 'string' && typeof diff.renameTo === 'string') {
      return {
        content: (
          <div className={classes.diffNote}>{t('diff.renamed', { path: diff.renameFrom })}</div>
        ),
        gutterDigits: 0,
      }
    }
    return {
      content: <div className={classes.diffNote}>{t('diff.empty')}</div>,
      gutterDigits: 0,
    }
  }
  const rows: DiffBodyRow[] = []
  let widestNumber = 0
  let rendered = 0
  let clipped = false
  if (diff.truncated === true)
    rows.push({ kind: 'note', key: 'truncated', text: t('diff.truncated') })
  for (const [index, hunk] of hunks.entries()) {
    rows.push({ kind: 'hunk', key: `hunk:${index}`, header: hunk.header ?? '' })
    let oldLine = hunk.oldStart ?? 0
    let newLine = hunk.newStart ?? 0
    for (const [lineIndex, line] of hunk.lines.entries()) {
      if (rendered >= MAX_RENDERED_DIFF_LINES) {
        clipped = true
        break
      }
      let oldNumber = ''
      let newNumber = ''
      if (line.t === ' ') {
        oldNumber = String(oldLine)
        newNumber = String(newLine)
        oldLine += 1
        newLine += 1
      } else if (line.t === '-') {
        oldNumber = String(oldLine)
        oldLine += 1
      } else {
        newNumber = String(newLine)
        newLine += 1
      }
      widestNumber = Math.max(widestNumber, oldNumber.length, newNumber.length)
      rows.push({
        kind: 'line',
        key: `line:${index}:${lineIndex}`,
        type: line.t,
        oldNumber,
        newNumber,
        text: line.text,
      })
      rendered += 1
    }
    if (clipped) break
  }
  if (clipped) rows.push({ kind: 'note', key: 'clipped', text: t('diff.truncated') })
  const content = rows.map((row) => {
    if (row.kind === 'hunk')
      return (
        <div key={row.key} className={classes.hunkHeader}>
          {row.header}
        </div>
      )
    if (row.kind === 'note')
      return (
        <div key={row.key} className={classes.diffNote}>
          {row.text}
        </div>
      )
    return (
      <div key={row.key} className={classes.diffLine} data-type={row.type}>
        <span className={classes.gutter}>{row.oldNumber}</span>
        <span className={classes.gutter}>{row.newNumber}</span>
        <span className={classes.marker}>{row.type === ' ' ? '' : row.type}</span>
        <span className={classes.code}>{row.text === '' ? ' ' : row.text}</span>
      </div>
    )
  })
  return { content, gutterDigits: Math.max(1, widestNumber) }
}
