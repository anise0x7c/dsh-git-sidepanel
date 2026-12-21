/**
 * Real-browser E2E smoke for the shipped browser bundle and Host routes.
 *
 * Each test renders the built `client.js` through the real module-loader factory
 * with real React and ReactDOM inside Chromium, talks to the built Host entry
 * over its guarded loopback RPC route, and mutates a temporary Git repository.
 * The assertions cover real DOM, focus, keyboard menus, real Git state, live
 * updates across two pages and computed light/dark host theme values.
 */

import { randomUUID } from 'node:crypto'
import { lstat } from 'node:fs/promises'
import path from 'node:path'
import { expect, test } from '@playwright/test'
import {
  contrastRatio,
  expectNoClientErrors,
  openedTabs,
  openPanel,
  readComputedSnapshot,
  readE2eState,
  rpcCalls,
  scopedClass,
  trackPage,
  watchCalls,
} from './support/page.ts'
import {
  commitAll,
  createTempRoot,
  currentBranch,
  git,
  indexContent,
  initRepo,
  porcelainStatus,
  readRepoFile,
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

/** Register one session for a test and return its cleanup. */
function useSession(sessionId: string, directory: string): () => void {
  host.addSession(sessionId, directory)
  return () => host.removeSession(sessionId)
}

test('renders the built bundle with real React and follows light and dark host tokens', async ({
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

    const chip = page.locator(scopedClass('dshgg-pickerChip'))
    await expect(chip).toContainText('alpha')
    await expect(chip).toContainText('main')
    await expect(page.locator(scopedClass('dshgg-graphRow'))).toHaveCount(2)
    await expect(
      page.locator(scopedClass('dshgg-graphRow')).filter({ hasText: 'Add guide' }),
    ).toBeVisible()
    await expect(page.getByRole('button', { name: 'Modified src/app.js' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Untracked notes.txt' })).toBeVisible()

    const box = await page.locator('.dshgg-root').boundingBox()
    expect(box?.width).toBeGreaterThan(300)
    expect(box?.height).toBeGreaterThan(400)

    const headRow = page.locator(scopedClass('dshgg-graphRow')).first()
    await headRow.focus()
    await expect(headRow).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(headRow).toHaveAttribute('aria-expanded', 'true')
    await expect(page.getByRole('button', { name: 'Added docs/guide.md' })).toBeVisible()

    const light = await readComputedSnapshot(page)
    expect(light.rootColor).toBe('rgb(31, 35, 40)')
    expect(light.bodyBackground).toBe('rgb(255, 255, 255)')
    expect(light.refVariable.toLowerCase()).toBe('#0088cd')
    expect(light.badgeBackground).toBe('rgb(0, 136, 205)')
    expect(light.rowHeight).toBe('22px')
    expect(light.toolbarHeight).toBe('38px')
    expect(light.chipColor).toBe('rgb(31, 35, 40)')
    expect(contrastRatio(light.rootColor, light.bodyBackground)).toBeGreaterThan(7)

    await page.evaluate(() => document.body.setAttribute('data-ds-dark-theme', ''))
    await expect
      .poll(async () => (await readComputedSnapshot(page)).rootColor)
      .toBe('rgb(230, 237, 243)')
    const dark = await readComputedSnapshot(page)
    expect(dark.bodyBackground).toBe('rgb(13, 17, 23)')
    expect(dark.refVariable.toLowerCase()).toBe('#00a8fb')
    expect(dark.badgeBackground).toBe('rgb(0, 168, 251)')
    expect(dark.rowHeight).toBe('22px')
    expect(dark.chipColor).toBe('rgb(230, 237, 243)')
    expect(dark.rootColor).not.toBe(light.rootColor)
    expect(contrastRatio(dark.rootColor, dark.bodyBackground)).toBeGreaterThan(7)

    const state = await readE2eState(page)
    expect(state.moduleId).toBe('dsh-git-sidepanel')
    expect(state.mounted).toBe(true)
    expectNoClientErrors(diagnostics)
  } finally {
    diagnostics.dispose()
    releaseSession()
    await removeTempRoot(root)
  }
})

test('file row selection and inline actions keep separate keyboard activation', async ({
  page,
}) => {
  const root = await createTempRoot()
  const repo = await initRepo(path.join(root, 'alpha'))
  const sessionId = `session-${randomUUID()}`
  const releaseSession = useSession(sessionId, repo)
  const diagnostics = trackPage(page)
  try {
    await writeRepoFile(repo, 'one.txt', 'one\n')
    await writeRepoFile(repo, 'two.txt', 'two\n')
    await commitAll(repo, 'base')
    await writeRepoFile(repo, 'one.txt', 'one changed\n')
    await writeRepoFile(repo, 'two.txt', 'two changed\n')

    await openPanel(page, host.baseUrl, sessionId)
    const changes = page.locator('section[data-section="changes"]')
    const staged = page.locator('section[data-section="staged"]')
    const oneRow = changes.locator(`${scopedClass('dshgg-fileRow')}[title="one.txt"]`)
    await expect(oneRow).toBeVisible()
    expect(await oneRow.evaluate((element) => element.getAttribute('role'))).toBeNull()
    expect(await oneRow.evaluate((element) => element.getAttribute('tabindex'))).toBeNull()
    expect(await oneRow.evaluate((element) => element.getAttribute('aria-label'))).toBeNull()
    expect(await oneRow.locator('button button').count()).toBe(0)

    const oneOpen = oneRow.getByRole('button', { name: 'Modified one.txt' })
    const oneStage = oneRow.getByRole('button', { name: 'Stage change' })
    await expect(oneOpen).toBeVisible()
    await expect(oneStage).toBeVisible()
    await expect(oneOpen.locator('button')).toHaveCount(0)
    expect(await openedTabs(page)).toEqual([])

    await oneOpen.focus()
    await expect(oneOpen).toBeFocused()
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await openedTabs(page)).length).toBe(1)
    const openedByEnter = (await openedTabs(page)).at(-1)
    expect(openedByEnter?.kind).toBe('dsh-git-sidepanel-diff')
    expect(openedByEnter?.options?.params).toMatchObject({ path: 'one.txt', staged: false })
    await page.keyboard.press('Space')
    await expect.poll(async () => (await openedTabs(page)).length).toBe(2)
    expect((await openedTabs(page)).at(-1)?.options?.params).toMatchObject({
      path: 'one.txt',
      staged: false,
    })

    await oneStage.focus()
    await expect(oneStage).toBeFocused()
    await page.keyboard.press('Enter')
    await expect
      .poll(async () => (await git(repo, 'diff', '--cached', '--name-only')).trim())
      .toBe('one.txt')
    await expect.poll(async () => (await openedTabs(page)).length).toBe(2)
    await expect(oneRow).toHaveCount(0)
    const stagedOne = staged.locator(`${scopedClass('dshgg-fileRow')}[title="one.txt"]`)
    await expect(stagedOne).toBeVisible()

    const twoRow = changes.locator(`${scopedClass('dshgg-fileRow')}[title="two.txt"]`)
    const twoStage = twoRow.getByRole('button', { name: 'Stage change' })
    await twoStage.focus()
    await page.keyboard.press('Space')
    await expect
      .poll(async () =>
        (await git(repo, 'diff', '--cached', '--name-only')).trim().split('\n').sort(),
      )
      .toEqual(['one.txt', 'two.txt'])
    await expect.poll(async () => (await openedTabs(page)).length).toBe(2)
    await expect(twoRow).toHaveCount(0)

    const unstageOne = stagedOne.getByRole('button', { name: 'Unstage change' })
    await unstageOne.focus()
    await page.keyboard.press('Enter')
    await expect
      .poll(async () => (await git(repo, 'diff', '--cached', '--name-only')).trim())
      .toBe('two.txt')
    await expect.poll(async () => (await openedTabs(page)).length).toBe(2)
    const restoredOne = changes.locator(`${scopedClass('dshgg-fileRow')}[title="one.txt"]`)
    await expect(restoredOne).toBeVisible()

    await restoredOne.getByRole('button', { name: 'Stage change' }).click()
    await expect
      .poll(async () =>
        (await git(repo, 'diff', '--cached', '--name-only')).trim().split('\n').sort(),
      )
      .toEqual(['one.txt', 'two.txt'])
    await expect.poll(async () => (await openedTabs(page)).length).toBe(2)
    expectNoClientErrors(diagnostics)
  } finally {
    diagnostics.dispose()
    releaseSession()
    await removeTempRoot(root)
  }
})

test('discarding partially staged and renamed files through the UI keeps real Git state honest', async ({
  page,
}) => {
  const root = await createTempRoot()
  const repo = await initRepo(path.join(root, 'alpha'))
  const sessionId = `session-${randomUUID()}`
  const releaseSession = useSession(sessionId, repo)
  const diagnostics = trackPage(page)
  try {
    await writeRepoFile(repo, 'note.txt', 'base\n')
    await writeRepoFile(repo, 'old.txt', 'old\n')
    await commitAll(repo, 'base')
    await writeRepoFile(repo, 'note.txt', 'base\nstaged\n')
    await git(repo, 'add', 'note.txt')
    await writeRepoFile(repo, 'note.txt', 'base\nstaged\nworktree\n')
    await git(repo, 'mv', 'old.txt', 'new.txt')
    await writeRepoFile(repo, 'new.txt', 'old\nmodified\n')

    await openPanel(page, host.baseUrl, sessionId)
    const changes = page.locator('section[data-section="changes"]')
    const staged = page.locator('section[data-section="staged"]')
    const noteChanges = changes.locator(`${scopedClass('dshgg-fileRow')}[title="note.txt"]`)
    await expect(noteChanges).toBeVisible()
    await expect(staged.locator(`${scopedClass('dshgg-fileRow')}[title="note.txt"]`)).toBeVisible()
    const renameTitle = 'old.txt → new.txt'
    const renameChanges = changes.locator(`${scopedClass('dshgg-fileRow')}[title="${renameTitle}"]`)
    await expect(renameChanges).toBeVisible()
    await expect(renameChanges.getByRole('button', { name: 'Modified new.txt' })).toBeVisible()
    const stagedRename = staged.locator(`${scopedClass('dshgg-fileRow')}[title="${renameTitle}"]`)
    await expect(stagedRename).toBeVisible()
    await expect(stagedRename.getByRole('button', { name: 'Renamed new.txt' })).toBeVisible()

    const discardNote = noteChanges.getByRole('button', { name: 'Discard unstaged changes' })
    await discardNote.focus()
    await discardNote.click()
    const dialog = page.getByRole('alertdialog')
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText('Discard unstaged changes to note.txt?')
    await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    expect(await readRepoFile(repo, 'note.txt')).toBe('base\nstaged\nworktree\n')
    await expect
      .poll(async () => (await rpcCalls(page)).filter((call) => call.op === 'discard').length)
      .toBe(0)
    await expect(discardNote).toBeFocused()

    await discardNote.click()
    await expect(dialog).toBeVisible()
    await page.getByRole('button', { name: 'Discard', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(noteChanges).toHaveCount(0)
    await expect(staged.locator(`${scopedClass('dshgg-fileRow')}[title="note.txt"]`)).toBeVisible()
    await expect.poll(() => readRepoFile(repo, 'note.txt')).toBe('base\nstaged\n')
    expect(await indexContent(repo, 'note.txt')).toBe('base\nstaged\n')
    expect((await git(repo, 'diff', '--name-only', '--', 'note.txt')).trim()).toBe('')

    const discardRename = renameChanges.getByRole('button', {
      name: 'Discard unstaged changes',
    })
    await discardRename.click()
    await expect(dialog).toBeVisible()
    await page.getByRole('button', { name: 'Discard', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(renameChanges).toHaveCount(0)
    await expect(changes).toHaveCount(0)
    await expect(stagedRename).toBeVisible()
    await expect(stagedRename.getByRole('button', { name: 'Renamed new.txt' })).toBeVisible()
    await expect.poll(() => readRepoFile(repo, 'new.txt')).toBe('old\n')
    expect(await indexContent(repo, 'new.txt')).toBe('old\n')
    await expect(lstat(path.join(repo, 'old.txt'))).rejects.toThrow()
    expect((await porcelainStatus(repo)).trim().split('\n').sort()).toEqual([
      'M  note.txt',
      'R  old.txt -> new.txt',
    ])
    expectNoClientErrors(diagnostics)
  } finally {
    diagnostics.dispose()
    releaseSession()
    await removeTempRoot(root)
  }
})

test('the modal prompt traps focus, makes the panel background inert and restores its opener on Escape', async ({
  page,
}) => {
  const root = await createTempRoot()
  const repo = await initRepo(path.join(root, 'alpha'))
  const sessionId = `session-${randomUUID()}`
  const releaseSession = useSession(sessionId, repo)
  const diagnostics = trackPage(page)
  try {
    await writeRepoFile(repo, 'src/app.js', 'const value = 1\n')
    await commitAll(repo, 'Base commit')
    await writeRepoFile(repo, 'src/app.js', 'const value = 2\n')

    await openPanel(page, host.baseUrl, sessionId)
    const changes = page.locator('section[data-section="changes"]')
    const row = changes.locator(`${scopedClass('dshgg-fileRow')}[title="src/app.js"]`)
    const discard = row.getByRole('button', { name: 'Discard unstaged changes' })
    await expect(discard).toBeVisible()
    await discard.focus()
    await discard.click()

    const dialog = page.getByRole('alertdialog')
    await expect(dialog).toBeVisible()
    await expect(dialog).toHaveAttribute('aria-modal', 'true')
    const toolbar = page.locator(scopedClass('dshgg-toolbar'))
    const stage = page.locator(scopedClass('dshgg-stage'))
    await expect(toolbar).toHaveAttribute('inert', '')
    await expect(toolbar).toHaveAttribute('aria-hidden', 'true')
    await expect(stage).toHaveAttribute('inert', '')
    await expect(stage).toHaveAttribute('aria-hidden', 'true')

    const cancel = dialog.getByRole('button', { name: 'Cancel', exact: true })
    const confirm = dialog.getByRole('button', { name: 'Discard', exact: true })
    await expect(cancel).toBeFocused()
    expect(
      await page.evaluate(() => {
        const root = document.querySelector('.dshgg-root')
        const button = root?.querySelector<HTMLButtonElement>('[class*="dshgg-pickerChip_"]')
        if (button === null || button === undefined) return null
        button.focus()
        return document.activeElement === button
      }),
    ).toBe(false)
    const chipBox = await page.locator(scopedClass('dshgg-pickerChip')).boundingBox()
    expect(chipBox).not.toBeNull()
    if (chipBox !== null) {
      await page.mouse.click(chipBox.x + chipBox.width / 2, chipBox.y + chipBox.height / 2)
    }
    await expect(dialog).toBeVisible()
    await expect(page.locator(scopedClass('dshgg-pickerChip'))).toHaveAttribute(
      'aria-expanded',
      'false',
    )

    await cancel.focus()
    await page.keyboard.press('Tab')
    await expect(confirm).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(cancel).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(confirm).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(cancel).toBeFocused()

    await page.evaluate(() => {
      const active = document.activeElement
      if (active instanceof HTMLElement) active.blur()
    })
    await expect
      .poll(() => page.evaluate(() => document.activeElement === document.body))
      .toBe(true)
    await page.keyboard.press('Tab')
    await expect(cancel).toBeFocused()
    await page.evaluate(() => {
      const active = document.activeElement
      if (active instanceof HTMLElement) active.blur()
    })
    await expect
      .poll(() => page.evaluate(() => document.activeElement === document.body))
      .toBe(true)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(discard).toBeFocused()
    await expect(toolbar).not.toHaveAttribute('inert', '')
    await expect(toolbar).not.toHaveAttribute('aria-hidden', 'true')
    await expect(stage).not.toHaveAttribute('inert', '')
    await expect(stage).not.toHaveAttribute('aria-hidden', 'true')
    expect(await readRepoFile(repo, 'src/app.js')).toBe('const value = 2\n')
    await expect
      .poll(async () => (await rpcCalls(page)).filter((call) => call.op === 'discard').length)
      .toBe(0)
    expectNoClientErrors(diagnostics)
  } finally {
    diagnostics.dispose()
    releaseSession()
    await removeTempRoot(root)
  }
})

test('right-click and keyboard context menus stage the selected row and restore focus on Escape', async ({
  page,
}) => {
  const root = await createTempRoot()
  const repo = await initRepo(path.join(root, 'alpha'))
  const sessionId = `session-${randomUUID()}`
  const releaseSession = useSession(sessionId, repo)
  const diagnostics = trackPage(page)
  try {
    await writeRepoFile(repo, 'one.txt', 'one\n')
    await writeRepoFile(repo, 'two.txt', 'two\n')
    await commitAll(repo, 'base')
    await writeRepoFile(repo, 'one.txt', 'one changed\n')
    await writeRepoFile(repo, 'two.txt', 'two changed\n')

    await openPanel(page, host.baseUrl, sessionId)
    const changes = page.locator('section[data-section="changes"]')
    const rowOne = changes.locator(`${scopedClass('dshgg-fileRow')}[title="one.txt"]`)
    await expect(rowOne).toBeVisible()

    await rowOne.click({ button: 'right' })
    const menu = page.getByRole('menu', { name: 'Context menu' })
    await expect(menu).toBeVisible()
    for (const label of [
      'Open changes',
      'Stage change',
      'Discard unstaged changes',
      'Add to .gitignore',
      'Copy relative path',
      'Copy path',
    ]) {
      await expect(menu.getByRole('menuitem', { name: label, exact: true })).toBeVisible()
    }
    await expect(menu.getByRole('menuitem', { name: 'Unstage change', exact: true })).toHaveCount(0)
    expect((await git(repo, 'diff', '--cached', '--name-only')).trim()).toBe('')
    await menu.getByRole('menuitem', { name: 'Stage change', exact: true }).click()
    await expect(menu).toHaveCount(0)
    await expect
      .poll(async () => (await git(repo, 'diff', '--cached', '--name-only')).trim())
      .toBe('one.txt')
    await expect(rowOne).toHaveCount(0)
    await expect(
      page.locator(
        `section[data-section="staged"] ${scopedClass('dshgg-fileRow')}[title="one.txt"]`,
      ),
    ).toBeVisible()

    const rowTwo = changes.locator(`${scopedClass('dshgg-fileRow')}[title="two.txt"]`)
    const rowTwoOpen = rowTwo.getByRole('button', { name: 'Modified two.txt' })
    await rowTwoOpen.focus()
    await page.keyboard.press('Shift+F10')
    await expect(menu).toBeVisible()
    await expect(menu.getByRole('menuitem', { name: 'Open changes', exact: true })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await expect(rowTwoOpen).toBeFocused()

    await page.keyboard.press('Shift+F10')
    await expect(menu).toBeVisible()
    await page.keyboard.press('ArrowDown')
    await expect(menu.getByRole('menuitem', { name: 'Stage change', exact: true })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(menu).toHaveCount(0)
    await expect
      .poll(async () =>
        (await git(repo, 'diff', '--cached', '--name-only')).trim().split('\n').sort(),
      )
      .toEqual(['one.txt', 'two.txt'])
    await expect(rowTwo).toHaveCount(0)
    await expect(
      page.locator(
        `section[data-section="staged"] ${scopedClass('dshgg-fileRow')}[title="two.txt"]`,
      ),
    ).toBeVisible()
    expectNoClientErrors(diagnostics)
  } finally {
    diagnostics.dispose()
    releaseSession()
    await removeTempRoot(root)
  }
})

test('the Source Control dropdown follows the menu keyboard model and restores its trigger on Escape', async ({
  page,
}) => {
  const root = await createTempRoot()
  const repo = await initRepo(path.join(root, 'alpha'))
  const sessionId = `session-${randomUUID()}`
  const releaseSession = useSession(sessionId, repo)
  const diagnostics = trackPage(page)
  try {
    await writeRepoFile(repo, 'src/app.js', 'const value = 1\n')
    await commitAll(repo, 'Base commit')
    await git(repo, 'branch', 'feature/e2e')
    await git(repo, 'tag', 'v1.0')

    await openPanel(page, host.baseUrl, sessionId)
    await expect(page.locator(scopedClass('dshgg-graphRow')).first()).toBeVisible()
    const trigger = page
      .locator('section[data-section="workspace"]')
      .getByRole('button', { name: 'More actions...' })
    await expect(trigger).toBeVisible()
    await trigger.focus()
    await page.keyboard.press('Enter')

    const menu = page.getByRole('menu', { name: 'More actions...' })
    await expect(menu).toBeVisible()
    const viewSort = menu.getByRole('menuitem', { name: 'View & Sort', exact: true })
    await expect(viewSort).toBeFocused()

    // Pull and Push are disabled without an upstream, so the first move lands on Clone.
    await page.keyboard.press('ArrowDown')
    await expect(menu.getByRole('menuitem', { name: 'Clone...', exact: true })).toBeFocused()
    await page.keyboard.press('ArrowDown')
    const checkoutTo = menu.getByRole('menuitem', { name: 'Checkout to...', exact: true })
    await expect(checkoutTo).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect(checkoutTo).toHaveAttribute('aria-expanded', 'true')

    const feature = menu.getByRole('menuitemradio', { name: 'feature/e2e', exact: true })
    const tag = menu.getByRole('menuitem', { name: 'v1.0', exact: true })
    await expect(feature).toBeVisible()
    await expect(tag).toBeVisible()
    await expect(menu.getByRole('menuitemradio', { name: 'main', exact: true })).toBeDisabled()

    // Entering the group skips the checked-out branch; type-ahead reaches the tag.
    await page.keyboard.press('ArrowDown')
    await expect(feature).toBeFocused()
    await page.keyboard.type('V')
    await expect(tag).toBeFocused()

    await page.keyboard.press('ArrowLeft')
    await expect(checkoutTo).toBeFocused()
    await expect(checkoutTo).toHaveAttribute('aria-expanded', 'false')
    await page.keyboard.press('Enter')
    await expect(checkoutTo).toHaveAttribute('aria-expanded', 'true')
    await expect(checkoutTo).toBeFocused()
    await page.keyboard.press('Space')
    await expect(checkoutTo).toHaveAttribute('aria-expanded', 'false')
    await expect(checkoutTo).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await expect(trigger).toBeFocused()
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expectNoClientErrors(diagnostics)
  } finally {
    diagnostics.dispose()
    releaseSession()
    await removeTempRoot(root)
  }
})

test('the toolbar picker navigates repositories and branches by keyboard and returns focus on Escape', async ({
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
  await git(beta, 'branch', 'release/beta')
  const sessionId = `session-${randomUUID()}`
  const releaseSession = useSession(sessionId, workspace)
  const diagnostics = trackPage(page)
  try {
    await openPanel(page, host.baseUrl, sessionId)
    const chip = page.locator(scopedClass('dshgg-pickerChip'))
    await expect(chip).toContainText('alpha')
    await expect(chip).toContainText('main')
    await expect(
      page.locator(scopedClass('dshgg-graphRow')).filter({ hasText: 'Alpha initial' }),
    ).toBeVisible()

    await chip.click()
    const dialog = page.getByRole('alertdialog', { name: 'Switch repository and branch' })
    await expect(dialog).toBeVisible()
    await expect(dialog).toHaveAttribute('aria-modal', 'true')
    const filter = page.getByRole('textbox', { name: 'Filter repositories and branches' })
    await expect(filter).toBeFocused()
    const repositories = page.locator('fieldset[aria-label="Repositories"]')
    const branches = page.locator('fieldset[aria-label="Branches"]')
    await expect(repositories.getByRole('button', { name: 'alpha' })).toBeVisible()
    await expect(repositories.getByRole('button', { name: 'beta' })).toBeVisible()

    const boxes = await Promise.all([repositories.boundingBox(), branches.boundingBox()])
    expect(boxes[0]?.width ?? 0).toBeGreaterThan(100)
    expect(boxes[1]?.width ?? 0).toBeGreaterThan(100)
    expect(boxes[0]?.x ?? 0).toBeLessThan(boxes[1]?.x ?? 0)

    await page.keyboard.press('ArrowDown')
    await expect(repositories.getByRole('button', { name: 'alpha' })).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(repositories.getByRole('button', { name: 'beta' })).toBeFocused()
    await page.keyboard.press('Home')
    await expect(repositories.getByRole('button', { name: 'alpha' })).toBeFocused()
    await page.keyboard.press('End')
    await expect(repositories.getByRole('button', { name: 'beta' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(chip).toContainText('beta')
    await expect(dialog).toBeVisible()
    await expect(repositories.getByRole('button', { name: 'beta' })).toHaveAttribute(
      'aria-current',
      'true',
    )
    await expect(branches.getByRole('button', { name: 'feature/beta' })).toBeVisible()
    await expect(branches.getByRole('button', { name: 'main' })).toBeDisabled()
    await expect(branches.getByRole('button', { name: 'main' })).toHaveAttribute(
      'aria-current',
      'true',
    )

    await page.keyboard.press('Tab')
    await expect(branches.getByRole('button', { name: 'feature/beta' })).toBeFocused()
    await page.keyboard.press('End')
    await expect(branches.getByRole('button', { name: 'release/beta' })).toBeFocused()
    await page.keyboard.press('Home')
    await expect(branches.getByRole('button', { name: 'feature/beta' })).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(branches.getByRole('button', { name: 'release/beta' })).toBeFocused()
    await page.keyboard.press('ArrowUp')
    await expect(branches.getByRole('button', { name: 'feature/beta' })).toBeFocused()
    await page.keyboard.press('ArrowUp')
    await expect(filter).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(repositories.getByRole('button', { name: 'alpha' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(branches.getByRole('button', { name: 'feature/beta' })).toBeFocused()
    await page.keyboard.press('Space')
    await expect.poll(() => currentBranch(beta)).toBe('feature/beta')
    await expect.poll(() => chip.textContent()).toContain('feature/beta')
    await expect(dialog).toBeVisible()

    await filter.fill('feature/beta')
    await expect(branches.getByRole('button', { name: 'feature/beta' })).toBeDisabled()
    await expect(branches.getByRole('button', { name: 'feature/beta' })).toHaveAttribute(
      'aria-current',
      'true',
    )
    await expect(repositories.getByRole('button', { name: 'alpha' })).toHaveCount(0)
    await filter.focus()
    await page.keyboard.press('ArrowDown')
    await expect(filter).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(chip).toBeFocused()
    await expect(chip).toHaveAttribute('aria-expanded', 'false')
    expectNoClientErrors(diagnostics)
  } finally {
    diagnostics.dispose()
    releaseSession()
    await removeTempRoot(root)
  }
})

test('two browser pages keep independent panel subscriptions and survive live updates after one unmounts', async ({
  page,
  context,
}) => {
  test.setTimeout(45_000)
  const root = await createTempRoot()
  const repo = await initRepo(path.join(root, 'alpha'))
  const sessionId = `session-${randomUUID()}`
  const releaseSession = useSession(sessionId, repo)
  const diagnosticsOne = trackPage(page)
  const second = await context.newPage()
  const diagnosticsTwo = trackPage(second)
  try {
    await writeRepoFile(repo, 'base.txt', 'base\n')
    await commitAll(repo, 'Base commit')
    await openPanel(page, host.baseUrl, sessionId)
    await openPanel(second, host.baseUrl, sessionId)
    await expect(page.locator(scopedClass('dshgg-graphRow'))).toHaveCount(1)
    await expect(second.locator(scopedClass('dshgg-graphRow'))).toHaveCount(1)

    await expect
      .poll(async () => (await watchCalls(page)).some((call) => call.watch?.watching === true))
      .toBe(true)
    await expect
      .poll(async () => (await watchCalls(second)).some((call) => call.watch?.watching === true))
      .toBe(true)
    const panelIds = async (target: typeof page): Promise<string[]> =>
      (await watchCalls(target))
        .map((call) => call.body.panel)
        .filter((panel): panel is string => typeof panel === 'string')
    const firstPanels = await panelIds(page)
    const secondPanels = await panelIds(second)
    expect(firstPanels.length).toBeGreaterThan(0)
    expect(secondPanels.length).toBeGreaterThan(0)
    expect(firstPanels[0]).not.toBe(secondPanels[0])
    expect(firstPanels[0]).toMatch(/^git-panel-/)

    await page.evaluate(() => window.__E2E__.unmount())
    await expect(page.locator('.dshgg-root')).toHaveCount(0)
    await expect
      .poll(async () =>
        (await rpcCalls(page)).some(
          (call) => call.op === 'unwatch' && call.body.panel === firstPanels[0],
        ),
      )
      .toBe(true)
    await expect(second.locator('.dshgg-root')).toBeVisible()

    await writeRepoFile(repo, 'outside-live.txt', 'from outside\n')
    await expect(second.getByRole('button', { name: 'Untracked outside-live.txt' })).toBeVisible({
      timeout: 15_000,
    })
    const state = await readE2eState(second)
    expect(state.mounted).toBe(true)
    expectNoClientErrors(diagnosticsOne)
    expectNoClientErrors(diagnosticsTwo)
  } finally {
    diagnosticsOne.dispose()
    diagnosticsTwo.dispose()
    if (!second.isClosed()) await second.close()
    releaseSession()
    await removeTempRoot(root)
  }
})

test('repository tree disclosures stay enabled and keyboard-reachable while a write is pending', async ({
  page,
}) => {
  const root = await createTempRoot()
  const alpha = await initRepo(path.join(root, 'alpha'))
  const sub = await initRepo(path.join(alpha, 'sub'))
  const sessionId = `session-${randomUUID()}`
  const releaseSession = useSession(sessionId, alpha)
  const diagnostics = trackPage(page)
  const rpcPattern = '**/api/dsh-git-sidepanel/rpc'
  let releaseStage: (() => void) | undefined
  const stageGate = new Promise<void>((resolve) => {
    releaseStage = resolve
  })
  let markStageSeen: (() => void) | undefined
  const stageSeen = new Promise<void>((resolve) => {
    markStageSeen = resolve
  })
  let markStageDone: (() => void) | undefined
  const stageDone = new Promise<void>((resolve) => {
    markStageDone = resolve
  })
  try {
    await writeRepoFile(alpha, '.gitignore', 'sub/\n')
    await writeRepoFile(alpha, 'src/app.js', 'const value = 1\n')
    await commitAll(alpha, 'Base commit')
    await writeRepoFile(sub, 'sub.txt', 'sub\n')
    await commitAll(sub, 'Sub commit')
    await writeRepoFile(alpha, 'src/app.js', 'const value = 2\n')
    const parentHead = (await git(alpha, 'rev-parse', 'HEAD')).trim()
    const subHead = (await git(sub, 'rev-parse', 'HEAD')).trim()
    const statusBefore = await porcelainStatus(alpha)

    await page.route(rpcPattern, async (route) => {
      let body: { readonly op?: string } | null = null
      try {
        body = route.request().postDataJSON() as { readonly op?: string } | null
      } catch {
        body = null
      }
      if (body?.op !== 'stage') {
        await route.continue()
        return
      }
      markStageSeen?.()
      try {
        await stageGate
        const response = await route.fetch()
        await route.fulfill({ response })
      } finally {
        markStageDone?.()
      }
    })

    await openPanel(page, host.baseUrl, sessionId)
    const toolbar = page.locator(scopedClass('dshgg-toolbar'))
    await toolbar.getByRole('button', { name: 'More actions...' }).click()
    await page.getByRole('menuitemradio', { name: 'Repositories' }).click()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu', { name: 'More actions...' })).toHaveCount(0)

    const rows = page.locator(scopedClass('dshgg-repoRow'))
    await expect(rows).toHaveCount(2)
    const alphaRow = rows.filter({ hasText: 'alpha' })
    const subRow = rows.filter({ hasText: 'sub' })
    await expect(alphaRow).toBeVisible()
    await expect(subRow).toBeVisible()
    const alphaSelect = alphaRow.locator(scopedClass('dshgg-repoSelect'))
    const disclosure = alphaRow.locator(scopedClass('dshgg-disclosure'))
    await expect(alphaSelect).toHaveAttribute('aria-current', 'true')
    await expect(disclosure).toHaveAttribute('aria-label', 'Collapse alpha')
    await expect(disclosure).toHaveAttribute('aria-expanded', 'true')

    const changeOpen = page.getByRole('button', { name: 'Modified src/app.js' })
    await expect(changeOpen).toBeVisible()
    const changeRow = page.locator(`${scopedClass('dshgg-fileRow')}[title="src/app.js"]`)
    await changeRow.getByRole('button', { name: 'Stage change' }).click()
    await stageSeen
    await expect(alphaRow).toHaveAttribute('data-busy', 'true')
    await expect(alphaSelect).toBeDisabled()
    await expect(alphaRow.getByRole('button', { name: 'More actions for alpha' })).toBeDisabled()
    await expect(disclosure).toBeEnabled()
    await expect(disclosure).toHaveAttribute('tabindex', '0')
    await expect
      .poll(async () => alphaRow.evaluate((element) => getComputedStyle(element).opacity))
      .toBe('1')
    await expect
      .poll(async () => disclosure.evaluate((element) => getComputedStyle(element).opacity))
      .toBe('1')
    await expect
      .poll(async () => disclosure.evaluate((element) => getComputedStyle(element).cursor))
      .toBe('pointer')
    await expect
      .poll(async () => alphaSelect.evaluate((element) => getComputedStyle(element).opacity))
      .toBe('0.4')
    await expect
      .poll(async () =>
        alphaRow
          .locator(scopedClass('dshgg-repoActions'))
          .evaluate((element) => getComputedStyle(element).opacity),
      )
      .toBe('0.4')

    const nonWatchOps = async (): Promise<string[]> =>
      (await rpcCalls(page)).map((call) => call.op).filter((op) => op !== 'watch')
    const opsBefore = await nonWatchOps()

    await disclosure.click()
    await expect(subRow).toHaveCount(0)
    await expect(disclosure).toHaveAttribute('aria-expanded', 'false')
    await expect(disclosure).toHaveAttribute('aria-label', 'Expand alpha')
    await expect(alphaSelect).toHaveAttribute('aria-current', 'true')
    await disclosure.click()
    await expect(subRow).toBeVisible()
    await expect(disclosure).toHaveAttribute('aria-expanded', 'true')
    await expect(alphaSelect).toHaveAttribute('aria-current', 'true')
    expect(await nonWatchOps()).toEqual(opsBefore)
    expect(await porcelainStatus(alpha)).toBe(statusBefore)

    await disclosure.focus()
    await expect(disclosure).toBeFocused()
    await page.keyboard.press('ArrowLeft')
    await expect(subRow).toHaveCount(0)
    await expect(disclosure).toHaveAttribute('aria-expanded', 'false')
    await expect(disclosure).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect(subRow).toBeVisible()
    await expect(disclosure).toHaveAttribute('aria-expanded', 'true')
    await expect(disclosure).toBeFocused()

    await page.keyboard.press('Enter')
    await expect(subRow).toHaveCount(0)
    await page.keyboard.press('Enter')
    await expect(subRow).toBeVisible()
    await page.keyboard.press('Space')
    await expect(subRow).toHaveCount(0)
    await page.keyboard.press('Space')
    await expect(subRow).toBeVisible()
    await expect(disclosure).toBeFocused()
    await expect(alphaSelect).toHaveAttribute('aria-current', 'true')
    expect(await nonWatchOps()).toEqual(opsBefore)
    expect((await git(alpha, 'rev-parse', 'HEAD')).trim()).toBe(parentHead)
    expect((await git(sub, 'rev-parse', 'HEAD')).trim()).toBe(subHead)
    expect(await porcelainStatus(alpha)).toBe(statusBefore)

    releaseStage?.()
    await expect
      .poll(async () => (await git(alpha, 'diff', '--cached', '--name-only')).trim())
      .toBe('src/app.js')
    await stageDone
    await expect(alphaSelect).toBeEnabled()
    await expect(disclosure).toHaveAttribute('tabindex', '-1')
    await expect(alphaSelect).toHaveAttribute('aria-current', 'true')
    await expect(subRow).toBeVisible()
    expect((await rpcCalls(page)).filter((call) => call.op === 'stage')).toHaveLength(1)
    expect((await git(alpha, 'rev-parse', 'HEAD')).trim()).toBe(parentHead)
    expect((await git(sub, 'rev-parse', 'HEAD')).trim()).toBe(subHead)
    expect(await porcelainStatus(alpha)).toBe('M  src/app.js\n')
    expectNoClientErrors(diagnostics)
  } finally {
    releaseStage?.()
    await Promise.race([
      stageDone,
      new Promise<void>((resolve) => {
        setTimeout(resolve, 5_000)
      }),
    ])
    await page.unroute(rpcPattern).catch(() => {})
    diagnostics.dispose()
    releaseSession()
    await removeTempRoot(root)
  }
})
