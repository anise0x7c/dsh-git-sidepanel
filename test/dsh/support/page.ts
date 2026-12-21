/**
 * Playwright helpers for the real DSH Web GUI.
 *
 * The test profile already acknowledges the preview notice and disables
 * credential onboarding, so first-run dialogs should not appear. The dismissal
 * helper is a structural safety net: it never matches localized text, using
 * only dialog roles, attributes and icon-only close buttons.
 */
import { expect, type Page } from '@playwright/test'

const ROOT_SELECTOR = '[data-slot="root"]'
const DIALOG_SELECTOR = '[role="dialog"][aria-modal="true"]'
const PLUGIN_ROOT_SELECTOR = '.dshgg-root[data-dsh-git-sidepanel]'

/** Options for dismissing first-run dialogs. */
export interface DismissOnboardingOptions {
  /** How long to keep watching for late dialogs, in milliseconds (default 2000). */
  readonly timeoutMs?: number
}

/**
 * Dismiss any first-run modal that still covers the page.
 *
 * Structural strategy: prefer an icon-only close button inside the topmost
 * dialog, otherwise click the first enabled button (onboarding dialogs place
 * the dismiss/later action first; the preview notice has one acknowledge
 * button). Escape is tried as a last resort. Localized labels are never used.
 * @param page - Playwright page showing the DSH Web GUI.
 * @param options - timeout options.
 */
export async function dismissOnboarding(
  page: Page,
  options: DismissOnboardingOptions = {},
): Promise<void> {
  const timeoutMs = options.timeoutMs ?? 2000
  const deadline = Date.now() + timeoutMs
  let quietSince: number | undefined
  while (Date.now() < deadline) {
    const dialogs = page.locator(`${DIALOG_SELECTOR}:visible`)
    const count = await dialogs.count()
    if (count === 0) {
      const inert = await page.evaluate(
        () => document.getElementById('root')?.hasAttribute('inert') === true,
      )
      if (!inert) {
        if (quietSince === undefined) quietSince = Date.now()
        if (Date.now() - quietSince >= 150) return
      } else {
        quietSince = undefined
      }
      await page.waitForTimeout(50)
      continue
    }
    quietSince = undefined
    const dialog = dialogs.nth(count - 1)
    let clicked = false
    const buttons = dialog.locator('button:not([disabled])')
    const buttonCount = await buttons.count()
    for (let index = 0; index < buttonCount; index += 1) {
      const button = buttons.nth(index)
      const iconOnly = await button.evaluate(
        (element) =>
          (element.textContent ?? '').trim() === '' && element.querySelector('svg') !== null,
      )
      if (iconOnly) {
        await button.click()
        clicked = true
        break
      }
    }
    if (!clicked && buttonCount > 0) {
      await buttons.first().click()
      clicked = true
    }
    if (!clicked) await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached', timeout: 750 }).catch(() => undefined)
    if (await dialog.isVisible().catch(() => false)) {
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'detached', timeout: 250 }).catch(() => undefined)
    }
  }
  const remaining = await page.locator(`${DIALOG_SELECTOR}:visible`).count()
  const inert = await page.evaluate(
    () => document.getElementById('root')?.hasAttribute('inert') === true,
  )
  if (remaining > 0 || inert) {
    throw new Error(
      `dismissOnboarding: the page is still blocked after ${timeoutMs}ms ` +
        `(${remaining} open modal dialog(s), root inert=${String(inert)}). ` +
        'The test profile disables first-run onboarding; a new dialog needs an explicit helper.',
    )
  }
}

/**
 * Open the real DSH Web GUI through its token URL, wait for the application
 * root and clear any remaining first-run modal.
 * @param page - Playwright page.
 * @param tokenUrl - tokenized URL printed by the DSH instance.
 */
export async function openDshPage(page: Page, tokenUrl: string): Promise<void> {
  await page.goto(tokenUrl, { waitUntil: 'domcontentloaded' })
  await expect(page.locator(ROOT_SELECTOR)).toBeVisible()
  await dismissOnboarding(page)
}

/**
 * Open the Git sidepanel for one Session: select the Session row when needed,
 * expand the right Sidebar, click the plugin's guide entry and wait for the
 * mounted panel root.
 * @param page - Playwright page already on the DSH Web GUI.
 * @param sessionId - Session whose right Sidebar should show the panel.
 */
export async function openGitPanel(page: Page, sessionId: string): Promise<void> {
  const pluginRoot = page.locator(PLUGIN_ROOT_SELECTOR)
  if (await pluginRoot.isVisible().catch(() => false)) return

  const sessionScope = page.locator(`[data-sidebar-right-session="${sessionId}"]`)
  if ((await sessionScope.count()) === 0) {
    const sessionRow = page.locator(`[data-row-key="session:${sessionId}"]`)
    if (!(await sessionRow.isVisible().catch(() => false))) {
      const collapsedWorkspaces = page.locator(
        '[data-row-key^="workspace:"][aria-expanded="false"]',
      )
      const collapsedCount = await collapsedWorkspaces.count()
      for (let index = 0; index < collapsedCount; index += 1) {
        await collapsedWorkspaces
          .nth(index)
          .click()
          .catch(() => undefined)
      }
    }
    await expect(sessionRow).toBeVisible()
    await sessionRow.click()
  }
  await expect(sessionScope.first()).toBeAttached()

  const openPanel = page.locator(
    `[data-sidebar-right-session="${sessionId}"][data-sidebar-right-open="true"]`,
  )
  if (!(await openPanel.isVisible().catch(() => false))) {
    const expand = page.locator('[data-sidebar-right-expand]')
    await expect(expand).toBeVisible()
    await expand.click()
  }
  await expect(openPanel).toBeVisible()

  const entry = openPanel.locator('[data-sidebar-right-guide-entry="dsh-git-sidepanel"]')
  await expect(entry).toBeVisible()
  await entry.click()
  await expect(pluginRoot).toBeVisible()
}
