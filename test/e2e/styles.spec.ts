/**
 * Real-browser visual and behavior checks for the standard CSS Modules build.
 *
 * These tests read computed styles, layout geometry and real interactions from
 * the shipped browser bundle in Chromium. They never inspect authored CSS
 * source text: scoped class prefixes, shared primitives, cross-module context,
 * themes, hover/focus states, reduced motion and every major surface are
 * exercised through the running DOM.
 */

import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { openPanel, openView, rpcCalls, scopedClass, trackPage } from './support/page.ts'
import {
  commitAll,
  createTempRoot,
  git,
  initRepo,
  removeTempRoot,
  writeRepoFile,
} from './support/repo.ts'
import { type E2eHostServer, startE2eHost } from './support/server.ts'

let host: E2eHostServer

test.beforeAll(async () => {
  host = await startE2eHost()
})

test.afterAll(async () => {
  await host.close()
})

function useSession(sessionId: string, directory: string): () => void {
  host.addSession(sessionId, directory)
  return () => host.removeSession(sessionId)
}

/** Read selected computed properties from the first element matching a selector. */
async function styleOf(
  page: Page,
  selector: string,
  properties: readonly string[],
): Promise<Record<string, string>> {
  return page.evaluate(
    ({ selector, properties }) => {
      const element = document.querySelector<HTMLElement>(selector)
      if (element === null) throw new Error(`no element for ${selector}`)
      const style = getComputedStyle(element)
      return Object.fromEntries(properties.map((name) => [name, style.getPropertyValue(name)]))
    },
    { selector, properties },
  )
}

/** Read selected computed properties from one locator's element. */
async function styleOfLocator(
  locator: Locator,
  properties: readonly string[],
): Promise<Record<string, string>> {
  return locator.evaluate((element, names) => {
    const style = getComputedStyle(element)
    return Object.fromEntries(names.map((name) => [name, style.getPropertyValue(name)]))
  }, properties)
}

/** Viewport use/reduced-motion emulation helper for one page. */
async function setReducedMotion(page: Page, reduce: boolean): Promise<void> {
  await page.emulateMedia({ reducedMotion: reduce ? 'reduce' : 'no-preference' })
}

test('scoped CSS Modules carry shared primitives, cross-module context and row geometry', async ({
  page,
}) => {
  const root = await createTempRoot()
  const repo = await initRepo(path.join(root, 'alpha'))
  const sessionId = `session-${randomUUID()}`
  const releaseSession = useSession(sessionId, repo)
  const diagnostics = trackPage(page)
  try {
    await writeRepoFile(repo, 'src/app.js', 'const value = 1\n')
    await commitAll(repo, 'Initial commit')
    await writeRepoFile(repo, 'docs/guide.md', '# Guide\n')
    await commitAll(repo, 'Add guide')
    await writeRepoFile(repo, 'src/app.js', 'const value = 2\n')
    await writeRepoFile(repo, 'notes.txt', 'scratch\n')

    await openPanel(page, host.baseUrl, sessionId)
    const fileRow = page.locator(`${scopedClass('dshgg-fileRow')}[title="src/app.js"]`)
    await expect(fileRow).toBeVisible()
    await expect(page.locator(scopedClass('dshgg-graphRow'))).toHaveCount(2)

    const audit = await page.evaluate(() => {
      const root = document.querySelector<HTMLElement>('.dshgg-root')
      if (root === null) throw new Error('no .dshgg-root')
      const allowedRaw = new Set(['dshgg-root', 'dshgg-graphGap', 'dshgg-graphLines'])
      const scopedPattern = /^dshgg-[A-Za-z0-9-]+_[A-Za-z0-9_-]+$/
      const invalid: string[] = []
      for (const element of root.querySelectorAll<HTMLElement>('[class]')) {
        for (const token of element.classList) {
          if (token.startsWith('dshgg-') && !allowedRaw.has(token) && !scopedPattern.test(token)) {
            invalid.push(token)
          }
        }
      }
      const tokensOf = (selector: string): string[] => {
        const element = document.querySelector<HTMLElement>(selector)
        if (element === null) throw new Error(`no element for ${selector}`)
        return [...element.classList]
      }
      const tags = [
        ...document.querySelectorAll<HTMLStyleElement>('style[data-plugin="dsh-git-sidepanel"]'),
      ]
      const css = tags.map((tag) => tag.textContent ?? '').join('\n')
      const section = document.querySelector<HTMLElement>('section[data-section="workspace"]')
      const header = section?.querySelector<HTMLElement>('[data-section-header]') ?? null
      const actions = section?.querySelector<HTMLElement>('[data-section-actions]') ?? null
      return {
        invalid,
        styleTagCount: tags.length,
        css,
        toolbar: tokensOf('[class*="dshgg-toolbar_"]'),
        chip: tokensOf('[class*="dshgg-pickerChip_"]'),
        graphRow: tokensOf('[class*="dshgg-graphRow_"]'),
        fileRow: tokensOf('[class*="dshgg-fileRow_"][title="src/app.js"]'),
        headerExists: header !== null,
        actionsExists: actions !== null,
      }
    })
    expect(audit.invalid).toEqual([])
    expect(audit.styleTagCount).toBe(1)
    expect(audit.css).toContain('.dshgg-root')
    expect(audit.css).toContain('.dshgg-toolbar_')
    expect(audit.css).toContain('.dshgg-fileRow_')
    expect(audit.css).not.toContain(':global(')
    expect(audit.headerExists).toBe(true)
    expect(audit.actionsExists).toBe(true)

    const toolbarToken = audit.toolbar.find((token) => token.startsWith('dshgg-toolbar_'))
    expect(toolbarToken).toMatch(/^dshgg-toolbar_[A-Za-z0-9_-]+$/)
    expect(audit.chip.some((token) => token.startsWith('dshgg-pickerChip_'))).toBe(true)

    // A row composes the shared controls primitive and its own feature class,
    // and the two modules keep distinct path hashes.
    const graphFeature = audit.graphRow.find((token) => token.startsWith('dshgg-graphRow_'))
    const graphShared = audit.graphRow.find((token) => token.startsWith('dshgg-row_'))
    const fileFeature = audit.fileRow.find((token) => token.startsWith('dshgg-fileRow_'))
    const fileShared = audit.fileRow.find((token) => token.startsWith('dshgg-row_'))
    expect(graphFeature).toBeDefined()
    expect(fileFeature).toBeDefined()
    expect(graphShared).toBe(fileShared)
    expect(graphFeature?.split('_').at(-1)).not.toBe(graphShared?.split('_').at(-1))

    const toolbar = await styleOf(page, scopedClass('dshgg-toolbar'), [
      'height',
      'box-sizing',
      'border-bottom-width',
      'display',
      'align-items',
      'padding-left',
    ])
    expect(toolbar.height).toBe('38px')
    expect(toolbar['box-sizing']).toBe('border-box')
    expect(Number.parseFloat(toolbar['border-bottom-width'] ?? '')).toBeLessThanOrEqual(1)
    expect(toolbar.display).toBe('flex')
    expect(toolbar['align-items']).toBe('center')
    expect(toolbar['padding-left']).toBe('6px')

    const section = await styleOf(page, 'section[data-section="workspace"]', [])
    expect(section).toEqual({})
    const header = await styleOf(page, 'section[data-section="workspace"] [data-section-header]', [
      'height',
      'position',
      'top',
      'z-index',
      'display',
      'align-items',
      'gap',
      'background-color',
    ])
    expect(header.height).toBe('30px')
    expect(header.position).toBe('sticky')
    expect(header.top).toBe('0px')
    expect(header['z-index']).toBe('1')
    expect(header.display).toBe('flex')
    expect(header['align-items']).toBe('center')
    expect(header.gap).toBe('2px')
    expect(header['background-color']).toBe('rgb(255, 255, 255)')

    const row = await styleOfLocator(fileRow, [
      'height',
      'display',
      'align-items',
      'padding-left',
      'padding-right',
      'gap',
      'border-radius',
      'cursor',
      'user-select',
    ])
    expect(row.height).toBe('22px')
    expect(row.display).toBe('flex')
    expect(row['align-items']).toBe('center')
    // The nested change group keeps its inline indentation step on top of the
    // shared right inset; the graph row below carries the bare 6px row padding.
    expect(row['padding-left']).toBe('20px')
    expect(row['padding-right']).toBe('6px')
    expect(row.gap).toBe('6px')
    expect(row['border-radius']).toBe('6px')
    expect(row.cursor).toBe('pointer')
    expect(row['user-select']).toBe('none')

    const chip = await styleOf(page, scopedClass('dshgg-pickerChip'), [
      'height',
      'border-top-width',
      'border-radius',
      'display',
      'align-items',
      'cursor',
    ])
    expect(chip.height).toBe('28px')
    expect(chip['border-top-width']).toBe('0px')
    expect(chip['border-radius']).toBe('4px')
    expect(chip.display).toBe('flex')
    expect(chip['align-items']).toBe('center')

    // Cross-module context: the section action strip sizes shared icon buttons
    // through the stable data attribute, while a file row applies its compact
    // row action variant and nested hover surface.
    const actionsButton = page
      .locator('section[data-section="workspace"] [data-section-actions]')
      .getByRole('button', { name: 'More actions...' })
    const actionStyle = await styleOfLocator(actionsButton, [
      'width',
      'height',
      'border-top-width',
      'background-clip',
    ])
    expect(actionStyle.width).toBe('30px')
    expect(actionStyle.height).toBe('30px')
    expect(actionStyle['border-top-width']).toBe('2px')
    expect(actionStyle['background-clip']).toBe('padding-box')
    const actionIcon = await styleOfLocator(actionsButton.locator('svg'), ['width', 'height'])
    expect(actionIcon.width).toBe('16px')
    expect(actionIcon.height).toBe('16px')

    const rowAction = fileRow.getByRole('button', { name: 'Stage change' })
    const rowActionStyle = await styleOfLocator(rowAction, [
      'width',
      'height',
      'border-top-width',
      'background-clip',
      'padding-top',
    ])
    expect(rowActionStyle.width).toBe('22px')
    expect(rowActionStyle.height).toBe('22px')
    expect(rowActionStyle['border-top-width']).toBe('2px')
    expect(rowActionStyle['background-clip']).toBe('padding-box')
    expect(rowActionStyle['padding-top']).toBe('2px')

    const graph = await styleOfLocator(page.locator(scopedClass('dshgg-graphRow')).first(), [
      'height',
      'padding-left',
      'padding-right',
      'border-radius',
    ])
    expect(graph.height).toBe('22px')
    expect(graph['padding-left']).toBe('6px')
    expect(graph['padding-right']).toBe('6px')
    expect(graph['border-radius']).toBe('6px')
    const graphLayer = await styleOf(page, scopedClass('dshgg-graphLayer'), [
      'position',
      'top',
      'left',
      'pointer-events',
    ])
    expect(graphLayer.position).toBe('absolute')
    expect(graphLayer.top).toBe('0px')
    expect(graphLayer.left).toBe('6px')
    expect(graphLayer['pointer-events']).toBe('none')
    const graphEdge = await styleOf(page, scopedClass('dshgg-graphEdge'), [
      'fill',
      'stroke-width',
      'stroke-linecap',
    ])
    expect(graphEdge.fill).toBe('none')
    expect(graphEdge['stroke-width']).toBe('1px')
    expect(graphEdge['stroke-linecap']).toBe('round')

    // Hover reveals the row's inline actions and paints the shared hover fill.
    const actions = styleOfLocator(fileRow.locator(scopedClass('dshgg-fileActions')), ['opacity'])
    expect((await actions).opacity).toBe('0')
    await fileRow.hover()
    await expect
      .poll(
        async () =>
          (await styleOfLocator(fileRow.locator(scopedClass('dshgg-fileActions')), ['opacity']))
            .opacity,
      )
      .toBe('1')
    await expect
      .poll(async () => (await styleOfLocator(fileRow, ['background-color']))['background-color'])
      .toBe('rgba(208, 215, 222, 0.32)')

    // Keyboard focus keeps the shared focus ring on the row surface while the
    // selection button owns the focus itself.
    const fileOpen = fileRow.getByRole('button', { name: 'Modified src/app.js' })
    await page.keyboard.press('Tab')
    await fileOpen.focus()
    await expect(fileOpen).toBeFocused()
    const focus = await styleOfLocator(fileRow, [
      'outline-style',
      'outline-width',
      'outline-color',
      'outline-offset',
    ])
    expect(focus['outline-style']).toBe('solid')
    expect(focus['outline-width']).toBe('2px')
    expect(focus['outline-offset']).toBe('-2px')

    // The Source Control menu lives in the section header; opening it raises
    // the sticky header through the semantic :has([role="menu"]) rule.
    const scmTrigger = page
      .locator('section[data-section="workspace"] [data-section-actions]')
      .getByRole('button', { name: 'More actions...' })
    await scmTrigger.click()
    const menu = page.getByRole('menu', { name: 'More actions...' })
    await expect(menu).toBeVisible()
    await expect
      .poll(
        async () =>
          (
            await styleOf(page, 'section[data-section="workspace"] [data-section-header]', [
              'z-index',
            ])
          )['z-index'],
      )
      .toBe('2')
    const menuStyle = await styleOfLocator(menu, [
      'position',
      'min-width',
      'padding',
      'border-radius',
      'background-color',
      'box-shadow',
      'backdrop-filter',
      'max-height',
    ])
    expect(menuStyle.position).toBe('fixed')
    expect(menuStyle['min-width']).toBe('260px')
    expect(menuStyle.padding).toBe('4px')
    expect(menuStyle['border-radius']).toBe('8px')
    expect(menuStyle['background-color']).toBe('rgba(255, 255, 255, 0.94)')
    expect(menuStyle['box-shadow']).not.toBe('none')
    expect(menuStyle['backdrop-filter']).toBe('blur(12px)')

    const firstItem = menu.getByRole('menuitem').first()
    await expect(firstItem).toBeVisible()
    const itemStyle = await styleOfLocator(firstItem, [
      'min-height',
      'gap',
      'padding',
      'border-radius',
      'background-color',
    ])
    expect(itemStyle['min-height']).toBe('32px')
    expect(itemStyle.gap).toBe('8px')
    expect(itemStyle.padding).toBe('5px 8px')
    expect(itemStyle['border-radius']).toBe('6px')
    expect(itemStyle['background-color']).toBe('rgba(0, 0, 0, 0)')
    await firstItem.hover()
    await expect
      .poll(async () => (await styleOfLocator(firstItem, ['background-color']))['background-color'])
      .toBe('rgba(208, 215, 222, 0.32)')
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    expect(diagnostics.errors).toEqual([])
  } finally {
    diagnostics.dispose()
    releaseSession()
    await removeTempRoot(root)
  }
})

test('commit box, floating prompt and output overlay render their real surfaces', async ({
  page,
}) => {
  const root = await createTempRoot()
  const repo = await initRepo(path.join(root, 'alpha'))
  const sessionId = `session-${randomUUID()}`
  const releaseSession = useSession(sessionId, repo)
  const diagnostics = trackPage(page)
  try {
    await writeRepoFile(repo, 'src/app.js', 'base\n')
    await commitAll(repo, 'Base commit')
    await writeRepoFile(repo, 'src/app.js', 'changed\n')

    await openPanel(page, host.baseUrl, sessionId)
    await expect(page.getByRole('button', { name: 'Modified src/app.js' })).toBeVisible()

    const message = page.getByRole('textbox', { name: 'Commit' })
    await expect(message).toBeVisible()
    const box = await styleOfLocator(message, [
      'box-sizing',
      'padding-left',
      'padding-right',
      'background-color',
      'border-top-width',
      'border-top-color',
      'border-radius',
      'font-size',
      'line-height',
      'resize',
    ])
    expect(box['box-sizing']).toBe('border-box')
    expect(box['padding-left']).toBe('8px')
    expect(box['padding-right']).toBe('36px')
    expect(box['background-color']).toBe('rgb(255, 255, 255)')
    expect(box['border-top-width']).toBe('1px')
    expect(box['border-radius']).toBe('6px')
    expect(box['font-size']).toBe('13px')
    expect(box['line-height']).toBe('20px')
    expect(box.resize).toBe('none')
    await message.click()
    await expect
      .poll(async () => (await styleOfLocator(message, ['border-top-color']))['border-top-color'])
      .toBe('rgb(9, 105, 218)')

    const commitBox = await styleOfLocator(
      message.locator('xpath=ancestor::*[contains(@class,"dshgg-commitBox_")][1]'),
      ['display', 'flex-direction', 'gap', 'padding'],
    )
    expect(commitBox.display).toBe('flex')
    expect(commitBox['flex-direction']).toBe('column')
    expect(commitBox.gap).toBe('8px')
    expect(commitBox.padding).toBe('10px 8px 8px')

    const actions = page.locator(scopedClass('dshgg-commitActions'))
    const actionsStyle = await styleOfLocator(actions, ['height', 'display', 'position', 'opacity'])
    expect(actionsStyle.height).toBe('28px')
    expect(actionsStyle.display).toBe('flex')
    expect(actionsStyle.position).toBe('relative')
    expect(actionsStyle.opacity).toBe('0.4')
    const main = actions.locator(scopedClass('dshgg-commitMain'))
    const mainStyle = await styleOfLocator(main, [
      'height',
      'background-color',
      'color',
      'border-top-left-radius',
      'border-top-right-radius',
      'font-size',
      'font-weight',
    ])
    expect(mainStyle.height).toBe('28px')
    expect(mainStyle['background-color']).toBe('rgb(9, 105, 218)')
    expect(mainStyle.color).toBe('rgb(255, 255, 255)')
    expect(mainStyle['border-top-left-radius']).toBe('4px')
    expect(mainStyle['border-top-right-radius']).toBe('0px')
    expect(mainStyle['font-size']).toBe('12px')
    expect(mainStyle['font-weight']).toBe('600')
    const expand = actions.locator(scopedClass('dshgg-commitExpand'))
    const expandStyle = await styleOfLocator(expand, ['width', 'height', 'padding-left'])
    expect(expandStyle.width).toBe('30px')
    expect(expandStyle.height).toBe('28px')
    expect(expandStyle['padding-left']).toBe('0px')
    const divider = await styleOfLocator(actions.locator(scopedClass('dshgg-commitDivider')), [
      'width',
      'margin-top',
      'background-color',
      'opacity',
    ])
    expect(divider.width).toBe('0.5px')
    expect(divider['margin-top']).toBe('6px')
    expect(divider['background-color']).toBe('rgb(255, 255, 255)')
    expect(divider.opacity).toBe('0.35')

    await message.fill('A commit message')
    await expect(actions).not.toHaveAttribute('data-disabled', 'true')
    await expect.poll(async () => (await styleOfLocator(actions, ['opacity'])).opacity).toBe('1')
    await expect(main).toBeEnabled()
    const suggest = page.getByRole('button', { name: 'AI commit message' })
    const suggestStyle = await styleOfLocator(suggest, [
      'position',
      'width',
      'height',
      'right',
      'border-radius',
      'padding-left',
    ])
    expect(suggestStyle.position).toBe('absolute')
    expect(suggestStyle.width).toBe('24px')
    expect(suggestStyle.height).toBe('24px')
    expect(suggestStyle.right).toBe('3px')
    expect(suggestStyle['border-radius']).toBe('4px')
    expect(suggestStyle['padding-left']).toBe('0px')

    // Floating discard prompt: modal bottom-anchored surface and motion.
    const discard = page.getByRole('button', { name: 'Discard unstaged changes' })
    await discard.click()
    const dialog = page.getByRole('alertdialog')
    await expect(dialog).toBeVisible()
    const motion = await styleOf(page, scopedClass('dshgg-promptMotion'), [
      'position',
      'z-index',
      'overflow',
      'pointer-events',
    ])
    expect(motion.position).toBe('absolute')
    expect(motion['z-index']).toBe('25')
    expect(motion.overflow).toBe('clip')
    expect(motion['pointer-events']).toBe('none')
    const layer = await styleOf(page, scopedClass('dshgg-floatingPanelLayer'), [
      'position',
      'inset',
      'z-index',
      'display',
      'justify-content',
      'align-items',
      'pointer-events',
    ])
    expect(layer.position).toBe('absolute')
    expect(layer.zIndex ?? layer['z-index']).toBe('25')
    expect(layer.display).toBe('flex')
    expect(['flow-end', 'flex-end']).toContain(layer['justify-content'])
    expect(layer['align-items']).toBe('center')
    expect(layer['pointer-events']).toBe('none')
    const panelStyle = await styleOfLocator(dialog, [
      'display',
      'flex-direction',
      'width',
      'max-height',
      'padding-left',
      'padding-right',
      'border-top-width',
      'border-radius',
      'background-color',
      'backdrop-filter',
      'pointer-events',
      'animation-name',
      'box-sizing',
    ])
    expect(panelStyle.display).toBe('flex')
    expect(panelStyle['flex-direction']).toBe('column')
    expect(panelStyle['max-height']).toBe('100%')
    expect(panelStyle['border-top-width']).toBe('1px')
    expect(panelStyle['border-radius']).toBe('8px')
    expect(panelStyle['background-color']).toBe('rgba(255, 255, 255, 0.94)')
    expect(panelStyle['backdrop-filter']).toBe('blur(12px)')
    expect(panelStyle['pointer-events']).toBe('auto')
    expect(panelStyle['animation-name']).toBe('dshgg-prompt-rise')
    expect(panelStyle['box-sizing']).toBe('border-box')
    const bodyStyle = await styleOf(page, scopedClass('dshgg-floatingPanelBody'), [
      'padding',
      'overflow-y',
    ])
    expect(bodyStyle.padding).toBe('14px 12px')
    expect(bodyStyle['overflow-y']).toBe('auto')
    const footerStyle = await styleOf(page, scopedClass('dshgg-floatingPanelFooter'), [
      'display',
      'justify-content',
      'gap',
      'padding',
      'border-top-width',
    ])
    expect(footerStyle.display).toBe('flex')
    expect(['flow-end', 'flex-end']).toContain(footerStyle['justify-content'])
    expect(footerStyle.gap).toBe('8px')
    expect(footerStyle.padding).toBe('10px 12px')
    expect(footerStyle['border-top-width']).toBe('1px')
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)

    // Output card reuses the details card and adds its own scrolling layout.
    const toolbar = page.locator(scopedClass('dshgg-toolbar'))
    await toolbar.getByRole('button', { name: 'More actions...' }).click()
    await page
      .getByRole('menu', { name: 'More actions...' })
      .getByRole('menuitem', { name: 'Show Output' })
      .click()
    const output = page.locator(scopedClass('dshgg-outputView'))
    await expect(output).toBeVisible()
    const cardStyle = await styleOf(page, scopedClass('dshgg-outputCard'), [
      'display',
      'flex-direction',
      'overflow',
      'padding-bottom',
      'border-top-width',
      'border-radius',
      'background-color',
      'backdrop-filter',
      'pointer-events',
    ])
    expect(cardStyle.display).toBe('flex')
    expect(cardStyle['flex-direction']).toBe('column')
    expect(cardStyle.overflow).toBe('hidden')
    expect(cardStyle['padding-bottom']).toBe('8px')
    expect(cardStyle['border-top-width']).toBe('1px')
    expect(cardStyle['border-radius']).toBe('8px')
    expect(cardStyle['background-color']).toBe('rgba(255, 255, 255, 0.94)')
    expect(cardStyle['backdrop-filter']).toBe('blur(12px)')
    expect(cardStyle['pointer-events']).toBe('auto')
    const cardMotion = await styleOf(page, scopedClass('dshgg-commitMotion'), [
      'position',
      'z-index',
      'display',
      'pointer-events',
      'animation-name',
    ])
    expect(cardMotion.position).toBe('absolute')
    expect(cardMotion['z-index']).toBe('15')
    expect(cardMotion.display).toBe('flex')
    expect(cardMotion['pointer-events']).toBe('none')
    expect(cardMotion['animation-name']).toBe('dshgg-details-enter')
    const tabsStyle = await styleOf(page, scopedClass('dshgg-outputTabs'), [
      'display',
      'gap',
      'margin-bottom',
    ])
    expect(tabsStyle.display).toBe('flex')
    expect(tabsStyle.gap).toBe('6px')
    expect(tabsStyle['margin-bottom']).toBe('8px')
    const selectedTab = page.locator(`${scopedClass('dshgg-outputTab')}[aria-pressed="true"]`)
    const selectedTabStyle = await styleOfLocator(selectedTab, [
      'height',
      'background-color',
      'font-weight',
      'border-top-left-radius',
    ])
    expect(selectedTabStyle.height).toBe('26px')
    expect(selectedTabStyle['background-color']).toBe('rgb(246, 248, 250)')
    expect(selectedTabStyle['font-weight']).toBe('500')
    expect(selectedTabStyle['border-top-left-radius']).toBe('8px')
    const unselectedTab = page
      .locator(`${scopedClass('dshgg-outputTab')}:not([aria-pressed="true"])`)
      .first()
    const unselectedStyle = await styleOfLocator(unselectedTab, ['background-color', 'font-weight'])
    expect(unselectedStyle['background-color']).toBe('rgba(0, 0, 0, 0)')
    expect(unselectedStyle['font-weight']).toBe('400')
    await unselectedTab.hover()
    await expect
      .poll(async () => (await styleOfLocator(unselectedTab, ['outline-style']))['outline-style'])
      .toBe('solid')
    const outputBody = await styleOf(page, scopedClass('dshgg-outputBody'), [
      'overflow',
      'font-size',
      'line-height',
      'background-color',
      'border-top-left-radius',
    ])
    expect(outputBody.overflow).toBe('auto')
    expect(outputBody['font-size']).toBe('11px')
    expect(outputBody['line-height']).toBe('18px')
    expect(outputBody['background-color']).toBe('rgb(246, 248, 250)')
    expect(outputBody['border-top-left-radius']).toBe('8px')
    expect(diagnostics.errors).toEqual([])
  } finally {
    diagnostics.dispose()
    releaseSession()
    await removeTempRoot(root)
  }
})

test('the toolbar picker keeps two columns and stacks them in a narrow container', async ({
  page,
}) => {
  const root = await createTempRoot()
  const workspace = path.join(root, 'workspace')
  const alpha = await initRepo(path.join(workspace, 'alpha'))
  const beta = await initRepo(path.join(workspace, 'beta'))
  await writeRepoFile(alpha, 'alpha.txt', 'alpha\n')
  await commitAll(alpha, 'Alpha initial')
  await git(alpha, 'branch', 'feature/alpha')
  await writeRepoFile(beta, 'beta.txt', 'beta\n')
  await commitAll(beta, 'Beta initial')
  await git(beta, 'branch', 'feature/beta')
  const sessionId = `session-${randomUUID()}`
  const releaseSession = useSession(sessionId, workspace)
  const diagnostics = trackPage(page)
  try {
    await openPanel(page, host.baseUrl, sessionId)
    const chip = page.locator(scopedClass('dshgg-pickerChip'))
    await expect(chip).toContainText('alpha')
    await chip.click()
    const dialog = page.getByRole('alertdialog', { name: 'Switch repository and branch' })
    await expect(dialog).toBeVisible()
    const repositories = page.locator('fieldset[aria-label="Repositories"]')
    const branches = page.locator('fieldset[aria-label="Branches"]')
    await expect(repositories).toBeVisible()
    await expect(branches).toBeVisible()

    const picker = await styleOf(page, scopedClass('dshgg-pickerBody'), ['container-type'])
    expect(picker['container-type']).toBe('inline-size')
    const columns = await styleOf(page, scopedClass('dshgg-pickerColumns'), [
      'display',
      'flex-direction',
      'gap',
    ])
    expect(columns.display).toBe('flex')
    expect(columns['flex-direction']).toBe('row')
    expect(columns.gap).toBe('8px')
    const boxes = await Promise.all([repositories.boundingBox(), branches.boundingBox()])
    expect(boxes[0]?.width ?? 0).toBeGreaterThan(100)
    expect(boxes[1]?.width ?? 0).toBeGreaterThan(100)
    expect(boxes[0]?.x ?? 0).toBeLessThan(boxes[1]?.x ?? 0)
    const firstSection = await styleOfLocator(repositories, [
      'border-left-width',
      'padding-left',
      'min-width',
      'padding-top',
    ])
    expect(firstSection['border-left-width']).toBe('0px')
    expect(firstSection['padding-left']).toBe('0px')
    const secondSection = await styleOfLocator(branches, [
      'border-left-width',
      'border-left-style',
      'padding-left',
    ])
    expect(secondSection['border-left-width']).toBe('1px')
    expect(secondSection['border-left-style']).toBe('solid')
    expect(secondSection['padding-left']).toBe('8px')
    const list = await styleOfLocator(page.locator(scopedClass('dshgg-pickerList')).first(), [
      'max-height',
      'overflow-y',
      'gap',
      'overscroll-behavior',
    ])
    expect(list['max-height']).toBe('220px')
    expect(list['overflow-y']).toBe('auto')
    expect(list.gap).toBe('1px')
    expect(list['overscroll-behavior']).toBe('contain')
    const heading = await styleOf(page, scopedClass('dshgg-pickerHeading'), [
      'display',
      'gap',
      'padding',
      'color',
      'font-size',
    ])
    expect(heading.display).toBe('flex')
    expect(heading.gap).toBe('6px')
    expect(heading.padding).toBe('0px 6px 4px')
    expect(heading.color).toBe('rgb(87, 96, 106)')
    expect(heading['font-size']).toBe('12px')
    const currentRow = repositories.getByRole('button', { name: 'alpha' })
    const currentStyle = await styleOfLocator(currentRow, ['color', 'width', 'height'])
    expect(currentStyle.color).toBe('rgb(9, 105, 218)')
    expect(currentStyle.height).toBe('22px')
    const currentBranch = branches.getByRole('button', { name: 'main' })
    await expect(currentBranch).toBeDisabled()
    const currentBranchStyle = await styleOfLocator(currentBranch, [
      'color',
      'opacity',
      'cursor',
      'height',
    ])
    expect(currentBranchStyle.color).toBe('rgb(9, 105, 218)')
    expect(currentBranchStyle.opacity).toBe('1')
    expect(currentBranchStyle.cursor).toBe('default')
    expect(currentBranchStyle.height).toBe('22px')

    // The picker body is an inline-size container; a narrow pane stacks the two
    // columns and turns the divider into a top border.
    await page.evaluate(() => {
      const element = document.getElementById('root')
      if (element !== null) element.style.width = '320px'
    })
    await expect
      .poll(
        async () =>
          (await styleOf(page, scopedClass('dshgg-pickerColumns'), ['flex-direction']))[
            'flex-direction'
          ],
      )
      .toBe('column')
    const narrowBoxes = await Promise.all([repositories.boundingBox(), branches.boundingBox()])
    expect(narrowBoxes[0]?.y ?? 0).toBeLessThan(narrowBoxes[1]?.y ?? 0)
    const stacked = await styleOfLocator(branches, [
      'border-left-width',
      'border-top-width',
      'border-top-style',
      'padding-left',
      'padding-top',
    ])
    expect(stacked['border-left-width']).toBe('0px')
    expect(stacked['border-top-width']).toBe('1px')
    expect(stacked['border-top-style']).toBe('solid')
    expect(stacked['padding-left']).toBe('0px')
    expect(stacked['padding-top']).toBe('10px')
    const narrowList = await styleOfLocator(page.locator(scopedClass('dshgg-pickerList')).first(), [
      'max-height',
    ])
    expect(narrowList['max-height']).toBe('88px')

    // Picking a branch still works through the styled rows.
    await branches.getByRole('button', { name: 'feature/alpha' }).click()
    await expect.poll(() => chip.textContent()).toContain('feature/alpha')
    expect(diagnostics.errors).toEqual([])
  } finally {
    diagnostics.dispose()
    releaseSession()
    await removeTempRoot(root)
  }
})

test('the diff surface paints hunk and line colors in light and dark themes', async ({ page }) => {
  const root = await createTempRoot()
  const repo = await initRepo(path.join(root, 'alpha'))
  const sessionId = `session-${randomUUID()}`
  const releaseSession = useSession(sessionId, repo)
  const diagnostics = trackPage(page)
  try {
    await writeRepoFile(repo, 'src/app.js', 'const first = 1\nconst second = 2\n')
    await commitAll(repo, 'Base commit')
    await writeRepoFile(repo, 'src/app.js', 'const first = 1\nconst changed = 3\nconst extra = 4\n')
    await openPanel(page, host.baseUrl, sessionId)
    await expect(page.getByRole('button', { name: 'Modified src/app.js' })).toBeVisible()
    const calls = await rpcCalls(page)
    const repoId = calls
      .map((call) => call.body.repoId)
      .find((value): value is string => typeof value === 'string' && value !== '')
    expect(repoId).toBeDefined()
    if (repoId === undefined) throw new Error('no repository id recorded')
    await openView(page, host.baseUrl, {
      session: sessionId,
      view: 'diff',
      path: 'src/app.js',
      repoId,
    })
    const diffRoot = page.locator(scopedClass('dshgg-diffRoot'))
    await expect(diffRoot).toBeVisible()
    const added = page.locator(`${scopedClass('dshgg-diffLine')}[data-type="+"]`).first()
    const removed = page.locator(`${scopedClass('dshgg-diffLine')}[data-type="-"]`).first()
    await expect(added).toBeVisible()
    await expect(removed).toBeVisible()

    const rootStyle = await styleOfLocator(diffRoot, [
      'display',
      'flex-direction',
      'height',
      'min-height',
      'color',
      'font-size',
    ])
    expect(rootStyle.display).toBe('flex')
    expect(rootStyle['flex-direction']).toBe('column')
    expect(rootStyle.height).toBe('900px')
    expect(rootStyle['min-height']).toBe('0px')
    expect(rootStyle.color).toBe('rgb(31, 35, 40)')
    expect(rootStyle['font-size']).toBe('13px')
    const header = await styleOf(page, scopedClass('dshgg-diffHeader'), [
      'height',
      'box-sizing',
      'padding-left',
      'padding-right',
      'border-bottom-width',
    ])
    expect(header.height).toBe('38px')
    expect(header['box-sizing']).toBe('border-box')
    expect(header['padding-left']).toBe('10px')
    expect(header['padding-right']).toBe('6px')
    expect(header['border-bottom-width']).toBe('1px')
    const name = await styleOf(page, scopedClass('dshgg-diffName'), [
      'font-weight',
      'font-size',
      'white-space',
      'text-overflow',
    ])
    expect(name['font-weight']).toBe('600')
    expect(name['font-size']).toBe('13px')
    expect(name['white-space']).toBe('nowrap')
    expect(name['text-overflow']).toBe('ellipsis')
    const badge = await styleOf(page, scopedClass('dshgg-diffBadge'), [
      'height',
      'line-height',
      'border-radius',
      'background-color',
      'color',
      'font-size',
    ])
    expect(badge.height).toBe('20px')
    expect(badge['line-height']).toBe('20px')
    expect(badge['border-radius']).toBe('999px')
    expect(badge['background-color']).toBe('rgb(246, 248, 250)')
    expect(badge.color).toBe('rgb(87, 96, 106)')
    expect(badge['font-size']).toBe('11px')
    const body = await styleOf(page, scopedClass('dshgg-diffBody'), [
      'overflow',
      'padding',
      'font-size',
      'line-height',
    ])
    expect(body.overflow).toBe('auto')
    expect(body.padding).toBe('4px 0px 16px')
    expect(body['font-size']).toBe('11px')
    expect(body['line-height']).toBe('20px')
    const line = await styleOfLocator(added, [
      'display',
      'grid-template-columns',
      'min-height',
      'background-color',
    ])
    expect(line.display).toBe('grid')
    expect((line['grid-template-columns'] ?? '').startsWith('40px 40px 14px ')).toBe(true)
    expect(line['min-height']).toBe('20px')
    expect(line['background-color']).toBe('rgb(230, 255, 236)')
    const addedGutter = await styleOfLocator(added.locator(scopedClass('dshgg-gutter')).first(), [
      'background-color',
      'text-align',
      'user-select',
    ])
    expect(addedGutter['background-color']).toBe('rgb(204, 255, 216)')
    expect(addedGutter['text-align']).toBe('right')
    expect(addedGutter['user-select']).toBe('none')
    const addedMarker = await styleOfLocator(added.locator(scopedClass('dshgg-marker')), [
      'color',
      'text-align',
    ])
    expect(addedMarker.color).toBe('rgb(26, 127, 55)')
    expect(addedMarker['text-align']).toBe('center')
    const removedLine = await styleOfLocator(removed, ['background-color'])
    expect(removedLine['background-color']).toBe('rgb(255, 235, 233)')
    const removedGutter = await styleOfLocator(
      removed.locator(scopedClass('dshgg-gutter')).first(),
      ['background-color'],
    )
    expect(removedGutter['background-color']).toBe('rgb(255, 215, 213)')
    const removedMarker = await styleOfLocator(removed.locator(scopedClass('dshgg-marker')), [
      'color',
    ])
    expect(removedMarker.color).toBe('rgb(207, 34, 46)')
    const code = await styleOfLocator(added.locator(scopedClass('dshgg-code')), [
      'white-space',
      'padding-left',
      'padding-right',
    ])
    expect(code['white-space']).toBe('pre')
    expect(code['padding-left']).toBe('10px')
    expect(code['padding-right']).toBe('10px')

    await page.evaluate(() => document.body.setAttribute('data-ds-dark-theme', ''))
    await expect
      .poll(async () => (await styleOfLocator(diffRoot, ['color'])).color)
      .toBe('rgb(230, 237, 243)')
    await expect
      .poll(async () => (await styleOfLocator(added, ['background-color']))['background-color'])
      .toBe('rgb(18, 38, 30)')
    const darkRemoved = await styleOfLocator(removed, ['background-color'])
    expect(darkRemoved['background-color']).toBe('rgb(37, 23, 28)')
    const darkBadge = await styleOfLocator(page.locator(scopedClass('dshgg-diffBadge')), [
      'background-color',
    ])
    expect(darkBadge['background-color']).toBe('rgb(22, 27, 34)')

    // The refresh control reloads through the real Host route.
    const before = (await rpcCalls(page)).filter((call) => call.op === 'diff').length
    await page.getByRole('button', { name: 'Reload diff' }).click()
    await expect
      .poll(async () => (await rpcCalls(page)).filter((call) => call.op === 'diff').length)
      .toBeGreaterThan(before)
    expect(diagnostics.errors).toEqual([])
  } finally {
    diagnostics.dispose()
    releaseSession()
    await removeTempRoot(root)
  }
})

test('reduced motion removes transitions and entrance animations while keeping interactions', async ({
  page,
}) => {
  const root = await createTempRoot()
  const repo = await initRepo(path.join(root, 'alpha'))
  const sessionId = `session-${randomUUID()}`
  const releaseSession = useSession(sessionId, repo)
  const diagnostics = trackPage(page)
  try {
    await writeRepoFile(repo, 'src/app.js', 'base\n')
    await commitAll(repo, 'Base commit')
    await writeRepoFile(repo, 'src/app.js', 'changed\n')
    await openPanel(page, host.baseUrl, sessionId)
    await expect(page.getByRole('button', { name: 'Modified src/app.js' })).toBeVisible()

    await setReducedMotion(page, false)
    const pane = page.locator(scopedClass('dshgg-pane')).first()
    const normalPane = await styleOfLocator(pane, ['transition-duration', 'transition-property'])
    expect(normalPane['transition-duration']).toContain('0.2s')
    const chevron = page.locator(scopedClass('dshgg-chevron')).first()
    const normalChevron = await styleOfLocator(chevron, ['transition-duration'])
    expect(normalChevron['transition-duration']).toBe('0.15s')

    await setReducedMotion(page, true)
    await expect
      .poll(
        async () => (await styleOfLocator(pane, ['transition-duration']))['transition-duration'],
      )
      .toBe('0s')
    await expect
      .poll(
        async () => (await styleOfLocator(chevron, ['transition-duration']))['transition-duration'],
      )
      .toBe('0s')

    const discard = page.getByRole('button', { name: 'Discard unstaged changes' })
    await discard.click()
    const dialog = page.getByRole('alertdialog')
    await expect(dialog).toBeVisible()
    await expect
      .poll(async () => (await styleOfLocator(dialog, ['animation-name']))['animation-name'])
      .toBe('none')
    const layerStyle = await styleOfLocator(dialog, ['animation-duration'])
    expect(layerStyle['animation-duration']).toBe('0s')
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)

    // A real styling/interaction path still works with reduced motion on.
    const stage = page.getByRole('button', { name: 'Stage change' })
    await stage.click()
    await expect
      .poll(async () => (await rpcCalls(page)).filter((call) => call.op === 'stage').length)
      .toBe(1)
    expect(diagnostics.errors).toEqual([])
  } finally {
    diagnostics.dispose()
    releaseSession()
    await removeTempRoot(root)
  }
})

test('the AI commit settings page renders its responsive cards, segments and preview', async ({
  page,
}) => {
  const root = await createTempRoot()
  const repo = await initRepo(path.join(root, 'alpha'))
  const sessionId = `session-${randomUUID()}`
  const releaseSession = useSession(sessionId, repo)
  const diagnostics = trackPage(page)
  try {
    await openView(page, host.baseUrl, { session: sessionId, view: 'settings' })
    const settings = page.locator(scopedClass('dshgg-aiSettings'))
    await expect(settings).toBeVisible()
    const card = page.locator(scopedClass('dshgg-aiCard')).first()
    await expect(card).toBeVisible()

    const rootStyle = await styleOfLocator(settings, [
      'display',
      'flex-direction',
      'gap',
      'min-width',
      'color',
      'container-type',
    ])
    expect(rootStyle.display).toBe('flex')
    expect(rootStyle['flex-direction']).toBe('column')
    expect(rootStyle.gap).toBe('20px')
    expect(rootStyle['min-width']).toBe('0px')
    expect(rootStyle.color).toBe('rgb(31, 35, 40)')
    expect(rootStyle['container-type']).toBe('inline-size')
    const head = await styleOf(page, scopedClass('dshgg-aiHead'), [
      'display',
      'flex-direction',
      'gap',
    ])
    expect(head.display).toBe('flex')
    expect(head['flex-direction']).toBe('column')
    expect(head.gap).toBe('6px')
    const title = await styleOf(page, scopedClass('dshgg-aiTitle'), [
      'font-size',
      'line-height',
      'font-weight',
      'color',
    ])
    expect(title['font-size']).toBe('16px')
    expect(title['line-height']).toBe('24px')
    expect(title['font-weight']).toBe('500')
    expect(title.color).toBe('rgb(31, 35, 40)')
    const description = await styleOf(page, scopedClass('dshgg-aiDescription'), [
      'font-size',
      'line-height',
      'color',
    ])
    expect(description['font-size']).toBe('13px')
    expect(description['line-height']).toBe('20px')
    expect(description.color).toBe('rgb(87, 96, 106)')
    const body = await styleOf(page, scopedClass('dshgg-aiBody'), ['display', 'gap', 'min-width'])
    expect(body.display).toBe('grid')
    expect(body.gap).toBe('20px')
    expect(body['min-width']).toBe('0px')
    const cardStyle = await styleOfLocator(card, [
      'display',
      'flex-direction',
      'border-top-width',
      'border-top-color',
      'border-top-left-radius',
      'background-color',
    ])
    expect(cardStyle.display).toBe('flex')
    expect(cardStyle['flex-direction']).toBe('column')
    expect(cardStyle['border-top-width']).toBe('1px')
    expect(cardStyle['border-top-color']).toBe('rgb(208, 215, 222)')
    expect(cardStyle['border-top-left-radius']).toBe('12px')
    expect(cardStyle['background-color']).toBe('rgb(246, 248, 250)')
    const rows = page.locator(scopedClass('dshgg-aiRow'))
    await expect(rows.first()).toBeVisible()
    const firstRow = await styleOfLocator(rows.first(), ['padding', 'gap'])
    expect(firstRow.padding).toBe('14px 16px')
    expect(firstRow.gap).toBe('8px')
    const secondRow = await styleOfLocator(rows.nth(1), ['border-top-width'])
    expect(secondRow['border-top-width']).toBe('1px')
    const segments = await styleOf(page, scopedClass('dshgg-aiSegments'), [
      'display',
      'flex-wrap',
      'gap',
      'padding',
      'background-color',
      'border-top-left-radius',
    ])
    expect(segments.display).toBe('flex')
    expect(segments['flex-wrap']).toBe('wrap')
    expect(segments.gap).toBe('4px')
    expect(segments.padding).toBe('3px')
    expect(segments['background-color']).toBe('rgba(208, 215, 222, 0.32)')
    expect(segments['border-top-left-radius']).toBe('6px')
    const segmentText = await styleOf(page, scopedClass('dshgg-aiSegmentText'), [
      'display',
      'min-height',
      'font-size',
      'line-height',
      'border-top-left-radius',
    ])
    expect(segmentText.display).toBe('flex')
    expect(segmentText['min-height']).toBe('28px')
    expect(segmentText['font-size']).toBe('13px')
    expect(segmentText['line-height']).toBe('20px')
    expect(segmentText['border-top-left-radius']).toBe('4px')
    const segmentOn = await styleOf(page, scopedClass('dshgg-aiSegmentOn'), [
      'font-weight',
      'background-color',
      'box-shadow',
    ])
    expect(segmentOn['font-weight']).toBe('500')
    expect(segmentOn['background-color']).toBe('rgb(255, 255, 255)')
    expect(segmentOn['box-shadow']).not.toBe('none')
    const radio = page.locator(`${scopedClass('dshgg-aiSegmentInput')}`).first()
    const radioStyle = await styleOfLocator(radio, [
      'position',
      'width',
      'height',
      'opacity',
      'pointer-events',
    ])
    expect(radioStyle.position).toBe('absolute')
    expect(radioStyle.width).toBe('1px')
    expect(radioStyle.height).toBe('1px')
    expect(radioStyle.opacity).toBe('0')
    expect(radioStyle['pointer-events']).toBe('none')
    await page.keyboard.press('Tab')
    await radio.focus()
    const focusedText = page.locator(
      `${scopedClass('dshgg-aiSegmentInput')}:focus-visible + ${scopedClass('dshgg-aiSegmentText')}`,
    )
    if ((await focusedText.count()) > 0) {
      const outline = await styleOfLocator(focusedText, [
        'outline-style',
        'outline-width',
        'outline-offset',
      ])
      expect(outline['outline-style']).toBe('solid')
      expect(outline['outline-width']).toBe('2px')
      expect(outline['outline-offset']).toBe('-2px')
    }
    await page.getByText('A model I choose', { exact: true }).click()
    const textInput = page.locator(`input${scopedClass('dshgg-aiInput')}`).first()
    await expect(textInput).toBeVisible()
    const inputStyle = await styleOfLocator(textInput, [
      'height',
      'padding-left',
      'padding-right',
      'border-top-width',
      'border-top-left-radius',
      'background-color',
    ])
    expect(inputStyle.height).toBe('34px')
    expect(inputStyle['padding-left']).toBe('12px')
    expect(inputStyle['padding-right']).toBe('12px')
    expect(inputStyle['border-top-width']).toBe('1px')
    expect(inputStyle['border-top-left-radius']).toBe('6px')
    expect(inputStyle['background-color']).toBe('rgb(234, 238, 242)')
    const textarea = await styleOf(page, scopedClass('dshgg-aiTextarea'), [
      'min-height',
      'max-height',
      'padding-left',
      'resize',
    ])
    expect(textarea['min-height']).toBe('96px')
    expect(textarea['max-height']).toBe('320px')
    expect(textarea['padding-left']).toBe('12px')
    expect(textarea.resize).toBe('vertical')
    const previewLocator = page.locator(scopedClass('dshgg-aiPreviewText'))
    await expect(previewLocator).toBeVisible()
    const preview = await styleOf(page, scopedClass('dshgg-aiPreviewText'), [
      'min-height',
      'max-height',
      'font-size',
      'line-height',
      'background-color',
      'white-space',
      'resize',
    ])
    expect(preview['min-height']).toBe('120px')
    expect(preview['max-height']).toBe('360px')
    expect(preview['font-size']).toBe('12px')
    expect(preview['line-height']).toBe('18px')
    expect(preview['background-color']).toBe('rgb(246, 248, 250)')
    expect(preview['white-space']).toBe('pre-wrap')
    expect(preview.resize).toBe('none')
    const footer = await styleOf(page, scopedClass('dshgg-aiFooter'), [
      'position',
      'bottom',
      'z-index',
      'display',
      'gap',
      'padding',
      'background-color',
      'border-top-width',
    ])
    expect(footer.position).toBe('sticky')
    expect(footer.bottom).toBe('0px')
    expect(footer['z-index']).toBe('1')
    expect(footer.display).toBe('flex')
    expect(footer.gap).toBe('8px 16px')
    expect(footer.padding).toBe('12px 0px')
    expect(footer['background-color']).toBe('rgb(255, 255, 255)')
    expect(footer['border-top-width']).toBe('1px')
    const actionsStyle = await styleOf(page, scopedClass('dshgg-aiActions'), [
      'display',
      'margin-left',
      'gap',
    ])
    expect(actionsStyle.display).toBe('flex')
    expect(actionsStyle.gap).toBe('8px')
    const primary = page.getByRole('button', { name: 'Save' })
    const primaryStyle = await styleOfLocator(primary, [
      'height',
      'padding-left',
      'padding-right',
      'background-color',
      'color',
      'border-top-left-radius',
    ])
    expect(primaryStyle.height).toBe('32px')
    expect(primaryStyle['padding-left']).toBe('14px')
    expect(primaryStyle['padding-right']).toBe('14px')
    expect(primaryStyle['background-color']).toBe('rgb(9, 105, 218)')
    expect(primaryStyle.color).toBe('rgb(255, 255, 255)')
    expect(primaryStyle['border-top-left-radius']).toBe('6px')

    // The form is one column at the panel's narrow width and moves the preview
    // aside once the container is wide enough.
    const main = page.locator(scopedClass('dshgg-aiMain'))
    const aside = page.locator(scopedClass('dshgg-aiAside'))
    const before = await Promise.all([main.boundingBox(), aside.boundingBox()])
    expect(before[0]?.y ?? 0).toBeLessThan(before[1]?.y ?? 0)
    await page.evaluate(() => {
      const element = document.getElementById('root')
      if (element !== null) element.style.width = '1100px'
    })
    await expect
      .poll(
        async () =>
          (await styleOf(page, scopedClass('dshgg-aiBody'), ['grid-template-columns']))[
            'grid-template-columns'
          ],
      )
      .toContain(' ')
    const after = await Promise.all([main.boundingBox(), aside.boundingBox()])
    expect(before[0]?.width ?? 0).toBeGreaterThan(0)
    expect(after[0]?.x ?? 0).toBeLessThan(after[1]?.x ?? 0)
    const asideStyle = await styleOfLocator(aside, ['position', 'top'])
    expect(asideStyle.position).toBe('sticky')
    expect(asideStyle.top).toBe('16px')

    // Typing marks the field edited and enables the footer action, and reduced
    // motion removes the segment transition.
    await page.locator(scopedClass('dshgg-aiTextarea')).fill('Keep commits terse.')
    await expect(page.getByText('Edited').first()).toBeVisible()
    const changedBadge = await styleOf(page, scopedClass('dshgg-aiChanged'), [
      'font-size',
      'line-height',
      'background-color',
      'border-top-left-radius',
    ])
    expect(changedBadge['font-size']).toBe('11px')
    expect(changedBadge['line-height']).toBe('16px')
    expect(changedBadge['background-color']).toBe('rgba(208, 215, 222, 0.32)')
    expect(changedBadge['border-top-left-radius']).toBe('4px')
    await setReducedMotion(page, false)
    const normalTransition = await styleOf(page, scopedClass('dshgg-aiSegmentText'), [
      'transition-duration',
    ])
    expect(normalTransition['transition-duration']).toContain('0.12s')
    await setReducedMotion(page, true)
    await expect
      .poll(
        async () =>
          (await styleOf(page, scopedClass('dshgg-aiSegmentText'), ['transition-duration']))[
            'transition-duration'
          ],
      )
      .toBe('0s')
    expect(diagnostics.errors).toEqual([])
  } finally {
    diagnostics.dispose()
    releaseSession()
    await removeTempRoot(root)
  }
})
