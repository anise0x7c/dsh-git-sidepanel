/**
 * Shared fakes for the browser-half bundle tests.
 *
 * `loadClientBundle` installs a real jsdom browser host, evaluates the built
 * artifact once and records the stylesheets it installs into the real head;
 * `createFakeContext` builds the recording Cordis plugin context the bundle's
 * `apply` receives. The optional shared services are captured through the
 * smallest recording surface: contributions and notifications are stored, but
 * the shipped menu registry's resolution and selection rules are exercised by
 * the real DSH end-to-end tests instead of a mirrored stand-in here.
 */
import assert from 'node:assert/strict'
import type { ComponentType } from 'react'
import { createBrowserEnvironment } from './browser-dom.ts'
import type {
  ClientContext,
  ClientModule,
  ClientRegistration,
  ConfigForm,
  ConfigFormOp,
  ConfigFormSnapshot,
  ConfigFormsService,
  ContextMenuContribution,
  ContextMenusService,
  FakeContext,
  FakeMenuRecorder,
  FakeRecords,
  LoadedBrowser,
  LocaleBinder,
  LocaleDictionaries,
  LocaleParams,
  MenuNotification,
  SlotRegisterOptions,
  TestComponent,
} from './types.ts'

/**
 * Translation stand-in: returns the key, filling `{name}` placeholders when the
 * caller passes parameters (the real binder interpolates them too).
 * @param key - dictionary key.
 * @param params - interpolation parameters.
 * @returns translated text.
 */
export function translate(key: string, params?: LocaleParams): string {
  if (params === undefined) return key
  return Object.entries(params).reduce(
    (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)),
    key,
  )
}

/** Browser globals and the artifact registration, filled once. */
let browser: LoadedBrowser | undefined
let loading: Promise<LoadedBrowser> | undefined

/**
 * Install a real jsdom browser host and evaluate `client.js`.
 * Idempotent: later calls return the same registration and style-tag recorder.
 * @returns loaded bundle.
 */
export async function loadClientBundle(): Promise<LoadedBrowser> {
  if (browser !== undefined) return browser
  loading ??= evaluateClientBundle()
  return loading
}

/**
 * Evaluate the built artifact once against the installed real DOM.
 * @returns the artifact registration and live style-tag list.
 */
async function evaluateClientBundle(): Promise<LoadedBrowser> {
  const environment = createBrowserEnvironment()
  const { window, document } = environment
  const styleTags: HTMLStyleElement[] = []
  let registration: ClientRegistration | undefined

  const trackAppend = (node: Node): void => {
    if (node instanceof window.HTMLStyleElement && !styleTags.includes(node)) styleTags.push(node)
  }
  const trackRemove = (node: Node): void => {
    if (!(node instanceof window.HTMLStyleElement)) return
    const index = styleTags.indexOf(node)
    if (index !== -1) styleTags.splice(index, 1)
  }
  const head = document.head as unknown as {
    appendChild(node: Node): Node
    removeChild(node: Node): Node
  }
  const appendChild = head.appendChild.bind(head)
  const removeChild = head.removeChild.bind(head)
  head.appendChild = (node: Node): Node => {
    const result = appendChild(node)
    trackAppend(result)
    return result
  }
  head.removeChild = (node: Node): Node => {
    const result = removeChild(node)
    trackRemove(result)
    return result
  }
  const removeElement = window.Element.prototype.remove
  window.Element.prototype.remove = function remove(this: Element): void {
    removeElement.call(this)
    trackRemove(this)
  }

  const loaderWindow = window as unknown as Window & {
    __ModuleLoader__: { load(value: ClientRegistration): void }
  }
  loaderWindow.__ModuleLoader__ = {
    load(value: ClientRegistration | unknown) {
      registration = value as ClientRegistration
    },
  }
  Object.defineProperty(globalThis, 'fetch', {
    value: async () => {
      throw new Error('fetch is not exercised here')
    },
    configurable: true,
    writable: true,
  })
  // A variable URL keeps TypeScript from resolving the generated artifact as a
  // source module; the runtime still executes the built bundle.
  await import(new URL('../../client.js', import.meta.url).href)
  assert.ok(registration !== undefined, 'the artifact did not call window.__ModuleLoader__.load')
  browser = { registration, styleTags }
  return browser
}

/**
 * Capture the optional shared context-menu service for the bundle's `apply`.
 *
 * Only registration and notification are recorded; how the shipped registry
 * resolves and selects contributions is verified against real DSH.
 * @returns `contextMenus` recorder plus registered contributions and notices.
 */
export function createMenuRecorder(): FakeMenuRecorder {
  const contributions: ContextMenuContribution[] = []
  const notifications: MenuNotification[] = []
  const contextMenus: ContextMenusService = {
    register(contribution) {
      contributions.push(contribution)
      return () => {
        const index = contributions.indexOf(contribution)
        if (index !== -1) contributions.splice(index, 1)
      }
    },
    notify(text, success = false) {
      notifications.push({ text, success })
    },
  }
  return { contextMenus, contributions, notifications }
}

/**
 * Build a recording Cordis plugin context for the bundle's `apply`.
 * @param options - context options.
 * @param options.sidebarRight - sidebarRight service stand-in.
 * @param options.contextMenus - whether the optional shared menu service is available.
 * @param options.configForms - settings-domain forms; absent means the optional service is missing.
 * @returns context, recorders, menu service and an effect disposer.
 */
export function createFakeContext(
  options: {
    sidebarRight?: ClientContext['sidebarRight']
    contextMenus?: boolean
    configForms?: ConfigFormsService
  } = {},
): FakeContext {
  const menu = createMenuRecorder()
  const effectCleanups: Array<() => void> = []
  const records: FakeRecords = {
    localeDictionaries: [],
    tabTypes: [],
    slots: [],
    shortcuts: [],
  }
  const locale: ClientContext['locale'] = {
    bind: (): LocaleBinder => translate,
    register(namespace: string, dictionaries: LocaleDictionaries) {
      records.localeDictionaries.push({ namespace, dictionaries })
      return () => {}
    },
  }
  const sidebarRightTabs: ClientContext['sidebarRightTabs'] = {
    register(definition) {
      records.tabTypes.push(definition)
      return () => {}
    },
  }
  const slots: ClientContext['slots'] = {
    inject<Result>(_name: string, callback: () => Result) {
      const cleanup = callback()
      return () => {
        if (typeof cleanup === 'function') (cleanup as () => void)()
      }
    },
    register<Props extends object>(
      slotOptions: SlotRegisterOptions,
      component: ComponentType<Props>,
    ) {
      records.slots.push({ options: slotOptions, component: component as unknown as TestComponent })
      return () => {}
    },
  }
  const shortcuts: NonNullable<ClientContext['shortcuts']> = {
    register(definition) {
      records.shortcuts.push(definition)
      return () => {}
    },
  }
  const base: Omit<ClientContext, 'inject'> = {
    effect(callback, _label) {
      const cleanup = callback()
      let disposed = false
      const dispose = (): void => {
        if (disposed) return
        disposed = true
        if (typeof cleanup === 'function') cleanup()
      }
      effectCleanups.push(dispose)
      return dispose
    },
    locale,
    sidebarRightTabs,
    slots,
    sidebarRight: options.sidebarRight ?? {
      commandTarget: () => undefined,
      openTabFromTarget: () => {},
    },
  }
  const ctx: ClientContext = {
    ...base,
    inject(services, callback) {
      const names = services as readonly string[]
      if (names.includes('shortcuts')) {
        callback({ ...ctx, shortcuts } as unknown as Parameters<typeof callback>[0])
      }
      if (names.includes('contextMenus') && options.contextMenus !== false) {
        callback({ ...ctx, contextMenus: menu.contextMenus } as unknown as Parameters<
          typeof callback
        >[0])
      }
      if (names.includes('configForms') && options.configForms !== undefined) {
        callback({ ...ctx, configForms: options.configForms } as unknown as Parameters<
          typeof callback
        >[0])
      }
    },
  }
  return {
    ctx,
    records,
    menu,
    dispose() {
      // Effects are disposed in reverse registration order, as the host unwinds
      // a plugin lifetime; each disposer is idempotent.
      for (const dispose of [...effectCleanups].reverse()) dispose()
    },
  }
}

/** One configuration form stand-in plus its recorders. */
export interface FakeConfigForm {
  /** The form the settings-domain stand-in hands out. */
  readonly form: ConfigForm<unknown>
  /** Every mutation the page sent, in order. */
  readonly writes: Array<{ ops: readonly ConfigFormOp[]; revision: number | undefined }>
  /** Whether the next mutation is accepted; defaults to true. */
  accept: boolean
  /** Fence every mutation awaits first; undefined lets it answer at once. */
  gate?: Promise<void>
  /** Replace the published snapshot, as a Host-side change would. */
  publish(snapshot: ConfigFormSnapshot<unknown>): void
}

/**
 * Stand-in for one Host entry's configuration form.
 *
 * An accepted mutation is applied to the published values the way the Host
 * applies it — a `set` writes one field of the named section, an `unset` of a
 * section drops it back to the inherited layer — and then published with the
 * next revision, so a page that reads the mirror after saving sees the same
 * round trip the real settings domain provides.
 * @param initial - snapshot fields to override.
 * @returns the form, its write recorder and a publisher.
 */
export function createConfigForm(
  initial: Partial<ConfigFormSnapshot<unknown>> = {},
): FakeConfigForm {
  const listeners = new Set<() => void>()
  const defaults = {
    aiCommit: {
      language: 'auto',
      route: 'session',
      provider: '',
      model: '',
      scope: 'all',
      instructions: '',
    },
    changes: { view: 'list', sort: 'path' },
    views: { repositories: false, workspace: true, graph: true },
  }
  let snapshot: ConfigFormSnapshot<unknown> = {
    status: 'ready',
    value: {
      aiCommit: { ...defaults.aiCommit },
      changes: { ...defaults.changes },
      views: { ...defaults.views },
    },
    base: {
      aiCommit: { ...defaults.aiCommit },
      changes: { ...defaults.changes },
      views: { ...defaults.views },
    },
    user: {},
    revision: 1,
    writable: true,
    ...initial,
  }
  const record: FakeConfigForm = {
    writes: [],
    accept: true,
    form: {
      getSnapshot: () => snapshot,
      subscribe(listener) {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      },
      async mutate(ops, revision) {
        record.writes.push({ ops, revision })
        if (record.gate !== undefined) await record.gate
        if (!record.accept) return false
        type Sections = Record<string, Record<string, unknown>>
        const value: Sections = { ...(snapshot.value as Sections | undefined) }
        const base = snapshot.base as Sections | undefined
        const user: Sections = { ...(snapshot.user as Sections | undefined) }
        for (const op of ops) {
          const [head, field] = op.path
          if (head === undefined) continue
          if (op.op === 'unset' && field === undefined) {
            // The section inherits again, so only its own record goes.
            if (base?.[head] !== undefined) value[head] = { ...base[head] }
            delete user[head]
            continue
          }
          if (op.op === 'set' && field !== undefined) {
            value[head] = { ...(value[head] ?? {}), [field]: op.value }
            user[head] = { ...(user[head] ?? {}), [field]: op.value }
          }
        }
        record.publish({
          ...snapshot,
          value,
          user,
          revision: (snapshot.revision ?? 0) + 1,
        })
        return true
      },
    },
    publish(next) {
      snapshot = next
      for (const listener of [...listeners]) listener()
    },
  }
  return record
}

/** Re-export the module shape used by tests that evaluate the bundle factory. */
export type { ClientModule }
