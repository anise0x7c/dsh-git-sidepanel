/**
 * One selectable column of the toolbar picker: counted heading, bounded
 * scrolling list and a roving tab stop over its available rows, moved with
 * arrows, Home and End.
 */

import * as React from 'react'
import { useRef, useState } from 'react'
import { CheckIcon } from '../../icons.tsx'
import controls from '../../styles/controls.module.css'
import { cx } from '../../styles/cx.ts'
import picker from './PickerPanel.module.css'

/** One selectable row of a picker column. */
export interface PickerRowItem {
  readonly kind: 'row'
  readonly key: string
  readonly label: string
  /** Dimmed secondary text, or null. */
  readonly hint: string | null
  readonly title: string
  readonly icon: React.ReactNode
  /** Whether the applied repository or branch is this row. */
  readonly current: boolean
  /**
   * Whether the row itself is unavailable, such as the checked-out branch.
   * The column's write lock disables every row separately.
   */
  readonly disabled: boolean
  readonly select: () => void
}

/** One non-selectable group label inside a column. */
export interface PickerHeadingItem {
  readonly kind: 'heading'
  readonly key: string
  readonly label: string
}

/** One entry of a picker column, in display order. */
export type PickerItem = PickerRowItem | PickerHeadingItem

/** One column's rows, notes and count. */
export interface PickerColumnContent {
  readonly items: readonly PickerItem[]
  readonly notes: readonly React.ReactNode[]
  readonly tailNotes: readonly React.ReactNode[]
  readonly count: number | null
}

/** Props of one picker column. */
export interface PickerColumnProps {
  /** Accessible name of the column's group. */
  readonly label: string
  /** Visible column heading. */
  readonly heading: string
  /** Number of selectable rows, or null while the list is unavailable. */
  readonly count: number | null
  /** Rows and group labels in display order. */
  readonly items: readonly PickerItem[]
  /** Notes rendered above the rows. */
  readonly notes: readonly React.ReactNode[]
  /** Notes rendered below the rows. */
  readonly tailNotes: readonly React.ReactNode[]
  /** Whether a running write disables every row. */
  readonly disabled: boolean
  /** Filter field that ArrowUp from the first row returns to. */
  readonly filterRef: React.RefObject<HTMLInputElement | null>
  /** List element the filter's ArrowDown enters. */
  readonly listRef: React.RefObject<HTMLDivElement | null>
}

/** Props of one inline picker note. */
export interface PickerNoteProps {
  /** Note text. */
  readonly text: string
  /** Retry action and its localized label, or null for a plain note. */
  readonly retry?: { readonly label: string; readonly run: () => void } | null
}

/**
 * Render one note with an optional retry action.
 * @param props - note text and optional retry.
 * @returns the note element.
 */
export function PickerNote(props: PickerNoteProps): React.ReactElement {
  const retry = props.retry ?? null
  return (
    <div className={picker.pickerNote}>
      <span className={picker.pickerNoteText} title={props.text}>
        {props.text}
      </span>
      {retry === null ? null : (
        <button type='button' className={controls.linkBtn} onClick={retry.run}>
          {retry.label}
        </button>
      )}
    </div>
  )
}

/**
 * Render one column: a counted heading and a bounded list whose available rows
 * are one tab stop. The arrow keys, Home and End move the active row, skipping
 * unavailable rows, and ArrowUp from the first available row returns to the
 * filter field. A column with no available row keeps no tab stop.
 * @param props - column props.
 * @returns the column element.
 */
export function PickerColumn(props: PickerColumnProps): React.ReactElement {
  const [active, setActive] = useState(0)
  const rowRefs = useRef<(HTMLButtonElement | null)[]>([])
  const rows: number[] = []
  const positions: number[] = []
  props.items.forEach((item, index) => {
    if (item.kind !== 'row') return
    positions[index] = rows.length
    rows.push(index)
  })
  const rowDisabled = (ordinal: number): boolean => {
    const item = props.items[rows[ordinal] ?? -1]
    if (item === undefined || item.kind !== 'row') return true
    return props.disabled || item.disabled
  }
  const available: number[] = []
  rows.forEach((_, ordinal) => {
    if (!rowDisabled(ordinal)) available.push(ordinal)
  })
  const resolveActive = (wanted: number): number => {
    if (available.length === 0) return -1
    const current = available.find((ordinal) => ordinal >= wanted)
    return current ?? available[available.length - 1] ?? -1
  }
  const clamped = rows.length === 0 ? 0 : Math.min(active, rows.length - 1)
  const activeOrdinal = resolveActive(clamped)
  const move = (event: React.KeyboardEvent<HTMLElement>, ordinal: number): void => {
    let next: number
    if (event.key === 'ArrowDown') {
      const current = available.indexOf(ordinal)
      const nextIndex = current < 0 ? 0 : Math.min(current + 1, available.length - 1)
      next = available[nextIndex] ?? -1
    } else if (event.key === 'ArrowUp') {
      const current = available.indexOf(ordinal)
      if (current <= 0) {
        event.preventDefault()
        if (available.length === 0) return
        props.filterRef.current?.focus()
        return
      }
      next = available[current - 1] ?? -1
    } else if (event.key === 'Home') {
      next = available[0] ?? -1
    } else if (event.key === 'End') {
      next = available[available.length - 1] ?? -1
    } else {
      return
    }
    event.preventDefault()
    if (next < 0) return
    setActive(next)
    rowRefs.current[next]?.focus()
  }
  return (
    <fieldset
      className={picker.pickerSection}
      aria-label={props.label}
      aria-busy={props.disabled ? 'true' : undefined}
    >
      <div className={picker.pickerHeading}>
        <span className={picker.pickerHeadingLabel} title={props.heading}>
          {props.heading}
        </span>
        {props.count === null ? null : <span className={picker.pickerCount}>{props.count}</span>}
      </div>
      <div className={picker.pickerList} ref={props.listRef}>
        {props.notes}
        {props.items.map((item, index) => {
          if (item.kind === 'heading') {
            return (
              <div key={item.key} className={picker.pickerGroup} title={item.label}>
                {item.label}
              </div>
            )
          }
          const ordinal = positions[index] ?? 0
          return (
            <button
              key={item.key}
              type='button'
              className={cx(controls.row, controls.rowButton, picker.pickerRow)}
              title={item.title}
              aria-current={item.current ? 'true' : undefined}
              tabIndex={ordinal === activeOrdinal ? 0 : -1}
              disabled={props.disabled || item.disabled}
              data-picker-row=''
              ref={(node) => {
                rowRefs.current[ordinal] = node
              }}
              onFocus={() => {
                setActive(ordinal)
              }}
              onKeyDown={(event) => {
                move(event, ordinal)
              }}
              onClick={() => {
                setActive(ordinal)
                item.select()
              }}
            >
              <span className={picker.pickerIcon}>{item.icon}</span>
              <span className={picker.pickerName}>{item.label}</span>
              {item.hint === null ? null : <span className={picker.pickerPath}>{item.hint}</span>}
              <span className={picker.pickerCheck}>
                {item.current ? <CheckIcon size={12} /> : null}
              </span>
            </button>
          )
        })}
        {props.tailNotes}
      </div>
    </fieldset>
  )
}
