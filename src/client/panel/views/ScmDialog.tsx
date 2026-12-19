/**
 * Source Control forms: clone, create a branch from a chosen ref, rename the
 * current branch and delete one tag from one remote.
 *
 * The forms reuse the shared floating operation panel, so they keep its
 * nonmodal layer, scrolling body, wrapping footer and Escape/IME behavior. The
 * owning hook keeps every value and runs the write; this view only reports
 * edits and the submit intent.
 */

import * as React from 'react'
import { useId, useRef } from 'react'
import { cx } from '../../styles/cx.ts'
import forms from '../../styles/forms.module.css'
import type { InitLicense, InitObjectFormat } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import { FloatingPanel, isCompositionKey } from '../FloatingPanel.tsx'
import {
  INIT_LICENSES,
  INIT_OBJECT_FORMATS,
  type InitDialogValues,
  type ScmDialogState,
} from '../scm-dialog.ts'

/** Locale key of each object hash algorithm choice. */
const OBJECT_FORMAT_LABEL_KEYS: Readonly<Record<InitObjectFormat, string>> = {
  sha1: 'scm.initObjectFormatSha1',
  sha256: 'scm.initObjectFormatSha256',
}

/** Locale key of each license choice. */
const LICENSE_LABEL_KEYS: Readonly<Record<InitLicense, string>> = {
  none: 'scm.initLicenseNone',
  MIT: 'scm.initLicenseMit',
  'Apache-2.0': 'scm.initLicenseApache',
  'GPL-3.0-only': 'scm.initLicenseGpl',
  'BSD-3-Clause': 'scm.initLicenseBsd',
}

/** Props of the Source Control forms. */
export interface ScmDialogProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Open form and its current values. */
  readonly dialog: ScmDialogState
  /** Running operation name, or null while the form is editable. */
  readonly busyName: string | null
  /** Edit the clone URL. */
  readonly onUrlChange: (url: string) => void
  /** Edit the clone folder. */
  readonly onPathChange: (path: string) => void
  /** Edit one New Repository form field. */
  readonly onInitChange: (patch: Partial<InitDialogValues>) => void
  /** Edit the create-branch-from or rename-branch name. */
  readonly onNameChange: (name: string) => void
  /** Edit the tag of the Delete Remote Tag form. */
  readonly onTagChange: (tag: string) => void
  /** Edit the ref of the Checkout Commit form. */
  readonly onRefChange: (ref: string) => void
  /** Close without running Git. */
  readonly onCancel: () => void
  /** Submit the open form. */
  readonly onSubmit: () => void
}

/** Render the open Source Control form. */
export function ScmDialog(props: ScmDialogProps): React.ReactElement {
  const { t, dialog } = props
  const busy = props.busyName !== null
  const composing = useRef(false)
  const commitHintId = useId()
  const licenseHintId = useId()
  const compositionHandlers = {
    onCompositionStart: () => {
      composing.current = true
    },
    onCompositionEnd: () => {
      composing.current = false
    },
  }
  const canSubmit =
    dialog.kind === 'clone'
      ? dialog.url.trim() !== '' && dialog.path.trim() !== ''
      : dialog.kind === 'init'
        ? dialog.branch.trim() !== ''
        : dialog.kind === 'checkoutRef'
          ? dialog.ref.trim() !== ''
          : dialog.kind === 'deleteRemoteTag'
            ? dialog.tag.trim() !== ''
            : dialog.name.trim() !== ''
  const submit = (): void => {
    if (!busy && canSubmit) props.onSubmit()
  }
  const enter = (event: React.KeyboardEvent<HTMLElement>): void => {
    if (event.key !== 'Enter' || event.shiftKey || composing.current || isCompositionKey(event))
      return
    event.preventDefault()
    submit()
  }
  const title =
    dialog.kind === 'clone'
      ? t('scm.cloneTitle')
      : dialog.kind === 'init'
        ? t('scm.initTitle')
        : dialog.kind === 'checkoutRef'
          ? t('scm.checkoutCommitTitle')
          : dialog.kind === 'createBranchFrom'
            ? t('scm.createBranchFromTitle', { source: dialog.source })
            : dialog.kind === 'renameBranch'
              ? t('scm.renameBranchTitle')
              : t('scm.deleteRemoteTagTitle')
  const description =
    dialog.kind === 'clone'
      ? t('scm.cloneDesc')
      : dialog.kind === 'init'
        ? t('scm.initDesc')
        : dialog.kind === 'checkoutRef'
          ? t('scm.checkoutCommitDesc')
          : dialog.kind === 'createBranchFrom'
            ? t('scm.createBranchFromDesc', { source: dialog.source })
            : dialog.kind === 'renameBranch'
              ? t('scm.renameBranchDesc', { branch: dialog.branch })
              : t('scm.deleteRemoteTagDesc', { remote: dialog.remote })
  const submitLabel =
    dialog.kind === 'clone'
      ? t('scm.cloneAction')
      : dialog.kind === 'init'
        ? t('scm.initAction')
        : dialog.kind === 'checkoutRef'
          ? t('scm.checkoutCommitAction')
          : dialog.kind === 'createBranchFrom'
            ? t('menu.createBranch')
            : dialog.kind === 'renameBranch'
              ? t('scm.renameBranchTitle')
              : t('scm.deleteRemoteTagAction')
  const progress =
    dialog.kind === 'clone'
      ? t('scm.cloning')
      : dialog.kind === 'init'
        ? t('scm.initProgress')
        : dialog.kind === 'checkoutRef'
          ? t('scm.checkingOut')
          : dialog.kind === 'createBranchFrom'
            ? t('menu.creatingBranch')
            : dialog.kind === 'renameBranch'
              ? t('scm.renamingBranch')
              : t('scm.deletingRemoteTag')
  const fields: React.ReactNode[] = []
  if (dialog.kind === 'init') {
    fields.push(
      <label key='branch' className={forms.dialogField}>
        <span className={forms.dialogLabel}>{t('scm.initBranch')}</span>
        <input
          type='text'
          className={forms.dialogInput}
          aria-label={t('scm.initBranch')}
          placeholder={t('scm.initBranchPlaceholder')}
          value={dialog.branch}
          maxLength={200}
          // biome-ignore lint/a11y/noAutofocus: the opened form focuses its own first field.
          autoFocus
          readOnly={busy}
          {...compositionHandlers}
          onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
            if (!busy) props.onInitChange({ branch: event.target.value })
          }}
          onKeyDown={enter}
        />
      </label>,
      <label key='object-format' className={forms.dialogField}>
        <span className={forms.dialogLabel}>{t('scm.initObjectFormat')}</span>
        <select
          className={cx(forms.dialogInput, forms.dialogSelect)}
          aria-label={t('scm.initObjectFormat')}
          value={dialog.objectFormat}
          disabled={busy}
          onChange={(event: React.ChangeEvent<HTMLSelectElement>) => {
            if (!busy) {
              props.onInitChange({ objectFormat: event.target.value as InitObjectFormat })
            }
          }}
        >
          {INIT_OBJECT_FORMATS.map((format) => (
            <option key={format} value={format}>
              {t(OBJECT_FORMAT_LABEL_KEYS[format])}
            </option>
          ))}
        </select>
      </label>,
      <label key='gitignore' className={forms.dialogCheck}>
        <input
          type='checkbox'
          aria-label={t('scm.initGitignore')}
          checked={dialog.gitignore}
          disabled={busy}
          onKeyDown={enter}
          onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
            if (!busy) props.onInitChange({ gitignore: event.target.checked })
          }}
        />
        <span className={forms.dialogLabel}>{t('scm.initGitignore')}</span>
      </label>,
      <label key='readme' className={forms.dialogCheck}>
        <input
          type='checkbox'
          aria-label={t('scm.initReadme')}
          checked={dialog.readme}
          disabled={busy}
          onKeyDown={enter}
          onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
            if (!busy) props.onInitChange({ readme: event.target.checked })
          }}
        />
        <span className={forms.dialogLabel}>{t('scm.initReadme')}</span>
      </label>,
      <label key='license' className={forms.dialogField}>
        <span className={forms.dialogLabel}>{t('scm.initLicense')}</span>
        <select
          className={cx(forms.dialogInput, forms.dialogSelect)}
          aria-label={t('scm.initLicense')}
          aria-describedby={licenseHintId}
          value={dialog.license}
          disabled={busy}
          onChange={(event: React.ChangeEvent<HTMLSelectElement>) => {
            if (!busy) props.onInitChange({ license: event.target.value as InitLicense })
          }}
        >
          {INIT_LICENSES.map((license) => (
            <option key={license} value={license}>
              {t(LICENSE_LABEL_KEYS[license])}
            </option>
          ))}
        </select>
      </label>,
      <span key='license-hint' id={licenseHintId} className={forms.dialogHint}>
        {t('scm.initLicenseHint')}
      </span>,
      <label key='initial-commit' className={forms.dialogCheck}>
        <input
          type='checkbox'
          aria-label={t('scm.initCommit')}
          aria-describedby={commitHintId}
          checked={dialog.initialCommit}
          disabled={busy}
          onKeyDown={enter}
          onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
            if (!busy) props.onInitChange({ initialCommit: event.target.checked })
          }}
        />
        <span className={forms.dialogLabel}>{t('scm.initCommit')}</span>
      </label>,
      <span key='initial-commit-hint' id={commitHintId} className={forms.dialogHint}>
        {t('scm.initCommitHint')}
      </span>,
    )
  } else if (dialog.kind === 'clone') {
    fields.push(
      <label key='url' className={forms.dialogField}>
        <span className={forms.dialogLabel}>{t('scm.cloneUrl')}</span>
        <input
          type='text'
          className={forms.dialogInput}
          aria-label={t('scm.cloneUrl')}
          value={dialog.url}
          maxLength={4096}
          // biome-ignore lint/a11y/noAutofocus: the opened form focuses its own first field.
          autoFocus
          readOnly={busy}
          {...compositionHandlers}
          onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
            if (!busy) props.onUrlChange(event.target.value)
          }}
          onKeyDown={enter}
        />
      </label>,
      <label key='path' className={forms.dialogField}>
        <span className={forms.dialogLabel}>{t('scm.clonePath')}</span>
        <input
          type='text'
          className={forms.dialogInput}
          aria-label={t('scm.clonePath')}
          placeholder={t('scm.clonePathPlaceholder')}
          value={dialog.path}
          maxLength={1024}
          readOnly={busy}
          {...compositionHandlers}
          onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
            if (!busy) props.onPathChange(event.target.value)
          }}
          onKeyDown={enter}
        />
      </label>,
    )
  } else if (dialog.kind === 'checkoutRef') {
    const label = t('scm.checkoutCommitField')
    fields.push(
      <label key='ref' className={forms.dialogField}>
        <span className={forms.dialogLabel}>{label}</span>
        <input
          type='text'
          className={forms.dialogInput}
          aria-label={label}
          value={dialog.ref}
          maxLength={300}
          // biome-ignore lint/a11y/noAutofocus: the opened form focuses its own field.
          autoFocus
          readOnly={busy}
          {...compositionHandlers}
          onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
            if (!busy) props.onRefChange(event.target.value)
          }}
          onKeyDown={enter}
        />
      </label>,
    )
  } else {
    const label =
      dialog.kind === 'deleteRemoteTag' ? t('scm.deleteRemoteTagField') : t('menu.referenceName')
    const value = dialog.kind === 'deleteRemoteTag' ? dialog.tag : dialog.name
    fields.push(
      <label key='name' className={forms.dialogField}>
        <span className={forms.dialogLabel}>{label}</span>
        <input
          type='text'
          className={forms.dialogInput}
          aria-label={label}
          value={value}
          maxLength={200}
          // biome-ignore lint/a11y/noAutofocus: the opened form focuses its own field.
          autoFocus
          readOnly={busy}
          {...compositionHandlers}
          onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
            if (busy) return
            if (dialog.kind === 'deleteRemoteTag') props.onTagChange(event.target.value)
            else props.onNameChange(event.target.value)
          }}
          onKeyDown={enter}
        />
      </label>,
    )
  }
  return (
    <FloatingPanel
      title={title}
      description={description}
      cancelLabel={t('action.cancel')}
      submitLabel={submitLabel}
      busy={busy}
      canSubmit={canSubmit}
      focusCancel={false}
      {...(busy ? { progress } : {})}
      onCancel={props.onCancel}
      onSubmit={submit}
    >
      {fields}
    </FloatingPanel>
  )
}
