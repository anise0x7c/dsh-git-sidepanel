/**
 * AI commit settings: the form the bundle row's own page shows on DSH's
 * Plugins page, the one that opens from the component's name in the bundle's
 * "Components" section.
 *
 * The page owns the title and chrome; this surface draws the form, the prompt
 * preview and the save controls. All state comes from `useAiCommitSettings`,
 * so the view only renders values and forwards edits. The action buttons stay
 * focusable while they are unavailable: a keyboard user who presses Save keeps
 * the focus where the result is reported instead of losing it to the document.
 */

import * as React from 'react'
import { useId } from 'react'
import controls from '../styles/controls.module.css'
import { cx } from '../styles/cx.ts'
import forms from '../styles/forms.module.css'
import type { AiCommitProviderInfo } from '../types/domain.ts'
import type { ConfigForm, LocaleBinder } from '../types/dsh.ts'
import classes from './AiCommitSettings.module.css'
import type { AiCommitInvalidField } from './ai-commit-settings.ts'
import { useAiCommitSettings } from './useAiCommitSettings.ts'

/** Fields that carry their own note under the control. */
type NotedField = AiCommitInvalidField | 'language' | 'preview' | 'route' | 'scope' | 'title'

/** Props the row's page and the Slot registration supply. */
export interface AiCommitSettingsProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** `page` renders the form; the row's page only asks for a summary while it has no description of its own. */
  readonly view: 'summary' | 'page'
  /**
   * Configuration form of the plugin's loader row. The page passes a `form`
   * of its own, so the registration injects this under another name.
   */
  readonly settingsForm: ConfigForm<unknown>
}

/**
 * Render the AI commit settings for the row's page.
 * @param props - locale binder, requested view and configuration form.
 * @returns the settings form, or null for a view this entry does not fill.
 */
export function AiCommitSettings(props: AiCommitSettingsProps): React.ReactElement | null {
  if (props.view !== 'page') return null
  return <AiCommitSettingsForm t={props.t} settingsForm={props.settingsForm} />
}

/** Props of the form itself. */
interface FormProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Configuration form of the plugin's loader row. */
  readonly settingsForm: ConfigForm<unknown>
}

/**
 * Read one option label, marking the member a field falls back to.
 * @param t - locale binder.
 * @param group - option group, such as `language`.
 * @param value - selected member.
 * @param isDefault - whether the member is the field's default.
 * @returns the member's label.
 */
function optionLabel(t: LocaleBinder, group: string, value: string, isDefault: boolean): string {
  const label = t(`settings.${group}.${value}`)
  return isDefault ? `${label} ${t('settings.default')}` : label
}

/**
 * Render the settings form.
 * @param props - locale binder and configuration form.
 * @returns the form element.
 */
function AiCommitSettingsForm(props: FormProps): React.ReactElement {
  const { t, settingsForm } = props
  const state = useAiCommitSettings({ form: settingsForm })
  const id = useId()
  const { draft, invalid } = state
  const fieldId = (name: NotedField): string => `${id}-${name}`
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
  const selectClass = cx(forms.dialogInput, forms.dialogSelect)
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

  return (
    <section className={classes.aiSettings} aria-labelledby={fieldId('title')}>
      {title}
      <p className={classes.aiDescription}>{t('settings.description')}</p>
      {state.writable ? null : (
        <p className={classes.aiNote} role='status'>
          {t('settings.readOnly')}
        </p>
      )}

      <div className={classes.aiField}>
        <label className={forms.dialogLabel} htmlFor={fieldId('language')}>
          {t('settings.language')}
        </label>
        <select
          id={fieldId('language')}
          className={selectClass}
          value={draft.language}
          disabled={disabled}
          aria-describedby={describedBy('language')}
          onChange={(event: React.ChangeEvent<HTMLSelectElement>) =>
            state.setField('language', event.target.value as typeof draft.language)
          }
        >
          {(['auto', 'zh', 'en'] as const).map((value) => (
            <option key={value} value={value}>
              {optionLabel(t, 'language', value, value === 'auto')}
            </option>
          ))}
        </select>
        <p id={hintId('language')} className={forms.dialogHint}>
          {t('settings.language.hint')}
        </p>
      </div>

      <div className={classes.aiField}>
        <label className={forms.dialogLabel} htmlFor={fieldId('route')}>
          {t('settings.route')}
        </label>
        <select
          id={fieldId('route')}
          className={selectClass}
          value={draft.route}
          disabled={disabled}
          aria-describedby={describedBy('route')}
          onChange={(event: React.ChangeEvent<HTMLSelectElement>) =>
            state.setField('route', event.target.value as typeof draft.route)
          }
        >
          {(['session', 'default', 'custom'] as const).map((value) => (
            <option key={value} value={value}>
              {optionLabel(t, 'route', value, value === 'session')}
            </option>
          ))}
        </select>
        <p id={hintId('route')} className={forms.dialogHint}>
          {t('settings.route.hint')}
        </p>
      </div>

      {draft.route !== 'custom' ? null : state.modelsStatus === 'loading' ? (
        <p className={classes.aiNote} role='status'>
          {t('settings.models.loading')}
        </p>
      ) : (
        <>
          {state.modelsStatus === 'failed' ? (
            <p className={classes.aiNote} role='status'>
              {t('settings.models.failed')}
            </p>
          ) : null}
          <div className={classes.aiField}>
            <label className={forms.dialogLabel} htmlFor={fieldId('provider')}>
              {t('settings.provider')}
            </label>
            {state.providers.length === 0 ? (
              <input
                id={fieldId('provider')}
                className={forms.dialogInput}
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
                className={selectClass}
                value={draft.provider}
                disabled={disabled}
                aria-describedby={describedBy('provider')}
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
              <p id={hintId('provider')} className={forms.dialogHint}>
                {t('settings.provider.hint')}
              </p>
            ) : null}
            {invalidNote('provider')}
          </div>
          <div className={classes.aiField}>
            <label className={forms.dialogLabel} htmlFor={fieldId('model')}>
              {t('settings.model')}
            </label>
            {providerModels.length === 0 ? (
              <input
                id={fieldId('model')}
                className={forms.dialogInput}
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
                className={selectClass}
                value={draft.model}
                disabled={disabled}
                aria-describedby={describedBy('model')}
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
              <p id={hintId('model')} className={forms.dialogHint}>
                {t('settings.model.hint')}
              </p>
            ) : null}
            {invalidNote('model')}
          </div>
        </>
      )}

      <div className={classes.aiField}>
        <label className={forms.dialogLabel} htmlFor={fieldId('scope')}>
          {t('settings.scope')}
        </label>
        <select
          id={fieldId('scope')}
          className={selectClass}
          value={draft.scope}
          disabled={disabled}
          aria-describedby={describedBy('scope')}
          onChange={(event: React.ChangeEvent<HTMLSelectElement>) =>
            state.setField('scope', event.target.value as typeof draft.scope)
          }
        >
          {(['all', 'staged'] as const).map((value) => (
            <option key={value} value={value}>
              {optionLabel(t, 'scope', value, value === 'all')}
            </option>
          ))}
        </select>
        <p id={hintId('scope')} className={forms.dialogHint}>
          {t('settings.scope.hint')}
        </p>
      </div>

      <div className={classes.aiField}>
        <label className={forms.dialogLabel} htmlFor={fieldId('instructions')}>
          {t('settings.instructions')}
        </label>
        <textarea
          id={fieldId('instructions')}
          className={cx(forms.dialogInput, forms.dialogMessage, classes.aiInstructions)}
          value={draft.instructions}
          rows={5}
          disabled={disabled}
          aria-describedby={describedBy('instructions')}
          aria-invalid={tooLong('instructions') ? true : undefined}
          onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) =>
            state.setField('instructions', event.target.value)
          }
        />
        <span className={classes.aiCount}>
          {state.limits === null
            ? t('settings.instructions.countUnknown', {
                n: Array.from(draft.instructions.trim()).length,
              })
            : t('settings.instructions.count', {
                n: Array.from(draft.instructions.trim()).length,
                max: state.limits.instructions,
              })}
        </span>
        <p id={hintId('instructions')} className={forms.dialogHint}>
          {t('settings.instructions.hint')}
        </p>
        {invalidNote('instructions')}
      </div>

      <fieldset className={classes.aiPreview}>
        <legend className={cx(forms.dialogLabel, classes.aiLegend)}>{t('settings.preview')}</legend>
        {state.preview === null ? (
          <p className={classes.aiNote} role='status'>
            {t(state.previewFailed ? 'settings.preview.failed' : 'settings.preview.loading')}{' '}
            {state.previewFailed ? (
              <button type='button' className={controls.linkBtn} onClick={state.retryPreview}>
                {t('settings.preview.retry')}
              </button>
            ) : null}
          </p>
        ) : (
          <>
            <span className={classes.aiPreviewLabel}>{t('settings.preview.system')}</span>
            <textarea
              className={classes.aiPreviewText}
              value={state.preview.system}
              readOnly
              rows={6}
              aria-label={t('settings.preview.system')}
            />
            <span className={classes.aiPreviewLabel}>{t('settings.preview.template')}</span>
            <textarea
              className={classes.aiPreviewText}
              value={state.preview.template}
              readOnly
              rows={6}
              aria-label={t('settings.preview.template')}
            />
          </>
        )}
        <p id={hintId('preview')} className={forms.dialogHint}>
          {t('settings.preview.note')}
        </p>
      </fieldset>

      <div className={classes.aiActions}>
        <button
          type='button'
          className={cx(controls.btn, controls.btnPrimary)}
          aria-disabled={saveBlocked ? 'true' : undefined}
          onClick={() => {
            if (!saveBlocked) state.save()
          }}
        >
          {t(state.saving ? 'settings.saving' : 'settings.save')}
        </button>
        <button
          type='button'
          className={cx(controls.btn, controls.btnGhost)}
          aria-disabled={discardBlocked ? 'true' : undefined}
          onClick={() => {
            if (!discardBlocked) state.discard()
          }}
        >
          {t('settings.discard')}
        </button>
        <button
          type='button'
          className={cx(controls.btn, controls.btnGhost)}
          aria-disabled={resetBlocked ? 'true' : undefined}
          onClick={() => {
            if (resetBlocked) return
            if (state.resetArmed) state.reset()
            else state.armReset()
          }}
        >
          {t(state.resetArmed ? 'settings.resetConfirm' : 'settings.reset')}
        </button>
      </div>
      {state.resetArmed ? (
        <p className={classes.aiNote} role='status'>
          {t('settings.resetHint')}
        </p>
      ) : null}
      {state.dirty ? (
        <p className={classes.aiNote} role='status'>
          {t('settings.unsaved')}
        </p>
      ) : null}
      {state.notice === null ? null : (
        <p className={classes.aiNote} role='status'>
          {t(state.notice === 'saved' ? 'settings.saved' : 'settings.resetDone')}
        </p>
      )}
      {state.failure === null ? null : (
        <p className={classes.aiFailure} role='alert'>
          {t(state.failure)}
        </p>
      )}
    </section>
  )
}
