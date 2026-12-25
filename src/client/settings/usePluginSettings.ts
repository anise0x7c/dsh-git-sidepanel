/**
 * State of the plugin settings form: the Host's saved values, the draft the
 * user edits, the prompt preview and the model routes.
 *
 * The form itself only reads and writes through the Host's configuration
 * mirror, which keeps its snapshot until the Host changes it. This hook owns
 * the draft, the two reads the preview and the route list need, and the one
 * write a save or a reset performs; late answers are dropped by request token,
 * every read is bounded by its own deadline, and nothing writes after the page
 * unmounts.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createCaller } from '../data/caller.ts'
import { createTokenScope } from '../panel/async-guard.ts'
import type {
  AiCommitLimits,
  AiCommitPromptPreview,
  AiCommitProviderInfo,
  AiCommitSettings,
} from '../types/domain.ts'
import type { ConfigForm, ConfigFormOp } from '../types/dsh.ts'
import {
  AI_COMMIT_FALLBACK_LIMITS,
  type AiCommitInvalid,
  invalidReason,
  type PluginSettings,
  resetOperations,
  sameSettings,
  saveOperations,
  settingsOf,
} from './plugin-settings.ts'

/**
 * Session identity the settings reads carry. The settings form belongs to no
 * Session, and the two operations it calls are answered before the Host
 * resolves a working directory, so the field is only a placeholder.
 */
const SETTINGS_SESSION_ID = ''
/** Quiet period after the last edit before the preview is requested. */
const PREVIEW_DEBOUNCE_MS = 250
/** Longest one preview request may take before the page calls it failed. */
const PREVIEW_TIMEOUT_MS = 10_000
/** Longest the route list may take before the page falls back to typed ids. */
const MODELS_TIMEOUT_MS = 10_000

/** What the last write reported. */
export type PluginSettingsNotice = 'reset' | 'saved'

/** Whether the route list has settled. */
export type PluginSettingsModelsStatus = 'failed' | 'loading' | 'ready'

/** Inputs of {@link usePluginSettings}. */
export interface UsePluginSettingsOptions {
  /** Configuration form of the plugin's loader row. */
  readonly form: ConfigForm<unknown>
}

/** Everything the settings form renders and calls. */
export interface PluginSettingsState {
  /** Whether the Host's values have arrived. */
  readonly status: 'loading' | 'ready' | 'unavailable'
  /** Whether the Host document accepts writes. */
  readonly writable: boolean
  /** Settings the Host holds. */
  readonly saved: PluginSettings
  /** Settings the user is editing. */
  readonly draft: PluginSettings
  /** Whether the draft differs from the saved settings. */
  readonly dirty: boolean
  /** Whether the saved settings differ from the inherited defaults. */
  readonly overridden: boolean
  /** Whether a save or reset is in flight. */
  readonly saving: boolean
  /** Locale key of the last failed write, or null. */
  readonly failure: string | null
  /** What the last successful write did, or null. */
  readonly notice: PluginSettingsNotice | null
  /** The field the Host would refuse, or null. */
  readonly invalid: AiCommitInvalid | null
  /** Prompt the draft produces, or null while it is unknown. */
  readonly preview: AiCommitPromptPreview | null
  /** Whether the last preview request failed. */
  readonly previewFailed: boolean
  /** Longest values the Host accepts, or null until the preview answered. */
  readonly limits: AiCommitLimits | null
  /** Routes the Host advertises; empty when it lists none. */
  readonly providers: readonly AiCommitProviderInfo[]
  /** Whether the route list is still loading, settled, or failed. */
  readonly modelsStatus: PluginSettingsModelsStatus
  /** Edit one field of the draft. */
  readonly setField: <Field extends keyof PluginSettings>(
    field: Field,
    value: PluginSettings[Field],
  ) => void
  /** Drop the draft and show the saved settings again. */
  readonly discard: () => void
  /** Ask to restore the defaults; the form asks once more before it runs. */
  readonly armReset: () => void
  /** Whether a restore is waiting for its confirmation. */
  readonly resetArmed: boolean
  /** Drop the pending restore confirmation without writing. */
  readonly disarmReset: () => void
  /** Drop every saved override, so the edited sections inherit their defaults again. */
  readonly reset: () => void
  /** Write the draft's changed fields. */
  readonly save: () => void
  /** Ask for the prompt preview again. */
  readonly retryPreview: () => void
}

/**
 * Wait for one request, failing when it outlives its deadline.
 * @param operation - the request.
 * @param timeoutMs - how long the request may take.
 * @returns the request's value.
 */
async function withDeadline<Value>(operation: Promise<Value>, timeoutMs: number): Promise<Value> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const expiry = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('The request timed out.')), timeoutMs)
  })
  try {
    return await Promise.race([operation, expiry])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

/**
 * Narrow the plugin settings to the AI commit fields the prompt preview takes.
 * @param settings - complete plugin settings.
 * @returns the AI commit settings.
 */
function aiSettingsOf(settings: PluginSettings): AiCommitSettings {
  return {
    language: settings.language,
    route: settings.route,
    provider: settings.provider,
    model: settings.model,
    scope: settings.scope,
    instructions: settings.instructions,
  }
}

/**
 * Own the plugin settings form's state.
 * @param options - the configuration form to read and write.
 * @returns the form's state and actions.
 */
export function usePluginSettings(options: UsePluginSettingsOptions): PluginSettingsState {
  const { form } = options
  const call = useMemo(() => createCaller(SETTINGS_SESSION_ID), [])
  const [snapshot, setSnapshot] = useState(() => form.getSnapshot())
  const ready = snapshot.status === 'ready'
  const saved = useMemo(() => settingsOf(snapshot.value), [snapshot.value])
  const savedRef = useRef(saved)
  const [draft, setDraft] = useState<PluginSettings>(saved)
  const { language, route, provider, model, scope, instructions } = draft
  const previewSettings = useMemo(
    () => ({ language, route, provider, model, scope, instructions }),
    [language, route, provider, model, scope, instructions],
  )
  const draftRef = useRef(draft)
  useLayoutEffect(() => {
    draftRef.current = draft
  }, [draft])
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [notice, setNotice] = useState<PluginSettingsNotice | null>(null)
  const [preview, setPreview] = useState<AiCommitPromptPreview | null>(null)
  const [previewFailed, setPreviewFailed] = useState(false)
  const [resetArmed, setResetArmed] = useState(false)
  const [providers, setProviders] = useState<readonly AiCommitProviderInfo[]>([])
  const [modelsStatus, setModelsStatus] = useState<PluginSettingsModelsStatus>('loading')
  const mounted = useRef(true)
  const previewScope = useRef(createTokenScope()).current
  const modelsScope = useRef(createTokenScope()).current
  const writeScope = useRef(createTokenScope()).current

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useEffect(
    () =>
      form.subscribe(() => {
        if (mounted.current) setSnapshot(form.getSnapshot())
      }),
    [form],
  )

  // A draft that still matches the previously saved settings follows the Host
  // when the saved values change; a draft the user edited stays as it is.
  useEffect(() => {
    const previous = savedRef.current
    savedRef.current = saved
    setDraft((current) => (sameSettings(current, previous) ? saved : current))
  }, [saved])

  // The preview follows the draft, including unsaved values, so the page shows
  // the prompt a setting produces before it is saved. Typing is quiet for a
  // moment first: one request per pause, not one per keystroke.
  const requestPreview = useCallback(
    (settings: AiCommitSettings): void => {
      const token = previewScope.begin()
      // A new request is not a failed one: the page reports it as pending
      // until it answers, so a retry does not sit on the failure it replaced.
      setPreviewFailed(false)
      void withDeadline(call('ai-commit-prompt', { settings }), PREVIEW_TIMEOUT_MS).then(
        (value) => {
          if (!mounted.current || !previewScope.isCurrent(token)) return
          setPreview(value)
          setPreviewFailed(false)
        },
        () => {
          if (!mounted.current || !previewScope.isCurrent(token)) return
          setPreview(null)
          setPreviewFailed(true)
        },
      )
    },
    [call, previewScope],
  )

  useEffect(() => {
    if (!ready) return
    const timer = setTimeout(() => requestPreview(previewSettings), PREVIEW_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [previewSettings, ready, requestPreview])

  useEffect(() => {
    if (!ready) return
    const token = modelsScope.begin()
    void withDeadline(call('ai-commit-models'), MODELS_TIMEOUT_MS).then(
      (value) => {
        if (!mounted.current || !modelsScope.isCurrent(token)) return
        setProviders(value.providers)
        setModelsStatus('ready')
      },
      () => {
        if (!mounted.current || !modelsScope.isCurrent(token)) return
        setProviders([])
        setModelsStatus('failed')
      },
    )
  }, [call, modelsScope, ready])

  const setField = useCallback(
    <Field extends keyof PluginSettings>(field: Field, value: PluginSettings[Field]) => {
      setDraft((current) => ({ ...current, [field]: value }))
      setFailure(null)
      setNotice(null)
      setResetArmed(false)
    },
    [],
  )

  const discard = useCallback((): void => {
    setDraft(savedRef.current)
    setFailure(null)
    setNotice(null)
    setResetArmed(false)
  }, [])

  const write = useCallback(
    async (operations: readonly ConfigFormOp[], after: () => void): Promise<void> => {
      const token = writeScope.begin()
      setSaving(true)
      setFailure(null)
      setNotice(null)
      try {
        const accepted = await form.mutate(operations, form.getSnapshot().revision)
        if (!mounted.current || !writeScope.isCurrent(token)) return
        if (accepted) {
          after()
          return
        }
        // A refusal reloads the Host's values; read them again either way, so
        // the page shows what the Host holds and the draft stays on top.
        setSnapshot(form.getSnapshot())
        setFailure('settings.saveRejected')
      } catch {
        if (mounted.current && writeScope.isCurrent(token)) setFailure('settings.saveFailed')
      } finally {
        if (mounted.current && writeScope.isCurrent(token)) setSaving(false)
      }
    },
    [form, writeScope],
  )

  const reset = (): void => {
    // Restoring drops stored values and unsaved edits, so it only runs when
    // the form asked for it once already.
    if (!resetArmed) return
    setResetArmed(false)
    void write(resetOperations(), () => {
      setDraft(settingsOf(form.getSnapshot().base))
      setNotice('reset')
    })
  }

  const save = (): void => {
    const operations = saveOperations(saved, draft)
    if (operations.length === 0) return
    void write(operations, () => setNotice('saved'))
  }

  const retryPreview = useCallback((): void => {
    requestPreview(aiSettingsOf(draftRef.current))
  }, [requestPreview])

  const limits = preview?.limits ?? null
  return {
    status: snapshot.status,
    writable: snapshot.writable,
    saved,
    draft,
    dirty: !sameSettings(draft, saved),
    overridden: !sameSettings(saved, settingsOf(snapshot.base)),
    saving,
    failure,
    notice,
    invalid: invalidReason(draft, limits ?? AI_COMMIT_FALLBACK_LIMITS),
    preview,
    previewFailed,
    limits,
    providers,
    modelsStatus,
    setField,
    discard,
    armReset: () => setResetArmed(true),
    resetArmed,
    disarmReset: () => setResetArmed(false),
    reset,
    save,
    retryPreview,
  }
}
