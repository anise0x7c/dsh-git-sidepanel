/**
 * Playwright-side helpers for the real DSH Web GUI and the Git sidepanel.
 *
 * Assertions use generated artifact APIs and role/label selectors by the stable
 * `dshgg-<local>_` class prefix where a row has no distinct accessible role of
 * its own; the path hash stays out of tests. The browser locale is pinned to
 * English in the Playwright config, so the real DSH Web UI and the plugin's
 * English dictionary render deterministic labels.
 */

import { expect, type Locator, type Page, type Request, type Response } from '@playwright/test'

/** Selector for one authored class by its stable `dshgg-<local>_` prefix. The
 * build scopes classes with a path hash, so tests never spell the hash. */
export function scopedClass(name: string): string {
  return `[class*="${name}_"]`
}

const RPC_PATH = '/api/dsh-git-sidepanel/rpc'

/** Page error and console-error recorder for one page. */
export interface PageDiagnostics {
  /** Collected failures in arrival order. */
  readonly errors: string[]
  /** Stop listening and remove the page listeners. */
  dispose(): void
}

/** Record uncaught page errors and console errors for clearer failures. */
export function trackPage(page: Page): PageDiagnostics {
  const errors: string[] = []
  const onPageError = (error: Error): void => {
    errors.push(`pageerror: ${error.message}`)
  }
  const onConsole = (message: { type(): string; text(): string }): void => {
    if (message.type() === 'error') errors.push(`console.error: ${message.text()}`)
  }
  page.on('pageerror', onPageError)
  page.on('console', onConsole)
  return {
    errors,
    dispose() {
      page.off('pageerror', onPageError)
      page.off('console', onConsole)
    },
  }
}

/** One plugin RPC request observed on the real page, with its parsed answer. */
export interface RecordedRpcCall {
  /** Operation named by the request body. */
  readonly op: string
  /** Full parsed request body; includes Session, repository and panel ids. */
  readonly body: Readonly<Record<string, unknown>>
  /** Parsed JSON response body once it arrived. */
  response?: unknown
  /** Whether the request failed before a response arrived. */
  failed?: boolean
}

/** Live record of the plugin RPC requests made by one page. */
export interface RpcTranscript {
  /** Every recorded request in arrival order. */
  readonly calls: readonly RecordedRpcCall[]
  /** Stop recording. */
  dispose(): void
}

/**
 * Record the plugin's guarded RPC traffic from a real DSH page. The requests
 * cross the real Host route, so the response carries the Host's own values.
 * @param page - Playwright page showing the DSH Web GUI.
 * @returns the live transcript and its disposer.
 */
export function trackRpc(page: Page): RpcTranscript {
  const calls: RecordedRpcCall[] = []
  const byRequest = new WeakMap<Request, RecordedRpcCall>()
  const onRequest = (request: Request): void => {
    if (request.method() !== 'POST') return
    let pathname: string
    try {
      pathname = new URL(request.url()).pathname
    } catch {
      return
    }
    if (pathname !== RPC_PATH) return
    let parsed: unknown
    try {
      parsed = request.postDataJSON()
    } catch {
      return
    }
    if (parsed === null || typeof parsed !== 'object') return
    const body = parsed as Record<string, unknown>
    if (typeof body.op !== 'string' || body.op === '') return
    const call: RecordedRpcCall = { op: body.op, body: { ...body } }
    calls.push(call)
    byRequest.set(request, call)
  }
  const onResponse = (response: Response): void => {
    const call = byRequest.get(response.request())
    if (call === undefined) return
    void response.json().then(
      (body: unknown) => {
        call.response = body
      },
      () => {
        call.failed = true
      },
    )
  }
  const onRequestFailed = (request: Request): void => {
    const call = byRequest.get(request)
    if (call !== undefined) call.failed = true
  }
  page.on('request', onRequest)
  page.on('response', onResponse)
  page.on('requestfailed', onRequestFailed)
  return {
    calls,
    dispose() {
      page.off('request', onRequest)
      page.off('response', onResponse)
      page.off('requestfailed', onRequestFailed)
    },
  }
}

/** Read the `watching` flag from a successful `watch` RPC response. */
export function watchAnswer(call: RecordedRpcCall): boolean {
  const response = call.response as
    | { readonly ok?: unknown; readonly value?: { readonly watching?: unknown } }
    | undefined
  return response?.ok === true && response.value?.watching === true
}

/**
 * Check that no uncaught page or React console error occurred during a test.
 */
export function expectNoClientErrors(diagnostics: PageDiagnostics): void {
  expect(diagnostics.errors, diagnostics.errors.join('\n')).toEqual([])
}

/** One snapshot of the real computed theme and geometry values. */
export interface ComputedSnapshot {
  readonly rootColor: string
  readonly bodyBackground: string
  readonly badgeBackground: string | null
  readonly refVariable: string
  readonly rowHeight: string
  readonly toolbarHeight: string
  readonly chipColor: string
  /** Whether the real DSH Web GUI currently paints the dark palette. */
  readonly darkTheme: boolean
  /** Durable theme preference the page booted with. */
  readonly themeSource: string | null
}

/** Read computed style values from the live page. */
export async function readComputedSnapshot(page: Page): Promise<ComputedSnapshot> {
  return page.evaluate(() => {
    const root = document.querySelector<HTMLElement>('.dshgg-root')
    if (root === null) throw new Error('no .dshgg-root element')
    const badge = document.querySelector<HTMLElement>(
      '[class*="dshgg-graphBadge_"][data-color="ref"]',
    )
    const row = document.querySelector<HTMLElement>('[class*="dshgg-graphRow_"]')
    const toolbar = document.querySelector<HTMLElement>('[class*="dshgg-toolbar_"]')
    const chip = document.querySelector<HTMLElement>('[class*="dshgg-pickerChip_"]')
    if (row === null || toolbar === null || chip === null) {
      throw new Error('the panel chrome or a graph row is missing')
    }
    return {
      rootColor: getComputedStyle(root).color,
      bodyBackground: getComputedStyle(document.body).backgroundColor,
      badgeBackground: badge === null ? null : getComputedStyle(badge).backgroundColor,
      refVariable: getComputedStyle(root).getPropertyValue('--dshgg-scm-ref').trim(),
      rowHeight: getComputedStyle(row).height,
      toolbarHeight: getComputedStyle(toolbar).height,
      chipColor: getComputedStyle(chip).color,
      darkTheme: document.body.hasAttribute('data-ds-dark-theme'),
      themeSource: document.documentElement.dataset.dsThemeSource ?? null,
    }
  })
}

/**
 * Parse a computed `rgb(...)`/`rgba(...)` color into channels.
 * @param color - computed CSS color.
 * @returns RGB channels in 0..255 (alpha is ignored).
 */
export function rgbChannels(color: string): [number, number, number] {
  const match = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(color)
  if (match === null) throw new Error(`unexpected computed color ${color}`)
  const channels: [number, number, number] = [Number(match[1]), Number(match[2]), Number(match[3])]
  return channels
}

/** WCAG relative luminance of one computed CSS color. */
export function relativeLuminance(color: string): number {
  const linear = rgbChannels(color).map((channel) => {
    const normalized = channel / 255
    return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4
  })
  const [red = 0, green = 0, blue = 0] = linear
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

/** Contrast ratio of two computed CSS colors. */
export function contrastRatio(foreground: string, background: string): number {
  const first = relativeLuminance(foreground)
  const second = relativeLuminance(background)
  const lighter = Math.max(first, second)
  const darker = Math.min(first, second)
  return (lighter + 0.05) / (darker + 0.05)
}

/** Theme preferences exposed by the real DSH Appearance settings. */
export type DshThemePreference = 'light' | 'dark' | 'system'

const THEME_LABELS: Readonly<Record<DshThemePreference, string>> = {
  light: 'Light',
  dark: 'Dark',
  system: 'System',
}

/** The open settings overlay, located by its Appearance theme buttons. */
function settingsPanel(page: Page): Locator {
  return page
    .locator('[role="dialog"]')
    .filter({ has: page.locator('button[aria-pressed]') })
    .first()
}

/** Open the real DSH settings overlay through the account menu when needed. */
async function ensureSettingsOpen(page: Page): Promise<Locator> {
  const panel = settingsPanel(page)
  if ((await panel.count()) === 0) {
    const accountMenu = page
      .locator('[data-slot="sidebar.settings"] button[aria-haspopup="menu"]')
      .first()
    await expect(accountMenu).toBeVisible()
    await accountMenu.click()
    const menu = page.getByRole('menu')
    await expect(menu).toBeVisible()
    await menu.getByRole('menuitem', { name: 'Settings', exact: true }).click()
    await expect(panel).toBeVisible()
  }
  return panel
}

/**
 * Switch the real DSH theme through General -> Appearance and verify the
 * theme button and the real document palette both followed. The settings
 * overlay is closed again with Escape after the switch.
 * @param page - Playwright page showing the DSH Web GUI.
 * @param theme - Appearance button to press.
 */
export async function switchThemeViaSettings(page: Page, theme: DshThemePreference): Promise<void> {
  const panel = await ensureSettingsOpen(page)
  const button = panel.getByRole('button', { name: THEME_LABELS[theme], exact: true })
  await expect(button).toBeVisible()
  await button.click()
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  if (theme === 'dark') {
    await expect(page.locator('body')).toHaveAttribute('data-ds-dark-theme', '')
    await expect
      .poll(() => page.evaluate(() => document.documentElement.dataset.dsThemeSource))
      .toBe('dark')
  } else if (theme === 'light') {
    await expect(page.locator('body')).not.toHaveAttribute('data-ds-dark-theme', '')
    await expect
      .poll(() => page.evaluate(() => document.documentElement.dataset.dsThemeSource))
      .toBe('light')
  }
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
}
