/**
 * Field primitives of the plugin settings form: the head every field shares —
 * its label, the mark that it was edited, the control that puts its default
 * back — the segmented choice a field of a few members uses, and the switch a
 * boolean field uses.
 *
 * The page composes these instead of repeating the markup, so a field reads
 * the same way wherever it sits. The boolean field renders the host's native
 * `Switch`; the other controls stay the form's own presentational primitives
 * styled from the host tokens. They render what they are given and report
 * edits; the page's hook owns the draft. Their styles live in the page's one
 * stylesheet.
 */

import { Switch } from '@deepseek-ai/dsh-client-ui-primitives'
import * as React from 'react'
import { cx } from '../styles/cx.ts'
import classes from './PluginSettings.module.css'

/** Props of one field's head. */
interface FieldHeadProps {
  /** Visible label; it also names the control that puts the default back. */
  readonly label: string
  /** Control the label belongs to; a group of choices has none. */
  readonly htmlFor?: string | undefined
  /** Id of the label, for a group of choices to point at with `aria-labelledby`. */
  readonly id?: string | undefined
  /** Whether the field's draft differs from what the Host holds. */
  readonly changed: boolean
  /** Copy of the edited mark. */
  readonly changedLabel: string
  /** Copy of the control that puts the default back. */
  readonly resetLabel: string
  /** Puts the field's default back; omitted while the field holds it. */
  readonly onReset?: (() => void) | undefined
  /** Whether the controls accept input. */
  readonly disabled: boolean
  /** Extra content before the marks, such as a character counter. */
  readonly children?: React.ReactNode
}

/**
 * Render one field's head: the label, an optional counter, the mark that the
 * field was edited and the control that puts its default back. The label
 * carries an id only when a group names itself by it; a label that belongs to
 * a control leaves the control's id alone.
 * @param props - the label, its marks and the reset action.
 * @returns the head element.
 */
export function FieldHead(props: FieldHeadProps): React.ReactElement {
  const label =
    props.htmlFor === undefined ? (
      <span id={props.id} className={classes.aiLabel}>
        {props.label}
      </span>
    ) : (
      <label className={classes.aiLabel} htmlFor={props.htmlFor}>
        {props.label}
      </label>
    )
  return (
    <div className={classes.aiFieldHead}>
      {label}
      {props.children}
      {props.changed ? <span className={classes.aiChanged}>{props.changedLabel}</span> : null}
      {props.onReset === undefined ? null : (
        <button
          type='button'
          className={classes.aiLink}
          disabled={props.disabled}
          // Every field offers the same words, so the control says which field
          // it restores and stays apart from the one that restores them all.
          aria-label={`${props.resetLabel}: ${props.label}`}
          onClick={props.onReset}
        >
          {props.resetLabel}
        </button>
      )}
    </div>
  )
}

/** One member of a segmented choice. */
export interface SegmentOption<Value extends string> {
  /** Value the page receives when this member is chosen. */
  readonly value: Value
  /** Visible member text. */
  readonly label: string
}

/** Props of one segmented choice. */
interface SegmentedFieldProps<Value extends string> {
  /** Name shared by the member radios, which makes them one group. */
  readonly name: string
  /** Id of the label the group is named by. */
  readonly labelId: string
  /** Visible label. */
  readonly label: string
  /** Id of the hint under the members. */
  readonly hintId: string
  /** Hint under the members. */
  readonly hint: string
  /** Chosen member. */
  readonly value: Value
  /** Members in display order. */
  readonly options: readonly SegmentOption<Value>[]
  /** Whether the members accept input. */
  readonly disabled: boolean
  /** Whether the field's draft differs from what the Host holds. */
  readonly changed: boolean
  /** Copy of the edited mark. */
  readonly changedLabel: string
  /** Copy of the control that puts the default back. */
  readonly resetLabel: string
  /** Puts the field's default back; omitted while the field holds it. */
  readonly onReset?: (() => void) | undefined
  /** Report a chosen member. */
  readonly onChange: (value: Value) => void
  /** The group element, for the page to move the focus into it. */
  readonly controlRef?: React.Ref<HTMLDivElement> | undefined
}

/**
 * Render one field whose few members are all shown at once: native radios
 * drawn as a segmented track, so every member is visible, one click chooses
 * one, and the arrow keys walk the group the way a radio group is walked.
 * @param props - the label, the members, the chosen one and the edit actions.
 * @returns the group element.
 */
export function SegmentedField<Value extends string>(
  props: SegmentedFieldProps<Value>,
): React.ReactElement {
  return (
    <div className={classes.aiRow}>
      <FieldHead
        id={props.labelId}
        label={props.label}
        changed={props.changed}
        changedLabel={props.changedLabel}
        resetLabel={props.resetLabel}
        onReset={props.onReset}
        disabled={props.disabled}
      />
      <div
        ref={props.controlRef}
        className={classes.aiSegments}
        role='radiogroup'
        aria-labelledby={props.labelId}
        aria-describedby={props.hintId}
      >
        {props.options.map((option) => (
          <label
            key={option.value}
            className={cx(classes.aiSegment, props.disabled && classes.aiSegmentOff)}
          >
            <input
              className={classes.aiSegmentInput}
              type='radio'
              name={props.name}
              value={option.value}
              checked={option.value === props.value}
              disabled={props.disabled}
              onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                props.onChange(event.target.value as Value)
              }
            />
            <span
              className={cx(
                classes.aiSegmentText,
                option.value === props.value && classes.aiSegmentOn,
              )}
            >
              {option.label}
            </span>
          </label>
        ))}
      </div>
      <p id={props.hintId} className={classes.aiHint}>
        {props.hint}
      </p>
    </div>
  )
}

/** Props of one boolean switch. */
interface SwitchFieldProps {
  /** Id of the label the switch is named by. */
  readonly labelId: string
  /** Visible label. */
  readonly label: string
  /** Id of the hint under the switch. */
  readonly hintId: string
  /** Hint under the switch. */
  readonly hint: string
  /** Whether the switch is on. */
  readonly value: boolean
  /** Visible text of the on state. */
  readonly onText: string
  /** Visible text of the off state. */
  readonly offText: string
  /** Whether the switch accepts input. */
  readonly disabled: boolean
  /** Whether the field's draft differs from what the Host holds. */
  readonly changed: boolean
  /** Copy of the edited mark. */
  readonly changedLabel: string
  /** Copy of the control that puts its default back. */
  readonly resetLabel: string
  /** Puts the field's default back; omitted while the field holds it. */
  readonly onReset?: (() => void) | undefined
  /** Report a new state. */
  readonly onChange: (value: boolean) => void
  /** The wrapper element, for the page to move the focus onto the switch. */
  readonly controlRef?: React.Ref<HTMLDivElement> | undefined
}

/**
 * Render one boolean field as the host's native switch with its on/off text
 * beside it, so Space and Enter toggle it, the label names it and the theme
 * owns its checked and focus appearance.
 * @param props - the label, state, copy and edit actions.
 * @returns the switch row.
 */
export function SwitchField(props: SwitchFieldProps): React.ReactElement {
  return (
    <div className={cx(classes.aiRow, classes.aiSwitchField)}>
      <div className={classes.aiSwitchLine}>
        <FieldHead
          id={props.labelId}
          label={props.label}
          changed={props.changed}
          changedLabel={props.changedLabel}
          resetLabel={props.resetLabel}
          onReset={props.onReset}
          disabled={props.disabled}
        />
        <div ref={props.controlRef} className={classes.aiSwitchRow}>
          <Switch
            checked={props.value}
            onChange={props.onChange}
            label={props.label}
            describedBy={props.hintId}
            disabled={props.disabled}
          />
          <span className={classes.aiSwitchText} aria-hidden='true'>
            {props.value ? props.onText : props.offText}
          </span>
        </div>
      </div>
      <p id={props.hintId} className={classes.aiHint}>
        {props.hint}
      </p>
    </div>
  )
}
