/**
 * Panel architecture boundaries: the pure model stays free of React, request,
 * store, hook and timer imports or side effects; the store exposes only its
 * three methods; GitPanel no longer imports the removed request/presentation
 * factories or aggregate feature hooks; views use store selectors and narrow
 * feature bindings instead of runtime compositions; and they never import
 * runtimes or call RPC directly.
 */

import assert from 'node:assert/strict'
import { access, readdir, readFile } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  INITIAL_PANEL_STATE,
  selectBranches,
  selectChanges,
  selectDiscovery,
  selectExpanded,
  selectHistory,
  selectLive,
  selectMessage,
  selectRemote,
  selectRepository,
  selectStatus,
  selectSurfaces,
} from '../src/client/panel/panel-model.ts'
import { createPanelStore } from '../src/client/panel/panel-store.ts'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PANEL_DIR = resolve(ROOT, 'src/client/panel')
const MODEL_FILE = resolve(PANEL_DIR, 'panel-model.ts')
const MODEL_DIR = resolve(PANEL_DIR, 'model')
const GIT_PANEL_FILE = resolve(PANEL_DIR, 'GitPanel.tsx')
const VIEWS_DIR = resolve(PANEL_DIR, 'views')
const HOOKS_DIR = resolve(PANEL_DIR, 'hooks')
const PANEL_RUNTIME_HOOK_FILE = resolve(HOOKS_DIR, 'usePanelRuntime.ts')
const REPOSITORY_VIEW_HOOK_FILE = resolve(HOOKS_DIR, 'useRepositoryView.ts')
const FEATURE_CONTEXT_FILE = resolve(PANEL_DIR, 'panel-feature-context.tsx')

interface Rule {
  readonly label: string
  readonly pattern: RegExp
}

const MODEL_IMPORT_RULES: readonly Rule[] = [
  { label: 'React', pattern: /^react(?:$|\/)/ },
  { label: 'React DOM', pattern: /^react-dom(?:$|\/)/ },
  { label: 'data/caller', pattern: /(?:^|\/)data\/caller(?:\.ts)?$/ },
  { label: 'panel runtime', pattern: /(?:^|\/)panel-(?:read-|write-)?runtime(?:\.ts)?$/ },
  { label: 'panel store', pattern: /(?:^|\/)panel-store(?:-context)?(?:\.tsx?)?$/ },
  { label: 'hooks', pattern: /(?:^|\/)hooks(?:\/|$)/ },
  { label: 'locale', pattern: /(?:^|\/)locale(?:\/|$)/ },
]

const MODEL_SIDE_EFFECT_RULES: readonly Rule[] = [
  { label: 'fetch(', pattern: /\bfetch\s*\(/ },
  { label: 'window', pattern: /\bwindow\b/ },
  { label: 'document', pattern: /\bdocument\b/ },
  { label: 'navigator', pattern: /\bnavigator\b/ },
  { label: 'localStorage', pattern: /\blocalStorage\b/ },
  { label: 'sessionStorage', pattern: /\bsessionStorage\b/ },
  { label: 'setTimeout(', pattern: /\bsetTimeout\s*\(/ },
  { label: 'setInterval(', pattern: /\bsetInterval\s*\(/ },
  { label: 'setImmediate(', pattern: /\bsetImmediate\s*\(/ },
  { label: 'queueMicrotask(', pattern: /\bqueueMicrotask\s*\(/ },
  { label: 'requestAnimationFrame(', pattern: /\brequestAnimationFrame\s*\(/ },
  { label: 'sessionCall(', pattern: /\bsessionCall\s*\(/ },
  { label: 'repositoryCall(', pattern: /\brepositoryCall\s*\(/ },
  { label: 'dynamic import(', pattern: /\bimport\s*\(/ },
  { label: 'require(', pattern: /\brequire\s*\(/ },
]

const VIEW_IMPORT_RULES: readonly Rule[] = [
  { label: 'data/caller', pattern: /(?:^|\/)data\/caller(?:\.ts)?$/ },
  { label: 'panel runtime', pattern: /(?:^|\/)panel-(?:read-|write-)?runtime(?:\.ts)?$/ },
]

const VIEW_RPC_RULES: readonly Rule[] = [
  { label: 'fetch(', pattern: /\bfetch\s*\(/ },
  { label: 'repositoryCall(', pattern: /\brepositoryCall\s*\(/ },
  { label: 'sessionCall(', pattern: /\bsessionCall\s*\(/ },
  { label: 'bindRepository(', pattern: /\bbindRepository\s*\(/ },
  { label: 'createCaller(', pattern: /\bcreateCaller\s*\(/ },
  { label: 'XMLHttpRequest', pattern: /\bXMLHttpRequest\b/ },
  { label: 'WebSocket', pattern: /\bWebSocket\b/ },
  { label: 'EventSource', pattern: /\bEventSource\b/ },
]

const HOOK_RPC_RULES: readonly Rule[] = [
  { label: 'fetch(', pattern: /\bfetch\s*\(/ },
  { label: 'call(', pattern: /\bcall\s*\(/ },
  { label: 'repositoryCall(', pattern: /\brepositoryCall\s*\(/ },
  { label: 'sessionCall(', pattern: /\bsessionCall\s*\(/ },
  { label: 'bindRepository(', pattern: /\bbindRepository\s*\(/ },
  { label: 'createCaller(', pattern: /\bcreateCaller\s*\(/ },
  { label: 'XMLHttpRequest', pattern: /\bXMLHttpRequest\b/ },
  { label: 'WebSocket', pattern: /\bWebSocket\b/ },
  { label: 'EventSource', pattern: /\bEventSource\b/ },
]

const REMOVED_HOOK_FILES = ['src/client/panel/hooks/guards.ts']

const GIT_PANEL_FORBIDDEN_IMPORTS = new Set([
  'panel-requests',
  'panel-presentation',
  'usePanelOperations',
  'usePanelScm',
  'usePanelCards',
  'usePanelRepository',
])

const AGGREGATE_HOOK_NAMES = new Set([
  'usePanelOperations',
  'usePanelScm',
  'usePanelCards',
  'usePanelRepository',
])

const AGGREGATE_HOOK_FILES = [
  'src/client/panel/hooks/usePanelOperations.ts',
  'src/client/panel/hooks/usePanelScm.ts',
  'src/client/panel/hooks/usePanelCards.ts',
  'src/client/panel/hooks/usePanelRepository.ts',
]

const TOP_LEVEL_VIEW_FILES = ['PanelHeader.tsx', 'PanelStageContent.tsx', 'PanelPrompts.tsx']

const VIEW_FORBIDDEN_IMPORTS = new Set([
  ...AGGREGATE_HOOK_NAMES,
  'usePanelRuntime',
  'usePanelRefresh',
])

const FEATURE_CONTEXT_EXPORTS = [
  'PanelLayoutProvider',
  'usePanelLayoutBinding',
  'PanelChangeViewProvider',
  'usePanelChangeViewBinding',
  'PanelSurfaceBindingProvider',
  'usePanelSurfaceBinding',
  'PanelRefreshProvider',
  'usePanelRefreshCommand',
  'PanelPickerProvider',
  'usePanelPickerBinding',
  'PanelRepositoryReadsProvider',
  'useRepositoryReadsBinding',
  'PanelMenuProvider',
  'usePanelMenuBinding',
  'PanelChangeActionsProvider',
  'usePanelChangeActionsBinding',
  'PanelCommitMenuProvider',
  'usePanelCommitMenuBinding',
  'PanelBranchesProvider',
  'usePanelBranchesBinding',
  'PanelReferencesProvider',
  'usePanelReferencesBinding',
  'PanelRemoteProvider',
  'usePanelRemoteBinding',
  'PanelOutputProvider',
  'usePanelOutputBinding',
  'PanelDetailsProvider',
  'usePanelDetailsBinding',
  'PanelExpansionProvider',
  'usePanelExpansionBinding',
  'PanelDiffProvider',
  'usePanelDiffBinding',
  'PanelScmProvider',
  'usePanelScmBinding',
  'PanelRepositoryRowsProvider',
  'usePanelRepositoryRowsBinding',
]

const REMOVED_FACTORY_FILES = [
  'src/client/panel/panel-requests.ts',
  'src/client/panel/panel-presentation.ts',
]

const REMOVED_COMMAND_ADAPTERS = [
  'src/client/panel/commands/run.ts',
  'src/client/panel/commands/context.ts',
  'src/client/panel/commands/predicates.ts',
  'src/client/panel/commands/checkout.ts',
]

const REMOVED_WRITE_ADAPTER_PATTERNS: readonly Rule[] = [
  { label: 'perform compatibility adapter', pattern: /\bperform\b/ },
  { label: 'busy ref mirror', pattern: /\brefs\.busy\b/ },
  { label: 'confirm ref mirror', pattern: /\brefs\.confirm\b/ },
  { label: 'setBusy mirror', pattern: /\bsetBusy\b/ },
  { label: 'subscribeBusy mirror', pattern: /\bsubscribeBusy\b/ },
]

/**
 * Remove comments, optionally replacing string and template contents too.
 * Keeping strings preserves import specifiers; dropping them keeps only
 * executable identifiers for side-effect scans, so comments and copy cannot
 * produce false positives.
 * @param source - UTF-8 source text.
 * @param keepStrings - whether to retain string literal contents and quotes.
 * @returns the filtered source.
 */
function stripSource(source: string, keepStrings: boolean): string {
  let output = ''
  let index = 0
  while (index < source.length) {
    const char = source.charAt(index)
    const next = source.charAt(index + 1)
    if (char === '/' && next === '/') {
      index += 2
      while (index < source.length && source.charAt(index) !== '\n') index += 1
      output += '\n'
      continue
    }
    if (char === '/' && next === '*') {
      index += 2
      while (
        index < source.length &&
        !(source.charAt(index) === '*' && source.charAt(index + 1) === '/')
      ) {
        index += 1
      }
      index += 2
      output += ' '
      continue
    }
    if (char === "'" || char === '"' || char === '`') {
      const quote = char
      if (keepStrings) output += quote
      index += 1
      while (index < source.length) {
        const current = source.charAt(index)
        if (current === '\\') {
          if (keepStrings) output += current + source.charAt(index + 1)
          index += 2
          continue
        }
        if (current === quote) {
          if (keepStrings) output += quote
          index += 1
          break
        }
        if (keepStrings) output += current
        index += 1
      }
      if (!keepStrings) output += ' '
      continue
    }
    output += char
    index += 1
  }
  return output
}

/**
 * Extract every static, side-effect, dynamic and require specifier from one
 * source file after removing comments.
 * @param source - UTF-8 source text.
 * @returns module specifiers in source order.
 */
function importSpecifiers(source: string): string[] {
  const code = stripSource(source, true)
  const patterns = [
    /\b(?:import|export)\s+(?:type\s+)?[\w*\s{},$]+?\bfrom\s*['"]([^'"]+)['"]/g,
    /\bimport\s*['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ]
  const specifiers: string[] = []
  for (const pattern of patterns) {
    for (const match of code.matchAll(pattern)) {
      const specifier = match[1]
      if (specifier !== undefined) specifiers.push(specifier)
    }
  }
  return specifiers
}

/**
 * Find the first rule matched by one module specifier.
 * @param specifier - import/export module specifier.
 * @param rules - rules to test.
 * @returns the matching rule, or null.
 */
function matchRule(specifier: string, rules: readonly Rule[]): Rule | null {
  for (const rule of rules) if (rule.pattern.test(specifier)) return rule
  return null
}

/**
 * List every TypeScript source file below one directory.
 * @param directory - directory to walk.
 * @returns absolute file paths.
 */
async function listTypeScriptFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true })
  const files: string[] = []
  for (const entry of entries) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) files.push(...(await listTypeScriptFiles(path)))
    else if (entry.isFile() && /\.tsx?$/.test(entry.name)) files.push(path)
  }
  return files
}

/**
 * List the public model entry and every slice module it re-exports.
 * @returns absolute file paths.
 */
async function listModelFiles(): Promise<string[]> {
  return [MODEL_FILE, ...(await listTypeScriptFiles(MODEL_DIR))]
}

describe('panel architecture boundaries', () => {
  it('keeps the pure model free of React, request, store, hook and locale imports', async () => {
    const files = await listModelFiles()
    const violations: string[] = []
    let parsed = 0
    for (const file of files) {
      const source = await readFile(file, 'utf8')
      const specifiers = importSpecifiers(source)
      parsed += specifiers.length
      for (const specifier of specifiers) {
        const rule = matchRule(specifier, MODEL_IMPORT_RULES)
        if (rule !== null) {
          violations.push(`${relative(ROOT, file)} imports '${specifier}' (${rule.label})`)
        }
      }
    }
    assert.ok(parsed > 0, 'expected model import specifiers to be parsed')
    assert.deepEqual(violations, [])
  })

  it('keeps the pure model free of request, timer and browser side effects', async () => {
    const violations: string[] = []
    let executable = ''
    for (const file of await listModelFiles()) {
      const source = await readFile(file, 'utf8')
      const code = stripSource(source, false)
      executable += code
      for (const rule of MODEL_SIDE_EFFECT_RULES) {
        const match = rule.pattern.exec(code)
        if (match !== null) {
          violations.push(`${relative(ROOT, file)} contains '${match[0]}' (${rule.label})`)
        }
      }
    }
    assert.ok(
      executable.includes('transitionPanel'),
      'expected executable model code after stripping',
    )
    assert.deepEqual(violations, [])
  })

  it('exposes only getState, subscribe and dispatch on a panel store', () => {
    let stateCalls = 0
    let effectCalls = 0
    const store = createPanelStore({
      onState: () => {
        stateCalls += 1
      },
      onEffects: () => {
        effectCalls += 1
      },
    })
    assert.deepEqual(Object.keys(store).sort(), ['dispatch', 'getState', 'subscribe'])
    assert.deepEqual(Object.getOwnPropertyNames(store).sort(), [
      'dispatch',
      'getState',
      'subscribe',
    ])
    assert.equal(Object.getPrototypeOf(store), Object.prototype)
    assert.equal(store.getState(), INITIAL_PANEL_STATE)

    let notifications = 0
    const unsubscribe = store.subscribe(() => {
      notifications += 1
    })
    const result = store.dispatch({ type: 'repository/changed', key: '/work/a', repoId: 'idA' })
    assert.equal(result.state, store.getState())
    assert.equal(store.getState().repository.key, '/work/a')
    assert.equal(notifications, 1)
    assert.equal(stateCalls, 1)
    assert.equal(effectCalls, 1)
    unsubscribe()
    store.dispatch({ type: 'repository/changed', key: null, repoId: null })
    assert.equal(notifications, 1)
  })

  it('keeps the store slice and selector contract the feature bindings read', () => {
    const store = createPanelStore()
    store.dispatch({ type: 'repository/changed', key: '/work/a', repoId: 'idA' })
    const initial = store.getState()
    store.dispatch({ type: 'changes/message-set', text: 'draft' })
    const next = store.getState()
    assert.notEqual(next, initial)
    assert.equal(selectMessage(next), 'draft')
    // A slice a feature does not own keeps its exact identity, so selectors
    // still return the existing slice rather than a fresh object per call.
    assert.notEqual(selectChanges(next), initial.changes)
    assert.equal(selectRepository(next), initial.repository)
    assert.equal(selectSurfaces(next), initial.surfaces)
    assert.equal(selectDiscovery(next), initial.discovery)
    assert.equal(selectStatus(next), initial.status)
    assert.equal(selectHistory(next), initial.history)
    assert.equal(selectLive(next), initial.live)
    assert.equal(selectExpanded(next), initial.expansion.expanded)
    assert.equal(selectBranches(next), initial.branches)
    assert.equal(selectRemote(next), initial.remote)
    assert.equal(selectRepository(next), next.repository)
    assert.equal(store.getState(), next)
    const repository = store.dispatch({
      type: 'repository/changed',
      key: '/work/a',
      repoId: 'idA',
    })
    assert.equal(repository.state, store.getState())
    assert.equal(selectDiscovery(store.getState()), initial.discovery)
    assert.equal(selectRepository(store.getState()).key, '/work/a')
  })

  it('keeps GitPanel off the removed factories and aggregate feature hooks', async () => {
    const source = await readFile(GIT_PANEL_FILE, 'utf8')
    const specifiers = importSpecifiers(source)
    assert.ok(specifiers.length > 0, 'expected GitPanel import specifiers to be parsed')
    const violations: string[] = []
    for (const specifier of specifiers) {
      const name =
        specifier
          .split('/')
          .at(-1)
          ?.replace(/\.tsx?$/, '') ?? specifier
      if (GIT_PANEL_FORBIDDEN_IMPORTS.has(name)) {
        violations.push(`${relative(ROOT, GIT_PANEL_FILE)} imports '${specifier}'`)
      }
    }
    assert.deepEqual(violations, [])
    for (const file of REMOVED_FACTORY_FILES) {
      const exists = await access(resolve(ROOT, file)).then(
        () => true,
        () => false,
      )
      assert.equal(exists, false, `${file} must not exist`)
    }
    for (const file of AGGREGATE_HOOK_FILES) {
      const exists = await access(resolve(ROOT, file)).then(
        () => true,
        () => false,
      )
      assert.equal(exists, false, `${file} must not exist`)
    }
  })

  it('removes the aggregate feature hooks from every panel module', async () => {
    const files = await listTypeScriptFiles(PANEL_DIR)
    assert.ok(files.length > 0, 'expected panel source files')
    const violations: string[] = []
    for (const file of files) {
      const source = await readFile(file, 'utf8')
      for (const specifier of importSpecifiers(source)) {
        const name =
          specifier
            .split('/')
            .at(-1)
            ?.replace(/\.tsx?$/, '') ?? specifier
        if (AGGREGATE_HOOK_NAMES.has(name)) {
          violations.push(`${relative(ROOT, file)} imports '${specifier}'`)
        }
      }
    }
    assert.deepEqual(violations, [])
  })

  it('keeps top-level views on store selectors and narrow feature contexts', async () => {
    const violations: string[] = []
    for (const name of TOP_LEVEL_VIEW_FILES) {
      const file = resolve(VIEWS_DIR, name)
      const source = await readFile(file, 'utf8')
      for (const specifier of importSpecifiers(source)) {
        const basename =
          specifier
            .split('/')
            .at(-1)
            ?.replace(/\.tsx?$/, '') ?? specifier
        if (VIEW_FORBIDDEN_IMPORTS.has(basename)) {
          violations.push(`${relative(ROOT, file)} imports '${specifier}'`)
        }
      }
      const code = stripSource(source, false)
      if (/\bruntime\b/.test(code)) {
        violations.push(`${relative(ROOT, file)} still reads a runtime aggregate`)
      }
      if (/\bscm\s*:/.test(code)) {
        violations.push(`${relative(ROOT, file)} still accepts an scm prop`)
      }
    }
    assert.deepEqual(violations, [])
  })

  it('keeps root repository derivation on the store it creates before its provider mounts', async () => {
    const viewSource = await readFile(REPOSITORY_VIEW_HOOK_FILE, 'utf8')
    const rootSource = await readFile(PANEL_RUNTIME_HOOK_FILE, 'utf8')
    assert.match(
      viewSource,
      /export function useRepositoryViewData\(\s*sort: ChangeSort = 'path',\s*store: PanelStore,\s*\)/,
      'repository view derivation must accept the store explicitly',
    )
    assert.match(
      viewSource,
      /useStoreSelector\(store, selectCurrentStatus\)/,
      'repository view derivation must select from the passed store',
    )
    assert.match(
      rootSource,
      /useRepositoryViewData\(changeView\.sort, store\)/,
      'the root composition must pass its store before providing it',
    )
  })

  it('keeps feature contexts narrow and free of runtimes or RPC', async () => {
    const source = await readFile(FEATURE_CONTEXT_FILE, 'utf8')
    const violations: string[] = []
    for (const specifier of importSpecifiers(source)) {
      const rule = matchRule(specifier, [
        { label: 'data/caller', pattern: /(?:^|\/)data\/caller(?:\.ts)?$/ },
        { label: 'panel runtime', pattern: /(?:^|\/)panel-(?:read-|write-)?runtime(?:\.ts)?$/ },
      ])
      if (rule !== null) {
        violations.push(`${relative(ROOT, FEATURE_CONTEXT_FILE)} imports '${specifier}'`)
      }
    }
    const code = stripSource(source, false)
    for (const rule of VIEW_RPC_RULES) {
      const match = rule.pattern.exec(code)
      if (match !== null) {
        violations.push(
          `${relative(ROOT, FEATURE_CONTEXT_FILE)} calls '${match[0]}' (${rule.label})`,
        )
      }
    }
    if (
      /createContext<\s*(?:PanelState|PanelRuntime|PanelRepositoryState|PanelOperationsState|PanelScmState|PanelCardsState)/.test(
        code,
      )
    ) {
      violations.push(`${relative(ROOT, FEATURE_CONTEXT_FILE)} exposes a panel aggregate value`)
    }
    assert.deepEqual(violations, [])
    const contextCount = source.match(/\bcreateContext</g)?.length ?? 0
    assert.equal(contextCount, 18, 'expected one context per feature binding')
    for (const exportName of FEATURE_CONTEXT_EXPORTS) {
      assert.ok(
        source.includes(`export function ${exportName}`),
        `expected feature context export ${exportName}`,
      )
    }
  })

  it('keeps views off request runtimes and direct RPC calls', async () => {
    const files = await listTypeScriptFiles(VIEWS_DIR)
    assert.ok(files.length > 0, 'expected view source files')
    const violations: string[] = []
    for (const file of files) {
      const source = await readFile(file, 'utf8')
      for (const specifier of importSpecifiers(source)) {
        const rule = matchRule(specifier, VIEW_IMPORT_RULES)
        if (rule !== null) {
          violations.push(`${relative(ROOT, file)} imports '${specifier}' (${rule.label})`)
        }
      }
      const code = stripSource(source, false)
      for (const rule of VIEW_RPC_RULES) {
        const match = rule.pattern.exec(code)
        if (match !== null) {
          violations.push(`${relative(ROOT, file)} calls '${match[0]}' (${rule.label})`)
        }
      }
    }
    assert.deepEqual(violations, [])
  })

  it('keeps panel hooks free of direct RPC and the removed guards module', async () => {
    for (const file of REMOVED_HOOK_FILES) {
      const exists = await access(resolve(ROOT, file)).then(
        () => true,
        () => false,
      )
      assert.equal(exists, false, `${file} must not exist`)
    }
    const files = await listTypeScriptFiles(HOOKS_DIR)
    assert.ok(files.length > 0, 'expected panel hook source files')
    const violations: string[] = []
    for (const file of files) {
      const source = await readFile(file, 'utf8')
      for (const specifier of importSpecifiers(source)) {
        const basename =
          specifier
            .split('/')
            .at(-1)
            ?.replace(/\.tsx?$/, '') ?? specifier
        if (basename === 'guards' || specifier.includes('data/caller')) {
          violations.push(`${relative(ROOT, file)} imports '${specifier}'`)
        }
      }
      const code = stripSource(source, false)
      for (const rule of HOOK_RPC_RULES) {
        const match = rule.pattern.exec(code)
        if (match !== null) {
          violations.push(`${relative(ROOT, file)} calls '${match[0]}' (${rule.label})`)
        }
      }
    }
    // No panel module may import the removed hook-side guards module.
    for (const file of await listTypeScriptFiles(PANEL_DIR)) {
      const source = await readFile(file, 'utf8')
      for (const specifier of importSpecifiers(source)) {
        const basename =
          specifier
            .split('/')
            .at(-1)
            ?.replace(/\.tsx?$/, '') ?? specifier
        if (basename === 'guards') {
          violations.push(`${relative(ROOT, file)} imports '${specifier}'`)
        }
      }
    }
    assert.deepEqual(violations, [])
  })

  it('keeps the removed write adapter and busy/confirm ref mirrors out of panel source', async () => {
    for (const file of REMOVED_COMMAND_ADAPTERS) {
      const exists = await access(resolve(ROOT, file)).then(
        () => true,
        () => false,
      )
      assert.equal(exists, false, `${file} must not exist`)
    }
    const files = await listTypeScriptFiles(PANEL_DIR)
    assert.ok(files.length > 0, 'expected panel source files')
    const violations: string[] = []
    for (const file of files) {
      const source = await readFile(file, 'utf8')
      const code = stripSource(source, false)
      for (const rule of REMOVED_WRITE_ADAPTER_PATTERNS) {
        if (rule.pattern.test(code)) {
          violations.push(`${relative(ROOT, file)} contains ${rule.label}`)
        }
      }
    }
    assert.deepEqual(violations, [])
  })
})
