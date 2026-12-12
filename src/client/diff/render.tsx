/**
 * Render the unified diff the Host returns, coalescing hunk lines into rows.
 */

import * as React from 'react'
import { MAX_RENDERED_DIFF_LINES } from '../constants.ts'
import type { DiffResult } from '../types/domain.ts'
import type { LocaleBinder } from '../types/dsh.ts'
import classes from './DiffPanel.module.css'

/**
 * Render one diff payload.
 * @param t - locale binder.
 * @param diff - parsed diff, or null before a target is chosen.
 * @returns the diff body.
 */
export function renderDiff(t: LocaleBinder, diff: DiffResult | null | undefined): React.ReactNode {
  if (diff === null || diff === undefined)
    return <div className={classes.diffNote}>{t('diff.empty')}</div>
  if (diff.binary === true) return <div className={classes.diffNote}>{t('diff.binary')}</div>
  const hunks = Array.isArray(diff.hunks) ? diff.hunks : []
  if (hunks.length === 0) {
    // A pure rename has no line changes; Git reports the two paths instead.
    if (typeof diff.renameFrom === 'string' && typeof diff.renameTo === 'string') {
      return <div className={classes.diffNote}>{t('diff.renamed', { path: diff.renameFrom })}</div>
    }
    return <div className={classes.diffNote}>{t('diff.empty')}</div>
  }
  const rows: React.ReactNode[] = []
  let rendered = 0
  let clipped = false
  if (diff.truncated === true)
    rows.push(
      <div key='truncated' className={classes.diffNote}>
        {t('diff.truncated')}
      </div>,
    )
  for (const [index, hunk] of hunks.entries()) {
    rows.push(
      <div key={`hunk:${index}`} className={classes.hunkHeader}>
        {hunk.header ?? ''}
      </div>,
    )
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
      rows.push(
        <div key={`line:${index}:${lineIndex}`} className={classes.diffLine} data-type={line.t}>
          <span className={classes.gutter}>{oldNumber}</span>
          <span className={classes.gutter}>{newNumber}</span>
          <span className={classes.marker}>{line.t === ' ' ? '' : line.t}</span>
          <span className={classes.code}>{line.text === '' ? ' ' : line.text}</span>
        </div>,
      )
      rendered += 1
    }
    if (clipped) break
  }
  if (clipped)
    rows.push(
      <div key='clipped' className={classes.diffNote}>
        {t('diff.truncated')}
      </div>,
    )
  return rows
}
