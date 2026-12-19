/**
 * Section visibility state: follows the profile's `views` record, keeps a
 * rejected local choice, and reports a refused write without treating it as a
 * failed operation.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Notify } from '../../toast/notify.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { ViewName, ViewPreference, ViewPreferenceSource } from '../view-preference.ts'

/** Inputs of {@link usePanelViews}. */
export interface UsePanelViewsOptions {
  /** Profile record of the three view flags. */
  readonly source: ViewPreferenceSource
  /** Native Toast delivery for a refused write. */
  readonly notify: Notify
  /** Locale binder. */
  readonly t: LocaleBinder
}

/** Current visibility and its toggle entry point. */
export interface PanelViewsState {
  /** Visibility of the three fixed-order partitions. */
  readonly views: ViewPreference
  /** Switch one partition and remember the choice. */
  readonly toggleView: (name: ViewName) => void
}

/**
 * Follow the profile's view visibility while a panel is mounted.
 * @param options - preference source, toast delivery and locale binder.
 * @returns current visibility and its toggle.
 */
export function usePanelViews(options: UsePanelViewsOptions): PanelViewsState {
  const { source, notify, t } = options
  const [views, setViews] = useState<ViewPreference>(() => source.getSnapshot().preference)
  // A choice the profile refused stays effective in this panel instead of
  // snapping back to the stored snapshot.
  const rejected = useRef<Partial<ViewPreference>>({})

  useEffect(() => {
    const apply = (): void => {
      setViews({ ...source.getSnapshot().preference, ...rejected.current })
    }
    const unsubscribe = source.subscribe(apply)
    apply()
    return unsubscribe
  }, [source])

  const toggleView = useCallback(
    (name: ViewName): void => {
      const snapshot = source.getSnapshot()
      const current = rejected.current[name] ?? snapshot.preference[name]
      const desired = !current
      const next = { ...snapshot.preference, ...rejected.current, [name]: desired }
      setViews(next)
      if (snapshot.status !== 'ready') return
      const report = (): void => {
        rejected.current = { ...rejected.current, [name]: desired }
        notify(t('views.notSaved'), false)
      }
      void source.write({ [name]: desired }).then((accepted) => {
        if (accepted) {
          const remaining = { ...rejected.current }
          delete remaining[name]
          rejected.current = remaining
        } else report()
      }, report)
    },
    [source, notify, t],
  )

  return { views, toggleView }
}
