/**
 * Plugin settings: the form on the bundle detail page's Settings tab, and on
 * the component row's own page on hosts that predate that tab. It covers the
 * diff display preference beside the AI commit message settings.
 *
 * The page owns the title and chrome; this surface draws the form, the prompt
 * preview and the save controls. All state comes from `usePluginSettings`,
 * so the view only renders values and forwards edits.
 *
 * The layout reads in three moves: the fields the user edits on the left, the
 * prompt they produce beside them, and one action bar under both that stays
 * in reach while the page scrolls. Every field shows whether it was edited
 * and offers to put its default back, a field of a few members is a segmented
 * choice rather than a menu, and the preview shows one block at a time.
 *
 * The action buttons stay focusable while they are unavailable: a keyboard
 * user who presses Save keeps the focus where the result is reported instead
 * of losing it to the document. Ctrl/Cmd+S saves from anywhere in the form
 * and Escape drops a pending restore.
 */

import * as React from 'react'
import { useId, useRef, useState } from 'react'
import { ChevronRightIcon } from '../icons.tsx'
import { showsPluginSettings } from '../settings-target.ts'
import { cx } from '../styles/cx.ts'
import foundation from '../styles/foundation.module.css'
import type { AiCommitPromptPreview, AiCommitProviderInfo } from '../types/domain.ts'
import type { ConfigForm, LocaleBinder, PluginsSubject } from '../types/dsh.ts'
import { FieldHead, SegmentedField, SwitchField } from './fields.tsx'
import classes from './PluginSettings.module.css'
import {
  type AiCommitInvalid,
  type AiCommitInvalidField,
  isDefaultField,
  PLUGIN_SETTINGS_DEFAULTS,
  type PluginSettings as PluginSettingsValue,
  sameField,
  storedLength,
} from './plugin-settings.ts'
import { type PluginSettingsNotice, usePluginSettings } from './usePluginSettings.ts'

/** Fields that carry a note under the control. */
type NotedField =
  | AiCommitInvalidField
  | 'language'
  | 'lineWrap'
  | 'preview'
  | 'route'
  | 'scope'
  | 'title'

/** Members of the three fields that are chosen from a short list. */
const LANGUAGES = ['auto', 'zh', 'en'] as const
const ROUTES = ['session', 'default', 'custom'] as const
const SCOPES = ['all', 'staged'] as const

/** Blocks of the prompt preview, in display order. */
const PREVIEW_TABS = ['system', 'template'] as const

/** Block of the prompt preview the page shows. */
type PreviewTab = (typeof PREVIEW_TABS)[number]

/** Settings sections that can be unfolded. */
type SettingsGroup = 'diff' | 'content' | 'model' | 'preview'

/** Every section starts folded so the page opens as a short outline. */
const CLOSED_GROUPS: Record<SettingsGroup, boolean> = {
  diff: false,
  content: false,
  model: false,
  preview: false,
}

/** Props the Settings tab and the legacy row page supply. */
export interface PluginSettingsProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /**
   * Configuration form of the plugin's loader row. The legacy page passes a
   * `form` of its own, so the registration injects this under another name.
   */
  readonly settingsForm: ConfigForm<unknown>
  /**
   * Subject of the open bundle detail page on hosts with the Settings tab.
   * Absent on the legacy component row page.
   */
  readonly subject?: PluginsSubject
  /**
   * Requested view on the legacy component row page: `page` renders the form,
   * `summary` only supplies the one-liner when the package has no description.
   */
  readonly view?: 'summary' | 'page'
}

/**
 * Render the plugin settings for the Plugins surface that owns them.
 * @param props - locale binder, owning surface and configuration form.
 * @returns the settings form, or null for a surface this entry does not fill.
 */
export function PluginSettings(props: PluginSettingsProps): React.ReactElement | null {
  if (!showsPluginSettings(props)) return null
  return <PluginSettingsForm t={props.t} settingsForm={props.settingsForm} />
}

/** Props of the form itself. */
interface FormProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Configuration form of the plugin's loader row. */
  readonly settingsForm: ConfigForm<unknown>
}

/** Props of the prompt preview. */
interface PromptPreviewProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Base id of the tab list and the panel it controls. */
  readonly id: string
  /** Block the page shows. */
  readonly tab: PreviewTab
  /** Show another block. */
  readonly onTab: (tab: PreviewTab) => void
  /** Prompt the draft produces, or null while it is unknown. */
  readonly preview: AiCommitPromptPreview | null
  /** Whether the last preview request failed. */
  readonly failed: boolean
  /** Ask for the preview again. */
  readonly onRetry: () => void
}

/** Props of the line that reports what the form is doing. */
interface StatusLineProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Id of the line, which the save control is described by. */
  readonly id: string
  /** Locale key of the last failed write, or null. */
  readonly failure: string | null
  /** Whether a restore is waiting for its confirmation. */
  readonly resetArmed: boolean
  /** Whether the draft differs from the saved settings. */
  readonly dirty: boolean
  /** The field the Host would refuse, or null. */
  readonly invalid: AiCommitInvalid | null
  /** What the last successful write did, or null. */
  readonly notice: PluginSettingsNotice | null
  /** Drop the pending restore confirmation. */
  readonly onCancelReset: () => void
}

/** Props of one foldable settings section. */
interface GroupProps {
  /** Base id of the heading and the panel it controls. */
  readonly id: string
  /** Id of the heading that names the section. */
  readonly titleId: string
  /** Visible section heading. */
  readonly title: string
  /** Whether the section shows its card. */
  readonly open: boolean
  /** Fold or unfold the section. */
  readonly onToggle: () => void
  /** The section's fields. */
  readonly children: React.ReactNode
}

/**
 * Render one foldable section: its heading is the disclosure button and its
 * card is rendered only while the section is open, so a folded section takes
 * no focus and no reading order.
 * @param props - the heading, open state and fields.
 * @returns the section with its disclosure heading.
 */
function SettingsGroup(props: GroupProps): React.ReactElement {
  const panelId = `${props.id}-panel`
  return (
    <section className={classes.aiGroup} aria-labelledby={props.titleId}>
      <h5 id={props.titleId} className={classes.aiGroupTitle}>
        <button
          type='button'
          className={classes.aiGroupToggle}
          aria-expanded={props.open}
          aria-controls={panelId}
          onClick={props.onToggle}
        >
          <span className={foundation.chevron} data-open={props.open ? 'true' : 'false'}>
            <ChevronRightIcon size={12} />
          </span>
          <span className={classes.aiGroupLabel}>{props.title}</span>
        </button>
      </h5>
      {props.open ? (
        <div id={panelId} className={classes.aiCard}>
          {props.children}
        </div>
      ) : null}
    </section>
  )
}

/**
 * Render the prompt the draft produces: one block at a time, chosen through a
 * tab list the arrow keys walk. The block is a read-only field, which makes it
 * reachable, scrollable and selectable from the keyboard without a focus stop
 * the page has to fake.
 * @param props - the shown block, the preview and the retry action.
 * @returns the preview's tab list, panel and note.
 */
function PromptPreview(props: PromptPreviewProps): React.ReactElement {
  const { t, id, tab } = props
  const tabs = useRef<Record<PreviewTab, HTMLButtonElement | null>>({
    system: null,
    template: null,
  })
  const show = (next: PreviewTab): void => {
    props.onTab(next)
    // The walk keys keep the focus on the tab the user moved to.
    tabs.current[next]?.focus()
  }
  const onKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>): void => {
    const index = PREVIEW_TABS.indexOf(tab)
    const count = PREVIEW_TABS.length
    const step =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? -1
          : 0
    const target =
      step !== 0
        ? PREVIEW_TABS[(index + step + count) % count]
        : event.key === 'Home'
          ? PREVIEW_TABS[0]
          : event.key === 'End'
            ? PREVIEW_TABS[count - 1]
            : undefined
    if (target === undefined || target === tab) return
    event.preventDefault()
    show(target)
  }
  const label = t(`settings.preview.${tab}`)
  return (
    <>
      <div className={classes.aiTabs} role='tablist' aria-label={t('settings.preview')}>
        {PREVIEW_TABS.map((member) => (
          <button
            key={member}
            ref={(node: HTMLButtonElement | null) => {
              tabs.current[member] = node
            }}
            type='button'
            role='tab'
            id={`${id}-${member}`}
            aria-selected={member === tab}
            aria-controls={`${id}-panel`}
            tabIndex={member === tab ? 0 : -1}
            className={cx(classes.aiTab, member === tab && classes.aiTabOn)}
            onClick={() => {
              if (member !== tab) show(member)
            }}
            onKeyDown={onKeyDown}
          >
            {t(`settings.preview.${member}`)}
          </button>
        ))}
      </div>
      <div
        id={`${id}-panel`}
        className={classes.aiPreviewPanel}
        role='tabpanel'
        aria-labelledby={`${id}-${tab}`}
      >
        {props.preview === null ? (
          <p className={classes.aiNote} role='status'>
            {t(props.failed ? 'settings.preview.failed' : 'settings.preview.loading')}{' '}
            {props.failed ? (
              <button type='button' className={classes.aiLink} onClick={props.onRetry}>
                {t('settings.preview.retry')}
              </button>
            ) : null}
          </p>
        ) : (
          <textarea
            className={classes.aiPreviewText}
            value={props.preview[tab]}
            readOnly
            rows={10}
            aria-label={label}
          />
        )}
      </div>
      <p id={`${id}-note`} className={classes.aiHint}>
        {t('settings.preview.note')}
      </p>
    </>
  )
}

/**
 * Render the one line that reports what the form is doing. A failed write
 * outranks a pending restore, which outranks a draft the Host would refuse,
 * which outranks unsaved edits, which outranks the last successful write; the
 * line keeps its place when it says nothing, so the action bar does not jump.
 * It is also what the save control is described by, so a save that is
 * unavailable says why where the keyboard already is.
 * @param props - the reported state and the action that cancels a restore.
 * @returns the status line.
 */
function StatusLine(props: StatusLineProps): React.ReactElement {
  const { t, failure, resetArmed, dirty, invalid, notice } = props
  const key =
    failure ??
    (resetArmed
      ? 'settings.resetHint'
      : invalid !== null
        ? 'settings.cannotSave'
        : dirty
          ? 'settings.unsaved'
          : notice === 'saved'
            ? 'settings.saved'
            : notice === 'reset'
              ? 'settings.resetDone'
              : null)
  const tone =
    failure !== null
      ? classes.aiStatusError
      : resetArmed || invalid !== null || dirty
        ? classes.aiStatusWarn
        : classes.aiStatusOk
  return (
    <p
      id={props.id}
      className={cx(classes.aiStatus, tone)}
      role={failure !== null ? 'alert' : 'status'}
    >
      {key === null ? null : t(key)}
      {key === 'settings.cannotSave' && invalid !== null
        ? ` ${t(`settings.invalid.${invalid.field}.${invalid.reason}`)}`
        : null}
      {resetArmed ? (
        <button type='button' className={classes.aiLink} onClick={props.onCancelReset}>
          {t('settings.resetCancel')}
        </button>
      ) : null}
    </p>
  )
}

/**
 * Render the settings form.
 * @param props - locale binder and configuration form.
 * @returns the form element.
 */
function PluginSettingsForm(props: FormProps): React.ReactElement {
  const { t, settingsForm } = props
  const state = usePluginSettings({ form: settingsForm })
  const id = useId()
  const [previewTab, setPreviewTab] = useState<PreviewTab>('system')
  const [openGroups, setOpenGroups] = useState<Record<SettingsGroup, boolean>>(CLOSED_GROUPS)
  const controls = useRef<Partial<Record<keyof PluginSettingsValue, HTMLElement | null>>>({})
  const { draft, saved, invalid } = state
  const fieldId = (name: NotedField | 'group-content' | 'group-diff' | 'group-model'): string =>
    `${id}-${name}`
  const hintId = (name: NotedField): string => `${id}-${name}-hint`
  const invalidId = (name: NotedField): string => `${id}-${name}-invalid`
  const describedBy = (name: NotedField, hint = true): string | undefined => {
    const ids = [hint ? hintId(name) : null, invalid?.field === name ? invalidId(name) : null]
    const joined = ids.filter((value): value is string => value !== null).join(' ')
    return joined === '' ? undefined : joined
  }
  const invalidNote = (name: AiCommitInvalidField): React.ReactElement | null =>
    invalid?.field === name ? (
      <p
        id={invalidId(name)}
        className={invalid.reason === 'long' ? classes.aiInvalid : classes.aiNote}
      >
        {t(`settings.invalid.${name}.${invalid.reason}`)}
      </p>
    ) : null
  const title = (
    <h4 id={fieldId('title')} className={classes.aiTitle}>
      {t('settings.title')}
    </h4>
  )

  if (state.status !== 'ready') {
    return (
      <section
        className={classes.aiSettings}
        aria-labelledby={fieldId('title')}
        aria-busy={state.status === 'loading'}
      >
        {title}
        <p className={classes.aiNote} role='status'>
          {t(state.status === 'loading' ? 'settings.loading' : 'settings.unavailable')}
        </p>
      </section>
    )
  }

  const disabled = state.saving || !state.writable
  const saveBlocked = disabled || !state.dirty || invalid !== null
  const discardBlocked = disabled || !state.dirty
  const resetBlocked = disabled || (!state.overridden && !state.dirty)
  const changed = (field: keyof PluginSettingsValue): boolean => !sameField(draft, saved, field)
  const controlRef =
    <Field extends keyof PluginSettingsValue>(field: Field) =>
    (node: HTMLElement | null): void => {
      controls.current[field] = node
    }
  const resetField = <Field extends keyof PluginSettingsValue>(
    field: Field,
  ): (() => void) | undefined =>
    disabled || isDefaultField(draft, field)
      ? undefined
      : () => {
          const value = PLUGIN_SETTINGS_DEFAULTS[field]
          state.setField(field, value)
          // The control that put the default back leaves with it, so the
          // keyboard moves to the field it just changed: the member that now
          // holds the default, the host switch, or the control itself.
          const node = controls.current[field] ?? null
          const member =
            node === null
              ? null
              : node.querySelector<HTMLElement>(`input[value="${String(value)}"]`)
          const switchControl =
            node === null ? null : node.querySelector<HTMLElement>('[role="switch"]')
          const target = member ?? switchControl ?? node
          if (target !== null) target.focus()
        }
  const onBlur = (event: React.FocusEvent<HTMLElement>): void => {
    // A pending restore is a loaded control; leaving the form takes the
    // finger off it.
    if (state.resetArmed && !event.currentTarget.contains(event.relatedTarget as Node | null)) {
      state.disarmReset()
    }
  }
  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>): void => {
    if (event.key === 'Escape') {
      if (state.resetArmed) state.disarmReset()
      return
    }
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 's') {
      event.preventDefault()
      if (!saveBlocked) state.save()
    }
  }
  const option = <Value extends string>(group: string, value: Value) => ({
    value,
    label: t(`settings.${group}.${value}`),
  })
  const providerModels =
    state.providers.find((provider) => provider.id === draft.provider)?.models ?? []
  const unlisted = (
    name: 'model' | 'provider',
    listed: readonly { readonly id: string }[],
  ): React.ReactElement | null =>
    draft[name] !== '' && !listed.some((entry) => entry.id === draft[name]) ? (
      <option value={draft[name]}>{t(`settings.${name}.unlisted`, { id: draft[name] })}</option>
    ) : null
  const tooLong = (name: AiCommitInvalidField): boolean =>
    invalid?.field === name && invalid.reason === 'long'
  const counted = storedLength(draft.instructions)
  const toggleGroup = (group: SettingsGroup): void => {
    setOpenGroups((current) => ({ ...current, [group]: !current[group] }))
  }

  return (
    <section
      className={classes.aiSettings}
      aria-labelledby={fieldId('title')}
      onKeyDown={onKeyDown}
      onBlur={onBlur}
    >
      <header className={classes.aiHead}>
        {title}
        <p className={classes.aiDescription}>{t('settings.description')}</p>
      </header>
      {state.writable ? null : (
        <p className={classes.aiBanner} role='status'>
          {t('settings.readOnly')}
        </p>
      )}

      <div className={classes.aiBody}>
        <div className={classes.aiMain}>
          <SettingsGroup
            id={fieldId('group-diff')}
            titleId={fieldId('group-diff')}
            title={t('settings.group.diff')}
            open={openGroups.diff}
            onToggle={() => toggleGroup('diff')}
          >
            <SwitchField
              labelId={fieldId('lineWrap')}
              label={t('settings.diff.lineWrap')}
              hintId={hintId('lineWrap')}
              hint={t('settings.diff.lineWrap.hint')}
              value={draft.lineWrap}
              onText={t('settings.switch.on')}
              offText={t('settings.switch.off')}
              disabled={disabled}
              changed={changed('lineWrap')}
              changedLabel={t('settings.changed')}
              resetLabel={t('settings.fieldReset')}
              onReset={resetField('lineWrap')}
              onChange={(value) => state.setField('lineWrap', value)}
              controlRef={controlRef('lineWrap')}
            />
          </SettingsGroup>

          <SettingsGroup
            id={fieldId('group-content')}
            titleId={fieldId('group-content')}
            title={t('settings.group.content')}
            open={openGroups.content}
            onToggle={() => toggleGroup('content')}
          >
            <SegmentedField
              name={fieldId('language')}
              labelId={fieldId('language')}
              label={t('settings.language')}
              hintId={hintId('language')}
              hint={t('settings.language.hint')}
              value={draft.language}
              options={LANGUAGES.map((value) => option('language', value))}
              disabled={disabled}
              changed={changed('language')}
              changedLabel={t('settings.changed')}
              resetLabel={t('settings.fieldReset')}
              onReset={resetField('language')}
              onChange={(value) => state.setField('language', value)}
              controlRef={controlRef('language')}
            />
            <SegmentedField
              name={fieldId('scope')}
              labelId={fieldId('scope')}
              label={t('settings.scope')}
              hintId={hintId('scope')}
              hint={t('settings.scope.hint')}
              value={draft.scope}
              options={SCOPES.map((value) => option('scope', value))}
              disabled={disabled}
              changed={changed('scope')}
              changedLabel={t('settings.changed')}
              resetLabel={t('settings.fieldReset')}
              onReset={resetField('scope')}
              onChange={(value) => state.setField('scope', value)}
              controlRef={controlRef('scope')}
            />
            <div className={classes.aiRow}>
              <FieldHead
                htmlFor={fieldId('instructions')}
                label={t('settings.instructions')}
                changed={changed('instructions')}
                changedLabel={t('settings.changed')}
                resetLabel={t('settings.fieldReset')}
                onReset={resetField('instructions')}
                disabled={disabled}
              >
                <span className={classes.aiCount}>
                  {state.limits === null
                    ? t('settings.instructions.countUnknown', { n: counted })
                    : t('settings.instructions.count', {
                        n: counted,
                        max: state.limits.instructions,
                      })}
                </span>
              </FieldHead>
              <textarea
                id={fieldId('instructions')}
                ref={controlRef('instructions')}
                className={cx(classes.aiInput, classes.aiTextarea)}
                value={draft.instructions}
                rows={5}
                disabled={disabled}
                aria-describedby={describedBy('instructions')}
                aria-invalid={tooLong('instructions') ? true : undefined}
                onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) =>
                  state.setField('instructions', event.target.value)
                }
              />
              <p id={hintId('instructions')} className={classes.aiHint}>
                {t('settings.instructions.hint')}
              </p>
              {invalidNote('instructions')}
            </div>
          </SettingsGroup>

          <SettingsGroup
            id={fieldId('group-model')}
            titleId={fieldId('group-model')}
            title={t('settings.group.model')}
            open={openGroups.model}
            onToggle={() => toggleGroup('model')}
          >
            <SegmentedField
              name={fieldId('route')}
              labelId={fieldId('route')}
              label={t('settings.route')}
              hintId={hintId('route')}
              hint={t(`settings.route.hint.${draft.route}`)}
              value={draft.route}
              options={ROUTES.map((value) => option('route', value))}
              disabled={disabled}
              changed={changed('route')}
              changedLabel={t('settings.changed')}
              resetLabel={t('settings.fieldReset')}
              onReset={resetField('route')}
              onChange={(value) => state.setField('route', value)}
              controlRef={controlRef('route')}
            />
            {draft.route !== 'custom' ? null : state.modelsStatus === 'loading' ? (
              <p className={cx(classes.aiRow, classes.aiNote)} role='status'>
                {t('settings.models.loading')}
              </p>
            ) : (
              <div className={cx(classes.aiRow, classes.aiPair)}>
                {state.modelsStatus === 'failed' ? (
                  <p className={classes.aiNote} role='status'>
                    {t('settings.models.failed')}
                  </p>
                ) : null}
                <div className={classes.aiField}>
                  <FieldHead
                    htmlFor={fieldId('provider')}
                    label={t('settings.provider')}
                    changed={changed('provider')}
                    changedLabel={t('settings.changed')}
                    resetLabel={t('settings.fieldReset')}
                    onReset={resetField('provider')}
                    disabled={disabled}
                  />
                  {state.providers.length === 0 ? (
                    <input
                      id={fieldId('provider')}
                      ref={controlRef('provider')}
                      className={classes.aiInput}
                      value={draft.provider}
                      spellCheck={false}
                      disabled={disabled}
                      aria-describedby={describedBy('provider')}
                      aria-invalid={tooLong('provider') ? true : undefined}
                      onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                        state.setField('provider', event.target.value)
                      }
                    />
                  ) : (
                    <select
                      id={fieldId('provider')}
                      ref={controlRef('provider')}
                      className={cx(classes.aiInput, classes.aiSelect)}
                      value={draft.provider}
                      disabled={disabled}
                      aria-describedby={describedBy('provider', false)}
                      onChange={(event: React.ChangeEvent<HTMLSelectElement>) => {
                        // A model belongs to its provider: switching the route starts
                        // the model choice over instead of carrying a foreign id.
                        state.setField('provider', event.target.value)
                        state.setField('model', '')
                      }}
                    >
                      <option value=''>{t('settings.provider.choose')}</option>
                      {unlisted('provider', state.providers)}
                      {state.providers.map((provider: AiCommitProviderInfo) => (
                        <option key={provider.id} value={provider.id}>
                          {provider.name}
                        </option>
                      ))}
                    </select>
                  )}
                  {state.providers.length === 0 ? (
                    <p id={hintId('provider')} className={classes.aiHint}>
                      {t('settings.provider.hint')}
                    </p>
                  ) : null}
                  {invalidNote('provider')}
                </div>
                <div className={classes.aiField}>
                  <FieldHead
                    htmlFor={fieldId('model')}
                    label={t('settings.model')}
                    changed={changed('model')}
                    changedLabel={t('settings.changed')}
                    resetLabel={t('settings.fieldReset')}
                    onReset={resetField('model')}
                    disabled={disabled}
                  />
                  {providerModels.length === 0 ? (
                    <input
                      id={fieldId('model')}
                      ref={controlRef('model')}
                      className={classes.aiInput}
                      value={draft.model}
                      spellCheck={false}
                      disabled={disabled}
                      aria-describedby={describedBy('model')}
                      aria-invalid={tooLong('model') ? true : undefined}
                      onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                        state.setField('model', event.target.value)
                      }
                    />
                  ) : (
                    <select
                      id={fieldId('model')}
                      ref={controlRef('model')}
                      className={cx(classes.aiInput, classes.aiSelect)}
                      value={draft.model}
                      disabled={disabled}
                      aria-describedby={describedBy('model', false)}
                      onChange={(event: React.ChangeEvent<HTMLSelectElement>) =>
                        state.setField('model', event.target.value)
                      }
                    >
                      <option value=''>{t('settings.model.choose')}</option>
                      {unlisted('model', providerModels)}
                      {providerModels.map((model) => (
                        <option key={model.id} value={model.id}>
                          {model.name}
                        </option>
                      ))}
                    </select>
                  )}
                  {providerModels.length === 0 ? (
                    <p id={hintId('model')} className={classes.aiHint}>
                      {t('settings.model.hint')}
                    </p>
                  ) : null}
                  {invalidNote('model')}
                </div>
              </div>
            )}
          </SettingsGroup>
        </div>

        <aside className={classes.aiAside}>
          <SettingsGroup
            id={fieldId('preview')}
            titleId={fieldId('preview')}
            title={t('settings.preview')}
            open={openGroups.preview}
            onToggle={() => toggleGroup('preview')}
          >
            <PromptPreview
              t={t}
              id={fieldId('preview')}
              tab={previewTab}
              onTab={setPreviewTab}
              preview={state.preview}
              failed={state.previewFailed}
              onRetry={state.retryPreview}
            />
          </SettingsGroup>
        </aside>
      </div>

      <footer className={classes.aiFooter}>
        <StatusLine
          t={t}
          id={`${id}-status`}
          failure={state.failure}
          resetArmed={state.resetArmed}
          dirty={state.dirty}
          invalid={invalid}
          notice={state.notice}
          onCancelReset={state.disarmReset}
        />
        <div className={classes.aiActions}>
          <button
            type='button'
            className={cx(
              classes.aiBtn,
              state.resetArmed ? classes.aiBtnDanger : classes.aiBtnGhost,
            )}
            aria-disabled={resetBlocked ? 'true' : undefined}
            onClick={() => {
              if (resetBlocked) return
              if (state.resetArmed) state.reset()
              else state.armReset()
            }}
          >
            {t(state.resetArmed ? 'settings.resetConfirm' : 'settings.reset')}
          </button>
          <button
            type='button'
            className={cx(classes.aiBtn, classes.aiBtnGhost)}
            aria-disabled={discardBlocked ? 'true' : undefined}
            onClick={() => {
              if (!discardBlocked) state.discard()
            }}
          >
            {t('settings.discard')}
          </button>
          <button
            type='button'
            className={cx(classes.aiBtn, classes.aiBtnPrimary)}
            title={t('settings.saveTitle')}
            aria-disabled={saveBlocked ? 'true' : undefined}
            aria-describedby={`${id}-status`}
            onClick={() => {
              if (!saveBlocked) state.save()
            }}
          >
            {t(state.saving ? 'settings.saving' : 'settings.save')}
          </button>
        </div>
      </footer>
    </section>
  )
}
