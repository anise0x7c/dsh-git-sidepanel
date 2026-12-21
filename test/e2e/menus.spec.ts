/**
 * Real-DSH end-to-end coverage for the host context menus and the operations
 * they start.
 *
 * The plugin's pure menu resolution and its own dropdowns stay covered in
 * jsdom; these tests drive the published DSH context-menu registry, pointer and
 * keyboard trigger gestures, native disabled rows, focus return, dialogs and
 * Git state against a real Chromium page and real temporary repositories.
 */

import path from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { type DshTestInstance, startDsh } from '../dsh/support/instance.ts'
import { openDshPage, openGitPanel } from '../dsh/support/page.ts'
import { expectNoClientErrors, scopedClass, trackPage, trackRpc } from './support/page.ts'
import {
  commitAll,
  createTempRoot,
  currentBranch,
  git,
  initRepo,
  readRepoFile,
  removeTempRoot,
  writeRepoFile,
} from './support/repo.ts'

let dsh: DshTestInstance

test.beforeAll(async () => {
  dsh = await startDsh()
  const deadline = Date.now() + 15_000
  let lastError: unknown
  for (;;) {
    try {
      const snapshot = await dsh.pluginInventory()
      const entry = snapshot.entries.find(
        (candidate) => candidate.moduleName === 'dsh-git-sidepanel',
      )
      if (entry?.enabled === true && entry.fiberPhase === 'active') return
    } catch (error) {
      lastError = error
    }
    if (Date.now() >= deadline) break
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  throw new Error(
    `dsh-git-sidepanel did not become active in the real DSH instance${
      lastError instanceof Error ? `: ${lastError.message}` : ''
    }`,
  )
})

test.afterAll(async () => {
  await dsh.stop()
})

/** Create one real Workspace and Session for a temporary repository directory. */
async function createSession(directory: string): Promise<string> {
  const workspaceId = await dsh.createWorkspace(directory)
  return dsh.createSession({ workspaceId })
}

/** Open the real DSH page and the plugin panel for one Session. */
async function openSessionPanel(page: Page, sessionId: string): Promise<void> {
  await openDshPage(page, dsh.tokenUrl)
  await openGitPanel(page, sessionId)
  await expect(page.locator('.dshgg-root[data-dsh-git-sidepanel]')).toBeVisible()
}

/** The open host context-menu overlay. */
function contextMenu(page: Page): Locator {
  return page.locator('[data-context-menu]')
}

/** One menuitem of the open context menu by its exact visible label. */
function menuItem(page: Page, label: string): Locator {
  return contextMenu(page).getByRole('menuitem', { name: label, exact: true })
}

/** A file row in one Workspace change group. */
function fileRow(page: Page, section: string, title: string): Locator {
  return page.locator(
    `section[data-section="${section}"] ${scopedClass('dshgg-fileRow')}[title="${title}"]`,
  )
}

/** Open the context menu on one file row in a Workspace change group. */
async function openFileMenu(page: Page, section: string, title: string): Promise<void> {
  await fileRow(page, section, title).click({ button: 'right' })
  await expect(contextMenu(page)).toBeVisible()
}

/** The first commit row in the graph. */
function firstGraphRow(page: Page): Locator {
  return page.locator(scopedClass('dshgg-graphRow')).first()
}

/** Open the context menu on the first commit row. */
async function openCommitMenu(page: Page): Promise<void> {
  await firstGraphRow(page).click({ button: 'right' })
  await expect(contextMenu(page)).toBeVisible()
}

/** Dismiss the current host context menu with Escape. */
async function closeContextMenu(page: Page): Promise<void> {
  await page.keyboard.press('Escape')
  await expect(contextMenu(page)).toHaveCount(0)
}

test('file and group context menus offer the commands of every change family', async ({ page }) => {
  const root = await createTempRoot()
  const repo = await initRepo(path.join(root, 'alpha'))
  const diagnostics = trackPage(page)
  try {
    await writeRepoFile(repo, 'changes.txt', 'base\n')
    await writeRepoFile(repo, 'staged.txt', 'base\n')
    await writeRepoFile(repo, 'conflict.txt', 'base\n')
    await commitAll(repo, 'base')
    await git(repo, 'checkout', '-q', '-b', 'side')
    await writeRepoFile(repo, 'conflict.txt', 'side\n')
    await commitAll(repo, 'side change')
    await git(repo, 'checkout', '-q', 'main')
    await writeRepoFile(repo, 'conflict.txt', 'main\n')
    await commitAll(repo, 'main change')
    await git(repo, 'merge', 'side').catch(() => undefined)

    await writeRepoFile(repo, 'changes.txt', 'changed\n')
    await writeRepoFile(repo, 'staged.txt', 'staged\n')
    await git(repo, 'add', 'staged.txt')
    const sessionId = await createSession(repo)
    await openSessionPanel(page, sessionId)

    await openFileMenu(page, 'changes', 'changes.txt')
    await expect(contextMenu(page).getByRole('menuitem')).toHaveText([
      'Open changes',
      'Stage change',
      'Discard unstaged changes',
      'Add to .gitignore',
      'Copy relative path',
      'Copy path',
    ])
    await expect(menuItem(page, 'Unstage change')).toHaveCount(0)
    await closeContextMenu(page)

    await openFileMenu(page, 'staged', 'staged.txt')
    for (const label of [
      'Open changes',
      'Unstage change',
      'Add to .gitignore',
      'Copy relative path',
      'Copy path',
    ]) {
      await expect(menuItem(page, label)).toBeVisible()
    }
    await expect(menuItem(page, 'Stage change')).toHaveCount(0)
    await expect(menuItem(page, 'Discard unstaged changes')).toHaveCount(0)
    await closeContextMenu(page)

    await openFileMenu(page, 'merge', 'conflict.txt')
    await expect(menuItem(page, 'Open changes')).toBeVisible()
    await expect(menuItem(page, 'Stage change')).toBeVisible()
    await expect(menuItem(page, 'Add to .gitignore')).toBeVisible()
    await expect(menuItem(page, 'Copy relative path')).toBeVisible()
    await expect(menuItem(page, 'Discard unstaged changes')).toHaveCount(0)
    await closeContextMenu(page)

    await page
      .locator('section[data-section="changes"] [data-section-header]')
      .click({ button: 'right' })
    await expect(contextMenu(page)).toBeVisible()
    await expect(contextMenu(page).getByRole('menuitem')).toHaveText([
      'Stage all changes',
      'Discard all unstaged changes',
      'Refresh',
    ])
    await closeContextMenu(page)

    await page
      .locator('section[data-section="staged"] [data-section-header]')
      .click({ button: 'right' })
    await expect(contextMenu(page)).toBeVisible()
    await expect(contextMenu(page).getByRole('menuitem')).toHaveText([
      'Unstage all changes',
      'Refresh',
    ])
    await closeContextMenu(page)

    await page
      .locator('section[data-section="merge"] [data-section-header]')
      .click({ button: 'right' })
    await expect(contextMenu(page)).toBeVisible()
    await expect(contextMenu(page).getByRole('menuitem')).toHaveText(['Stage all changes'])
    await closeContextMenu(page)

    await page
      .locator('section[data-section="graph"] [data-section-header]')
      .click({ button: 'right' })
    await expect(contextMenu(page)).toHaveCount(0)
    expectNoClientErrors(diagnostics)
  } finally {
    diagnostics.dispose()
    await removeTempRoot(root)
  }
})

test('menu commands stage, unstage, ignore and discard with confirmations and real Git state', async ({
  page,
}) => {
  const root = await createTempRoot()
  const repo = await initRepo(path.join(root, 'alpha'))
  const diagnostics = trackPage(page)
  try {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    await writeRepoFile(repo, 'one.txt', 'base\n')
    await writeRepoFile(repo, 'two.txt', 'base\n')
    await writeRepoFile(repo, 'three.txt', 'base\n')
    await commitAll(repo, 'base')
    await writeRepoFile(repo, 'one.txt', 'changed\n')
    await writeRepoFile(repo, 'two.txt', 'staged\n')
    await git(repo, 'add', 'two.txt')
    await writeRepoFile(repo, 'three.txt', 'changed\n')
    await writeRepoFile(repo, 'ignore-me.txt', 'scratch\n')
    const sessionId = await createSession(repo)
    await openSessionPanel(page, sessionId)

    await openFileMenu(page, 'changes', 'one.txt')
    await menuItem(page, 'Stage change').click()
    await expect(contextMenu(page)).toHaveCount(0)
    await expect
      .poll(async () =>
        (await git(repo, 'diff', '--cached', '--name-only')).trim().split('\n').sort(),
      )
      .toEqual(['one.txt', 'two.txt'])
    await expect(fileRow(page, 'staged', 'one.txt')).toBeVisible()

    await openFileMenu(page, 'staged', 'one.txt')
    await menuItem(page, 'Unstage change').click()
    await expect(contextMenu(page)).toHaveCount(0)
    await expect
      .poll(async () => (await git(repo, 'diff', '--cached', '--name-only')).trim())
      .toBe('two.txt')
    await expect(fileRow(page, 'changes', 'one.txt')).toBeVisible()

    await openFileMenu(page, 'changes', 'three.txt')
    await menuItem(page, 'Discard unstaged changes').click()
    const dialog = page.getByRole('alertdialog')
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText('Discard unstaged changes to three.txt?')
    await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    expect(await readRepoFile(repo, 'three.txt')).toBe('changed\n')
    await expect(fileRow(page, 'changes', 'three.txt')).toBeVisible()

    await openFileMenu(page, 'changes', 'three.txt')
    await menuItem(page, 'Discard unstaged changes').click()
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Discard', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect.poll(() => readRepoFile(repo, 'three.txt')).toBe('base\n')
    await expect(fileRow(page, 'changes', 'three.txt')).toHaveCount(0)

    await openFileMenu(page, 'changes', 'ignore-me.txt')
    await menuItem(page, 'Add to .gitignore').click()
    await expect(contextMenu(page)).toHaveCount(0)
    await expect
      .poll(async () => (await readRepoFile(repo, '.gitignore')).trim())
      .toContain('ignore-me.txt')
    await expect(
      page.getByRole('alert').filter({ hasText: 'Added ignore-me.txt to .gitignore' }),
    ).toBeVisible()

    await writeRepoFile(repo, 'one.txt', 'again\n')
    await writeRepoFile(repo, 'three.txt', 'again\n')
    await expect(fileRow(page, 'changes', 'one.txt')).toBeVisible()
    await expect(fileRow(page, 'changes', 'three.txt')).toBeVisible()
    await page
      .locator('section[data-section="changes"] [data-section-header]')
      .click({ button: 'right' })
    await menuItem(page, 'Discard all unstaged changes').click()
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText('Discard all 3 unstaged changes?')
    await dialog.getByRole('button', { name: 'Discard all', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect.poll(() => readRepoFile(repo, 'one.txt')).toBe('base\n')
    await expect.poll(() => readRepoFile(repo, 'three.txt')).toBe('base\n')
    await expect(fileRow(page, 'changes', 'one.txt')).toHaveCount(0)
    await expect(fileRow(page, 'changes', 'three.txt')).toHaveCount(0)
    expectNoClientErrors(diagnostics)
  } finally {
    diagnostics.dispose()
    await removeTempRoot(root)
  }
})

test('commit context menus expose nested branches, copies and View Details', async ({ page }) => {
  const root = await createTempRoot()
  const repo = await initRepo(path.join(root, 'alpha'))
  const diagnostics = trackPage(page)
  try {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    await writeRepoFile(repo, 'src/app.js', 'one\n')
    await commitAll(repo, 'Initial commit')
    await writeRepoFile(repo, 'src/app.js', 'two\n')
    await commitAll(repo, 'Second commit')
    await git(repo, 'branch', 'feature/graph')
    const head = (await git(repo, 'rev-parse', 'HEAD')).trim()
    const sessionId = await createSession(repo)
    await openSessionPanel(page, sessionId)
    await expect(firstGraphRow(page)).toContainText('Second commit')

    await openCommitMenu(page)
    for (const label of [
      'View Details',
      'Checkout',
      'Checkout (Detached)',
      'Create branch',
      'Delete branch',
      'Create tag',
      'Copy commit hash',
      'Copy commit message',
    ]) {
      await expect(menuItem(page, label)).toBeVisible()
    }

    await menuItem(page, 'Copy commit hash').click()
    await expect(contextMenu(page)).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(head)
    await expect(page.getByRole('alert').filter({ hasText: 'Commit ID copied' })).toBeVisible()

    await openCommitMenu(page)
    await menuItem(page, 'Copy commit message').click()
    await expect(contextMenu(page)).toHaveCount(0)
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe('Second commit')
    await expect(page.getByRole('alert').filter({ hasText: 'Commit subject copied' })).toBeVisible()

    await openCommitMenu(page)
    await menuItem(page, 'Checkout').click()
    const feature = page.getByRole('menuitem', { name: 'feature/graph', exact: true })
    await expect(feature).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'main', exact: true })).toBeDisabled()
    await page.keyboard.press('Escape')
    if ((await contextMenu(page).count()) > 0) await closeContextMenu(page)

    await openCommitMenu(page)
    await menuItem(page, 'View Details').click()
    await expect(contextMenu(page)).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Back to changes', exact: true })).toBeVisible()
    await expect(page.locator(scopedClass('dshgg-commitView'))).toBeVisible()
    await page.getByRole('button', { name: 'Back to changes', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Back to changes', exact: true })).toHaveCount(0)
    expectNoClientErrors(diagnostics)
  } finally {
    diagnostics.dispose()
    await removeTempRoot(root)
  }
})

test('commit reference forms create branches and tags, keep failed tag input and confirm deletion', async ({
  page,
}) => {
  test.setTimeout(60_000)
  const root = await createTempRoot()
  const repo = await initRepo(path.join(root, 'alpha'))
  const diagnostics = trackPage(page)
  try {
    await writeRepoFile(repo, 'src/app.js', 'one\n')
    await commitAll(repo, 'Initial commit')
    await writeRepoFile(repo, 'src/app.js', 'two\n')
    await commitAll(repo, 'Second commit')
    await git(repo, 'branch', 'feature/graph')
    await git(repo, 'tag', 'v1.0')
    const sessionId = await createSession(repo)
    await openSessionPanel(page, sessionId)

    await openCommitMenu(page)
    await menuItem(page, 'Create branch').click()
    const branchDialog = page.getByRole('alertdialog', { name: 'Create branch' })
    await expect(branchDialog).toBeVisible()
    const branchName = branchDialog.getByLabel('Name', { exact: true })
    await expect(branchName).toBeFocused()
    const branchSubmit = branchDialog.getByRole('button', { name: 'Create branch', exact: true })
    await expect(branchSubmit).toBeDisabled()
    await branchName.fill('menu-branch')
    await branchSubmit.click()
    await expect(branchDialog).toHaveCount(0)
    await expect.poll(() => currentBranch(repo)).toBe('menu-branch')
    await expect(
      page.getByRole('alert').filter({ hasText: 'Created and checked out menu-branch' }),
    ).toBeVisible()

    await openCommitMenu(page)
    await menuItem(page, 'Create tag').click()
    const tagDialog = page.getByRole('alertdialog', { name: 'Create tag' })
    await expect(tagDialog).toBeVisible()
    await tagDialog.getByLabel('Name', { exact: true }).fill('v2.0')
    await tagDialog.getByLabel('Message (optional)', { exact: true }).fill('release notes')
    await tagDialog.getByRole('button', { name: 'Create tag', exact: true }).click()
    await expect(tagDialog).toHaveCount(0)
    await expect
      .poll(async () => (await git(repo, 'tag', '--list')).trim().split('\n').sort())
      .toEqual(['v1.0', 'v2.0'])
    await expect(page.getByRole('alert').filter({ hasText: 'Created tag v2.0' })).toBeVisible()

    await openCommitMenu(page)
    await menuItem(page, 'Create tag').click()
    const failingDialog = page.getByRole('alertdialog', { name: 'Create tag' })
    await expect(failingDialog).toBeVisible()
    await failingDialog.getByLabel('Name', { exact: true }).fill('v1.0')
    await failingDialog
      .getByLabel('Message (optional)', { exact: true })
      .fill('keep this text\non two lines')
    await failingDialog.getByRole('button', { name: 'Create tag', exact: true }).click()
    await expect(failingDialog).toBeVisible()
    await expect(failingDialog.getByLabel('Name', { exact: true })).toHaveValue('v1.0')
    await expect(failingDialog.getByLabel('Message (optional)', { exact: true })).toHaveValue(
      'keep this text\non two lines',
    )
    await expect(failingDialog).not.toHaveAttribute('aria-busy', 'true')
    await expect.poll(async () => page.getByRole('alert').count()).toBeGreaterThan(0)
    expect(await git(repo, 'tag', '--list')).not.toContain('v3')
    await failingDialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(failingDialog).toHaveCount(0)

    await openCommitMenu(page)
    await menuItem(page, 'Delete branch').click()
    await page.getByRole('menuitem', { name: 'feature/graph', exact: true }).click()
    const deleteDialog = page.getByRole('alertdialog', { name: 'Delete branch' })
    await expect(deleteDialog).toBeVisible()
    await expect(deleteDialog).toContainText('feature/graph')
    await expect(deleteDialog.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(deleteDialog).toHaveCount(0)
    expect((await git(repo, 'branch', '--list', 'feature/graph')).trim()).toBe('feature/graph')

    await openCommitMenu(page)
    await menuItem(page, 'Delete branch').click()
    await page.getByRole('menuitem', { name: 'feature/graph', exact: true }).click()
    await expect(deleteDialog).toBeVisible()
    await deleteDialog.getByRole('button', { name: 'Delete branch', exact: true }).click()
    await expect(deleteDialog).toHaveCount(0)
    await expect
      .poll(async () => (await git(repo, 'branch', '--list', 'feature/graph')).trim())
      .toBe('')
    await expect(
      page.getByRole('alert').filter({ hasText: 'Deleted branch feature/graph' }),
    ).toBeVisible()
    const unexpected = diagnostics.errors.filter((error) => !error.includes('status of 409'))
    expect(unexpected, unexpected.join('\n')).toEqual([])
  } finally {
    diagnostics.dispose()
    await removeTempRoot(root)
  }
})

test('busy writes disable mutating menu rows while copies and View Details stay usable', async ({
  page,
}) => {
  test.setTimeout(60_000)
  const root = await createTempRoot()
  const repo = await initRepo(path.join(root, 'alpha'))
  const diagnostics = trackPage(page)
  const rpc = trackRpc(page)
  const rpcPattern = '**/api/dsh-git-sidepanel/rpc'
  let releaseStage: (() => void) | undefined
  const stageGate = new Promise<void>((resolve) => {
    releaseStage = resolve
  })
  let markSeen: (() => void) | undefined
  const stageSeen = new Promise<void>((resolve) => {
    markSeen = resolve
  })
  let markDone: (() => void) | undefined
  const stageDone = new Promise<void>((resolve) => {
    markDone = resolve
  })
  try {
    await writeRepoFile(repo, 'src/app.js', 'one\n')
    await commitAll(repo, 'base')
    await writeRepoFile(repo, 'src/app.js', 'two\n')
    const sessionId = await createSession(repo)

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
      markSeen?.()
      try {
        await stageGate
        const response = await route.fetch()
        await route.fulfill({ response })
      } finally {
        markDone?.()
      }
    })

    await openSessionPanel(page, sessionId)
    const row = fileRow(page, 'changes', 'src/app.js')
    await expect(row).toBeVisible()
    await row.getByRole('button', { name: 'Stage change', exact: true }).click()
    await stageSeen
    await expect(row.getByRole('button', { name: 'Stage change', exact: true })).toBeDisabled()

    await openFileMenu(page, 'changes', 'src/app.js')
    for (const label of [
      'Open changes',
      'Stage change',
      'Discard unstaged changes',
      'Add to .gitignore',
    ]) {
      await expect(menuItem(page, label)).toBeDisabled()
    }
    await expect(menuItem(page, 'Copy relative path')).toBeEnabled()
    await expect(menuItem(page, 'Copy path')).toBeEnabled()
    await closeContextMenu(page)

    await openCommitMenu(page)
    await expect(menuItem(page, 'View Details')).toBeEnabled()
    for (const label of ['Checkout (Detached)', 'Create branch', 'Create tag']) {
      await expect(menuItem(page, label)).toBeDisabled()
    }
    await expect(menuItem(page, 'Copy commit hash')).toBeEnabled()
    await expect(menuItem(page, 'Copy commit message')).toBeEnabled()
    await menuItem(page, 'View Details').click()
    await expect(page.getByRole('button', { name: 'Back to changes', exact: true })).toBeVisible()

    releaseStage?.()
    await stageDone
    await expect
      .poll(async () => (await git(repo, 'diff', '--cached', '--name-only')).trim())
      .toBe('src/app.js')
    await expect(fileRow(page, 'staged', 'src/app.js')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Back to changes', exact: true })).toBeVisible()
    expect(rpc.calls.filter((call) => call.op === 'stage')).toHaveLength(1)
    expectNoClientErrors(diagnostics)
  } finally {
    releaseStage?.()
    await Promise.race([
      stageDone,
      new Promise<void>((resolve) => {
        setTimeout(resolve, 5_000)
      }),
    ])
    await page.unroute(rpcPattern).catch(() => undefined)
    rpc.dispose()
    diagnostics.dispose()
    await removeTempRoot(root)
  }
})

test('expanded commit files and the diff header carry copy-only context menus', async ({
  page,
}) => {
  const root = await createTempRoot()
  const repo = await initRepo(path.join(root, 'alpha'))
  const diagnostics = trackPage(page)
  try {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    await writeRepoFile(repo, 'src/app.js', 'one\n')
    await commitAll(repo, 'Initial commit')
    await writeRepoFile(repo, 'src/app.js', 'two\n')
    await commitAll(repo, 'Second commit')
    await writeRepoFile(repo, 'src/app.js', 'working\n')
    const sessionId = await createSession(repo)
    await openSessionPanel(page, sessionId)

    await firstGraphRow(page).click()
    const inlineRow = page
      .locator('section[data-section="graph"]')
      .getByRole('button', { name: 'Modified src/app.js', exact: true })
    await expect(inlineRow).toBeVisible()
    await inlineRow.click({ button: 'right' })
    await expect(contextMenu(page)).toBeVisible()
    await expect(contextMenu(page).getByRole('menuitem')).toHaveText([
      'Copy relative path',
      'Copy path',
    ])
    await menuItem(page, 'Copy relative path').click()
    await expect(contextMenu(page)).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('src/app.js')
    await expect(page.getByRole('alert').filter({ hasText: 'Relative path copied' })).toBeVisible()

    await openCommitMenu(page)
    await menuItem(page, 'View Details').click()
    await expect(page.getByRole('button', { name: 'Back to changes', exact: true })).toBeVisible()
    const detailRow = page
      .locator(
        `${scopedClass('dshgg-commitCard')} ${scopedClass('dshgg-fileRow')}[title="src/app.js"]`,
      )
      .first()
    await expect(detailRow).toBeVisible()
    await detailRow.click({ button: 'right' })
    await expect(contextMenu(page)).toBeVisible()
    await expect(contextMenu(page).getByRole('menuitem')).toHaveText([
      'Copy relative path',
      'Copy path',
    ])
    await menuItem(page, 'Copy path').click()
    await expect(contextMenu(page)).toHaveCount(0)
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(`${repo}/src/app.js`)
    await expect(page.getByRole('alert').filter({ hasText: 'Path copied' })).toBeVisible()
    await page.getByRole('button', { name: 'Back to changes', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Back to changes', exact: true })).toHaveCount(0)

    await page
      .locator('section[data-section="changes"]')
      .getByRole('button', { name: 'Modified src/app.js', exact: true })
      .click()
    const diffHeader = page.locator(scopedClass('dshgg-diffHeader')).first()
    await expect(diffHeader).toBeVisible()
    await diffHeader.click({ button: 'right' })
    await expect(contextMenu(page)).toBeVisible()
    await expect(contextMenu(page).getByRole('menuitem')).toHaveText([
      'Copy relative path',
      'Copy path',
    ])
    await menuItem(page, 'Copy path').click()
    await expect(contextMenu(page)).toHaveCount(0)
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(`${repo}/src/app.js`)
    await expect(page.getByRole('alert').filter({ hasText: 'Path copied' })).toBeVisible()
    expectNoClientErrors(diagnostics)
  } finally {
    diagnostics.dispose()
    await removeTempRoot(root)
  }
})

test('the commit split menu and keyboard context gestures restore focus', async ({ page }) => {
  const root = await createTempRoot()
  const repo = await initRepo(path.join(root, 'alpha'))
  const diagnostics = trackPage(page)
  try {
    await writeRepoFile(repo, 'src/app.js', 'one\n')
    await commitAll(repo, 'base')
    await writeRepoFile(repo, 'src/app.js', 'two\n')
    const sessionId = await createSession(repo)
    await openSessionPanel(page, sessionId)

    const diffOpen = page.getByRole('button', { name: 'Modified src/app.js', exact: true })
    await diffOpen.focus()
    await page.keyboard.press('Shift+F10')
    await expect(contextMenu(page)).toBeVisible()
    await expect(menuItem(page, 'Open changes')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(contextMenu(page)).toHaveCount(0)
    await expect(diffOpen).toBeFocused()

    const message = page.locator(scopedClass('dshgg-commitMessage'))
    await message.fill('keyboard message')
    const trigger = page.getByRole('button', { name: 'Commit actions', exact: true })
    await trigger.click()
    const commitMenu = page.getByRole('menu', { name: 'Commit actions' })
    await expect(commitMenu).toBeVisible()
    await expect(commitMenu.getByRole('menuitem', { name: 'Commit', exact: true })).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(
      commitMenu.getByRole('menuitem', { name: 'Commit (Amend)', exact: true }),
    ).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(commitMenu).toHaveCount(0)
    await expect(trigger).toBeFocused()
    expectNoClientErrors(diagnostics)
  } finally {
    diagnostics.dispose()
    await removeTempRoot(root)
  }
})
