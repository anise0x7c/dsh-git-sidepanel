/**
 * Plugin assembly for the browser half.
 *
 * Registers the two right-Sidebar tab types — the source-control panel and its
 * unified diff — the guide entry, the toggle shortcut, the context-menu
 * contribution and the plugin settings on the bundle detail page's Settings
 * tab, with the row's own page as the fallback for older hosts. That
 * configuration form is also the profile record the panels store their file
 * view and display order in. `apply` owns every registration and side effect
 * (through `ctx.effect`), so the bundle factory stays side-effect free. All
 * repository work travels over the bundle's guarded Host route; the modules
 * under src/client/ only render and ask for it.
 */

import type React from 'react'
import {
  CONFIG_ENTRY_ID,
  DIFF_ID,
  DIFF_KIND,
  GIT_ID,
  GIT_KIND,
  GIT_SHORTCUT,
  MENU_CONTRIBUTION_ID,
  MENU_TARGET,
  NS,
  PACKAGE_ID,
  ROW_CONFIG_KEY,
} from './constants.ts'
import { createDiffPreferenceSource } from './diff-preference.ts'
import { GitBranchIcon } from './icons.tsx'
import { LazyDiffPanel } from './lazy/DiffPanelLazy.tsx'
import { LazyGitPanel } from './lazy/GitPanelLazy.tsx'
import { LazyPluginSettings } from './lazy/PluginSettingsLazy.tsx'
import { en } from './locale/en.ts'
import { zh } from './locale/zh.ts'
import { resolveMenuActions } from './menu/actions.ts'
import { createCommandBus } from './menu/bus.ts'
import { createChangePreferenceSource } from './panel/change-preference.ts'
import { createViewPreferenceSource } from './panel/view-preference.ts'
import { CSS as BASE_STYLES } from './styles/index.ts'
import { installStyles } from './styles.ts'
import { DiffTabTitle, GitTabTitle } from './titles.tsx'
import { createToastStore, type Notify } from './toast/notify.ts'
import { hostToast, ToastHost } from './toast/ToastHost.tsx'
import type {
  ClientContext,
  ClientServices,
  ContextMenusService,
  SidebarRightTabDefinition,
  SlotRegisterOptions,
} from './types/dsh.ts'

export const inject = ['slots', 'locale', 'sidebarRightTabs', 'sidebarRight']

/** The two keyed Slot seats the plugin registers bodies and titles into. */
type PaneSlotName = 'sidebar.right.pane.tab' | 'sidebar.right.pane.tab.title'

/**
 * Register one component into a keyed right-Sidebar pane Slot, scoped to the
 * plugin lifetime. Every pane body and title registration shares this shape.
 * @param ctx - client root context.
 * @param name - Slot name.
 * @param key - tab id the component renders for.
 * @param component - body or title component.
 * @param label - effect label for diagnostics.
 * @param inject - extra props this one registration receives from the Slot.
 */
function registerPaneSlot<Props extends object>(
  ctx: ClientContext,
  name: PaneSlotName,
  key: string,
  component: React.ComponentType<Props>,
  label: string,
  inject?: () => Readonly<Record<string, unknown>>,
): void {
  const options: SlotRegisterOptions =
    inject === undefined ? { name, key, locale: NS } : { name, key, locale: NS, inject }
  ctx.effect(() => ctx.slots.inject(name, () => ctx.slots.register(options, component)), label)
}

/** Labels for the two failure points of an optional-service binding. */
interface OptionalServiceLabels {
  /** Logged when the service is unavailable or the binding itself throws. */
  readonly bind: string
  /** Logged when a registration made inside the binding throws. */
  readonly register: string
}

/**
 * Bind one optional client service without letting its absence or a throwing
 * registration abort the rest of `apply`. The two failure points stay distinct
 * so the console still names the service that could not be bound.
 * @param ctx - client root context.
 * @param service - service to inject.
 * @param labels - messages for the binding and registration failure points.
 * @param register - registers one effect through the scoped context.
 */
function withOptionalService<Service extends keyof ClientServices>(
  ctx: ClientContext,
  service: Service,
  labels: OptionalServiceLabels,
  register: (scoped: ClientContext & Required<Pick<ClientServices, Service>>) => void,
): void {
  try {
    ctx.inject([service], (scoped) => {
      try {
        register(scoped)
      } catch (error) {
        console.warn(labels.register, error)
      }
    })
  } catch (error) {
    console.warn(labels.bind, error)
  }
}

/**
 * Client plugin body: register the tab types, their keyed bodies and titles,
 * dictionaries, the toggle shortcut and the context-menu contribution.
 * @param ctx - client root context carrying the registries and navigation service.
 */
export function apply(ctx: ClientContext): void {
  const t = ctx.locale.bind(NS)
  // One profile-backed record of the file view and display order, shared by
  // every panel this plugin instance mounts. It follows the settings domain's
  // form for the bundle's row; without that domain it stays unavailable and the
  // panels keep the flat list in path order.
  const changePreference = createChangePreferenceSource()
  // One profile-backed record of the three partition visibility flags.
  const viewPreference = createViewPreferenceSource()
  // One profile-backed record of the diff display preferences. Every open diff
  // tab follows a saved line-wrap change without reloading its content.
  const diffPreference = createDiffPreferenceSource()
  // One command bus connects this plugin activation's entry-owned menu
  // resolver to the panels its lazy chunk mounts. It stays in `apply` so a
  // replacement activation creates a fresh bus and old panels unsubscribe on
  // unmount.
  const commands = createCommandBus()
  // One single-notice store backs every success and failure notice. The
  // guarded native Toast host renders it; when the host provides no Toast
  // component the same callback falls back to the shared notification service.
  const toasts = createToastStore()
  // The shared notification service is optional and can be rebound over the
  // plugin lifetime. This stable delegate is what the Git and diff panes
  // receive through their Slot registrations; it contains a failing delivery
  // so Git actions and refreshes still finish.
  let sharedToast: ContextMenusService | undefined
  const notify: Notify = (text, success = false, action) => {
    if (hostToast !== undefined) {
      toasts.push({ text, success, ...(action === undefined ? {} : { action }) })
      return
    }
    try {
      sharedToast?.notify(text, success)
    } catch (error) {
      console.warn('[git-sidepanel] shared toast failed', error)
    }
  }
  ctx.effect(() => installStyles('base', BASE_STYLES), 'git-sidepanel: styles')
  ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'git-sidepanel: dictionaries')
  if (hostToast !== undefined) {
    ctx.effect(
      () =>
        ctx.slots.inject('shell.overlay', () =>
          ctx.slots.register(
            {
              name: 'shell.overlay',
              id: 'git-sidepanel.toast',
              locale: NS,
              inject: () => ({ store: toasts }),
            },
            ToastHost,
          ),
        ),
      'git-sidepanel: native toast host',
    )
  }

  const gitTab: SidebarRightTabDefinition = {
    id: GIT_ID,
    kind: GIT_KIND,
    priority: 'extension',
    title: () => t('title'),
    guide: [
      {
        id: 'source-control',
        commandId: GIT_SHORTCUT,
        order: 20,
        title: () => t('guideTitle'),
        description: () => t('guideDescription'),
        icon: GitBranchIcon,
      },
    ],
  }
  ctx.effect(() => ctx.sidebarRightTabs.register(gitTab), 'git-sidepanel: git tab type')

  ctx.effect(
    () =>
      ctx.sidebarRightTabs.register({
        id: DIFF_ID,
        kind: DIFF_KIND,
        title: () => t('diff.title'),
      }),
    'git-sidepanel: diff tab type',
  )

  registerPaneSlot(
    ctx,
    'sidebar.right.pane.tab',
    GIT_ID,
    LazyGitPanel,
    'git-sidepanel: git tab body',
    () => ({ notify, changePreference, viewPreference, commands }),
  )
  registerPaneSlot(
    ctx,
    'sidebar.right.pane.tab.title',
    GIT_ID,
    GitTabTitle,
    'git-sidepanel: git tab title',
  )
  registerPaneSlot(
    ctx,
    'sidebar.right.pane.tab',
    DIFF_ID,
    LazyDiffPanel,
    'git-sidepanel: diff tab body',
    () => ({
      notify,
      diffPreference,
    }),
  )
  registerPaneSlot(
    ctx,
    'sidebar.right.pane.tab.title',
    DIFF_ID,
    DiffTabTitle,
    'git-sidepanel: diff tab title',
  )

  withOptionalService(
    ctx,
    'shortcuts',
    {
      bind: '[git-sidepanel] shortcut registration failed',
      register: '[git-sidepanel] shortcut registration failed',
    },
    (shortcutCtx) => {
      shortcutCtx.effect(
        () =>
          shortcutCtx.shortcuts.register({
            id: GIT_SHORTCUT,
            label: () => t('title'),
            aliases: ['git', 'source control', 'source-control'],
            defaults: {
              'desktop:macos': { code: 'KeyG', modifiers: ['primary', 'shift'] },
              'desktop:windows': { code: 'KeyG', modifiers: ['primary', 'shift'] },
              'desktop:linux': { code: 'KeyG', modifiers: ['primary', 'shift'] },
              'web:macos': { code: 'KeyG', modifiers: ['primary', 'shift'] },
              'web:windows': { code: 'KeyG', modifiers: ['primary', 'shift'] },
            },
            regions: ['page', 'editable', 'terminal'],
            modals: [],
            resolve: ({ target }) => {
              const resolved = ctx.sidebarRight.commandTarget(target)
              if (resolved === undefined)
                return { status: 'blocked', reason: t('shortcut.noSession') }
              return {
                status: 'handled',
                run: () => {
                  ctx.sidebarRight.openTabFromTarget(GIT_KIND, resolved)
                },
              }
            },
          }),
        'git-sidepanel: toggle shortcut',
      )
    },
  )

  withOptionalService(
    ctx,
    'contextMenus',
    {
      bind: '[git-sidepanel] context menu binding failed',
      register: '[git-sidepanel] context menu registration failed',
    },
    (menuCtx) => {
      // Bind the current shared notification service for the fallback
      // delegate and unbind that exact service when this scope is disposed.
      menuCtx.effect(() => {
        const service = menuCtx.contextMenus
        sharedToast = service
        return () => {
          if (sharedToast === service) sharedToast = undefined
        }
      }, 'git-sidepanel: shared toast')
      // The shared registry calls a contribution with the value captured
      // by the trigger, not with the { kind, value } target the trigger
      // received. Unwrapping again here leaves every menu empty.
      menuCtx.effect(
        () =>
          menuCtx.contextMenus.register({
            id: MENU_CONTRIBUTION_ID,
            target: MENU_TARGET,
            order: 10,
            resolve: (value) => resolveMenuActions(value, t, notify, commands),
          }),
        'git-sidepanel: context menu actions',
      )
    },
  )

  // The plugin settings are the configuration of the bundle's one row. DSH
  // 0.4 renders them as a section of the bundle detail page's Settings tab
  // through `plugins.bundle.settings`; older hosts declare no such slot and
  // keep the row's own configuration page through `plugins.row.config`. A
  // host with the Settings tab declares both slots together, so the row
  // fallback withdraws as soon as the tab registration is installed. The
  // surfaces declare the slots and the settings domain provides the form, so
  // both are optional here: without them no registration becomes active and
  // the panel keeps working with the Host's default behavior. The legacy
  // page's own `form` prop stays untouched because the injected name is its
  // own. The same form is the profile record the panels' view, order and diff
  // choices are stored in.
  withOptionalService(
    ctx,
    'configForms',
    {
      bind: '[git-sidepanel] settings form binding failed',
      register: '[git-sidepanel] settings page registration failed',
    },
    (settingsCtx) => {
      const settingsForm = settingsCtx.configForms.get(CONFIG_ENTRY_ID)
      settingsCtx.effect(() => {
        changePreference.attach(settingsForm)
        return () => changePreference.attach(undefined)
      }, 'git-sidepanel: change view profile record')
      settingsCtx.effect(() => {
        viewPreference.attach(settingsForm)
        return () => viewPreference.attach(undefined)
      }, 'git-sidepanel: view visibility profile record')
      settingsCtx.effect(() => {
        diffPreference.attach(settingsForm)
        return () => diffPreference.attach(undefined)
      }, 'git-sidepanel: diff display profile record')
      let bundleSettingsActive = false
      let rowSettings: (() => void) | undefined
      settingsCtx.effect(
        () =>
          settingsCtx.slots.inject('plugins.bundle.settings', () => {
            const dispose = settingsCtx.slots.register(
              {
                name: 'plugins.bundle.settings',
                id: PACKAGE_ID,
                locale: NS,
                inject: () => ({ settingsForm }),
              },
              LazyPluginSettings,
            )
            rowSettings?.()
            rowSettings = undefined
            bundleSettingsActive = true
            return () => {
              bundleSettingsActive = false
              dispose()
            }
          }),
        'git-sidepanel: plugin settings section',
      )
      settingsCtx.effect(
        () =>
          settingsCtx.slots.inject('plugins.row.config', () => {
            // A host with the Settings tab declares both slots together; keep
            // the form there and leave the component row unconfigured.
            if (bundleSettingsActive) return () => {}
            const dispose = settingsCtx.slots.register(
              {
                name: 'plugins.row.config',
                key: ROW_CONFIG_KEY,
                locale: NS,
                inject: () => ({ settingsForm }),
              },
              LazyPluginSettings,
            )
            rowSettings = dispose
            return () => {
              if (rowSettings === dispose) rowSettings = undefined
              dispose()
            }
          }),
        'git-sidepanel: plugin row settings page',
      )
    },
  )
}
