/**
 * Playwright-side helpers for opening the harness and observing the real DOM
 * and RPC transcript. Assertions use generated artifact APIs and role/label
 * selectors by the stable `dshgg-<local>_` class prefix where a row has no
 * distinct accessible role of its own; the path hash stays out of tests.
 */

import { expect, type Page } from '@playwright/test'
import type { E2eApi, E2eNotice, E2eOpenedTab, E2eRpcCall } from './api.ts'

/**
 * Selector for one authored class by its stable `dshgg-<local>_` prefix. The
 * build scopes classes with a path hash, so tests never spell the hash.
 */
export function scopedClass(name: string): string {
  return `[class*="${name}_"]`
}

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

/**
 * Navigate to one harness view and wait for the real bundle to mount. A boot
 * or render failure fails with the harness's own message.
 */
export async function openView(
  page: Page,
  baseUrl: string,
  query: Readonly<Record<string, string>>,
): Promise<void> {
  await page.goto(`${baseUrl}/?${new URLSearchParams(query).toString()}`)
  await page.waitForFunction(() => {
    const api = window.__E2E__
    return api !== undefined && api.status !== 'loading'
  })
  const failure = await page.evaluate(() => {
    const api = window.__E2E__
    if (api?.status !== 'error') return null
    return api.error ?? document.body.textContent ?? 'the harness failed without a message'
  })
  expect(failure, `harness boot failed: ${failure ?? ''}`).toBeNull()
}

/** Navigate to the harness and wait for the real bundle and panel to mount. */
export async function openPanel(page: Page, baseUrl: string, sessionId: string): Promise<void> {
  await openView(page, baseUrl, { session: sessionId })
  await expect(page.locator('.dshgg-root')).toBeVisible()
}

/** Read the API snapshot without functions. */
export async function readE2eState(
  page: Page,
): Promise<Pick<E2eApi, 'status' | 'error' | 'sessionId' | 'moduleId' | 'mounted' | 'notices'>> {
  return page.evaluate(() => ({
    status: window.__E2E__.status,
    error: window.__E2E__.error,
    sessionId: window.__E2E__.sessionId,
    moduleId: window.__E2E__.moduleId,
    mounted: window.__E2E__.mounted,
    notices: [...window.__E2E__.notices],
  }))
}

/** Read every RPC request the page made so far. */
export async function rpcCalls(page: Page): Promise<E2eRpcCall[]> {
  return page.evaluate(() =>
    window.__E2E__.calls.map((call) => ({
      op: call.op,
      body: { ...call.body },
      ...(call.watch === undefined ? {} : { watch: { ...call.watch } }),
    })),
  )
}

/** Read the diff tabs the panel asked the right Sidebar to open. */
export async function openedTabs(page: Page): Promise<E2eOpenedTab[]> {
  return page.evaluate(() =>
    window.__E2E__.openedTabs.map((tab) => ({
      kind: tab.kind,
      ...(tab.options === undefined ? {} : { options: { ...tab.options } }),
    })),
  )
}

/** Read watch calls with their last observed response and panel ids. */
export async function watchCalls(page: Page): Promise<E2eRpcCall[]> {
  return (await rpcCalls(page)).filter((call) => call.op === 'watch')
}

/** Read currently displayed host notices. */
export async function notices(page: Page): Promise<E2eNotice[]> {
  return page.evaluate(() => [...window.__E2E__.notices])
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
