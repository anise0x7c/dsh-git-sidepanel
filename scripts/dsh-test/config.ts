/**
 * Resolve and validate the dedicated environment for real-DSH tests.
 *
 * Real-DSH tests must never touch the daily DSH installation, the daily data
 * directory or the running desktop instance. Two variables name a dedicated
 * read-only copy of a DSH 0.3.x installation and a dedicated data root; every
 * derived path is validated before any test process starts. Missing or unsafe
 * configuration fails with instructions instead of falling back silently.
 */
import { spawnSync } from 'node:child_process'
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))

/** Repository root containing the plugin under test. */
export const WORKSPACE_ROOT = path.resolve(SCRIPT_DIR, '..', '..')

const DSH_PACKAGE = '@deepseek-ai/dsh'
const DSH_CLI_RELATIVE = path.join('node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
const DSH_PACKAGE_JSON_RELATIVE = path.join('node_modules', '@deepseek-ai', 'dsh', 'package.json')

/** Error raised when the dedicated test environment is missing or unsafe. */
export class DshTestConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DshTestConfigError'
  }
}

interface ParsedVersion {
  readonly major: number
  readonly minor: number
  readonly patch: number
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function parseVersion(text: string): ParsedVersion | undefined {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+][0-9A-Za-z.-]+)?$/.exec(text.trim())
  if (match === null) return undefined
  return {
    major: Number(match[1] ?? 0),
    minor: Number(match[2] ?? 0),
    patch: Number(match[3] ?? 0),
  }
}

function compareVersions(left: ParsedVersion, right: ParsedVersion): number {
  if (left.major !== right.major) return left.major - right.major
  if (left.minor !== right.minor) return left.minor - right.minor
  return left.patch - right.patch
}

function satisfiesComparator(
  actual: ParsedVersion,
  operator: string,
  wanted: ParsedVersion,
): boolean {
  const difference = compareVersions(actual, wanted)
  switch (operator) {
    case '>=':
      return difference >= 0
    case '<=':
      return difference <= 0
    case '>':
      return difference > 0
    case '<':
      return difference < 0
    default:
      return difference === 0
  }
}

function nodeSatisfies(version: string, range: string): boolean {
  const actual = parseVersion(version)
  if (actual === undefined) return false
  const comparators = range.trim().split(/\s+/).filter(Boolean)
  if (comparators.length === 0) return false
  for (const comparator of comparators) {
    const match = /^(>=|<=|>|<|=)?\s*v?(\d+)\.(\d+)\.(\d+)(?:[-+][0-9A-Za-z.-]+)?$/.exec(comparator)
    if (match === null) {
      throw new DshTestConfigError(
        `Unsupported engines.node comparator ${JSON.stringify(comparator)} in package.json range ${JSON.stringify(range)}.`,
      )
    }
    const operator = match[1] ?? '='
    const wanted: ParsedVersion = {
      major: Number(match[2] ?? 0),
      minor: Number(match[3] ?? 0),
      patch: Number(match[4] ?? 0),
    }
    if (!satisfiesComparator(actual, operator, wanted)) return false
  }
  return true
}

function normalizedForCompare(value: string): string {
  return process.platform === 'win32' ? value.toLowerCase() : value
}

/**
 * Resolve a path to its real location while tolerating missing trailing
 * segments, so a not-yet-created test home still resolves symlinked ancestors.
 * @param target - path to resolve.
 * @returns canonical path with any missing segments reattached.
 */
export function resolveRealPath(target: string): string {
  const resolved = path.resolve(target)
  const missing: string[] = []
  let current = resolved
  for (;;) {
    try {
      const real = realpathSync(current)
      return missing.length === 0 ? real : path.join(real, ...missing.reverse())
    } catch {
      const parent = path.dirname(current)
      if (parent === current) return resolved
      missing.push(path.basename(current))
      current = parent
    }
  }
}

/**
 * Whether `child` is `parent` itself or lies below it.
 * @param parent - candidate ancestor.
 * @param child - candidate descendant.
 * @returns true when the child is within the parent.
 */
export function isPathWithin(parent: string, child: string): boolean {
  const relative = path.relative(normalizedForCompare(parent), normalizedForCompare(child))
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

/**
 * Whether two paths resolve to the same real location.
 * @param left - first path.
 * @param right - second path.
 * @returns true when both resolve to the same location.
 */
export function isSamePath(left: string, right: string): boolean {
  return (
    normalizedForCompare(resolveRealPath(left)) === normalizedForCompare(resolveRealPath(right))
  )
}

/**
 * CLI entry path of a DSH installation root.
 * @param installDir - directory containing node_modules/@deepseek-ai/dsh.
 * @returns absolute path to the CLI entry.
 */
export function dshCliPath(installDir: string): string {
  return path.join(installDir, DSH_CLI_RELATIVE)
}

/**
 * Read the installed DSH version from its package manifest.
 * @param installDir - DSH installation root.
 * @returns the package version string.
 */
export function readDshVersion(installDir: string): string {
  const manifestPath = path.join(installDir, DSH_PACKAGE_JSON_RELATIVE)
  let raw: string
  try {
    raw = readFileSync(manifestPath, 'utf8')
  } catch {
    throw new DshTestConfigError(`Not a DSH installation: missing ${manifestPath}.`)
  }
  let manifest: unknown
  try {
    manifest = JSON.parse(raw)
  } catch {
    throw new DshTestConfigError(`Invalid JSON in ${manifestPath}.`)
  }
  if (typeof manifest !== 'object' || manifest === null) {
    throw new DshTestConfigError(`${manifestPath} does not describe ${DSH_PACKAGE}.`)
  }
  const record = manifest as { name?: unknown; version?: unknown }
  if (record.name !== DSH_PACKAGE) {
    throw new DshTestConfigError(`${manifestPath} does not describe ${DSH_PACKAGE}.`)
  }
  if (typeof record.version !== 'string' || record.version.trim() === '') {
    throw new DshTestConfigError(`${manifestPath} has no version.`)
  }
  return record.version.trim()
}

/**
 * Reject DSH versions outside the supported 0.3.x line.
 * @param version - installed DSH version.
 * @param context - human-readable source named in the error.
 */
export function assertSupportedDshVersion(version: string, context = 'DSH installation'): void {
  const parsed = parseVersion(version)
  if (parsed === undefined || parsed.major !== 0 || parsed.minor !== 3) {
    throw new DshTestConfigError(
      `${context} has version ${version}; this test suite requires DSH 0.3.x (the 0.2 line is no longer supported). ` +
        'Provision a dedicated 0.3.x copy with `node --import tsx scripts/dsh-test/provision.ts --bootstrap-from <dsh install root>`.',
    )
  }
}

function isDshInstallRoot(directory: string): boolean {
  return (
    existsSync(dshCliPath(directory)) && existsSync(path.join(directory, DSH_PACKAGE_JSON_RELATIVE))
  )
}

function installRootForPackageDir(directory: string): string | undefined {
  const parent = path.dirname(directory)
  const grandParent = path.dirname(parent)
  const greatGrandParent = path.dirname(grandParent)
  if (
    path.basename(directory) === 'dsh' &&
    path.basename(parent) === '@deepseek-ai' &&
    path.basename(grandParent) === 'node_modules' &&
    isDshInstallRoot(greatGrandParent)
  ) {
    return greatGrandParent
  }
  return undefined
}

/**
 * Daily data roots the test suite must never write to.
 * @param env - environment to inspect.
 * @returns absolute candidate daily data roots.
 */
export function dailyHomeRoots(env: NodeJS.ProcessEnv = process.env): string[] {
  const roots = new Set<string>([path.resolve(homedir(), '.dsh')])
  if (env.DSH_HOME !== undefined && env.DSH_HOME.trim() !== '') {
    roots.add(path.resolve(env.DSH_HOME))
  }
  return [...roots]
}

/**
 * Daily installation roots the test suite must not use as its install.
 * The candidates come from the DSH environment and the desktop runtime path;
 * nothing here is used as a default test install.
 * @param env - environment to inspect.
 * @returns absolute candidate daily installation roots.
 */
export function dailyInstallRoots(env: NodeJS.ProcessEnv = process.env): string[] {
  const roots = new Set<string>()
  if (env.DSH_ROOT !== undefined && env.DSH_ROOT.trim() !== '') {
    roots.add(path.resolve(env.DSH_ROOT))
  }
  if (env.DSH_INSTALL_DIR !== undefined && env.DSH_INSTALL_DIR.trim() !== '') {
    const directory = path.resolve(env.DSH_INSTALL_DIR)
    if (isDshInstallRoot(directory)) roots.add(directory)
    const derived = installRootForPackageDir(directory)
    if (derived !== undefined) roots.add(derived)
  }
  if (env.DSH_NODE_EXECUTABLE !== undefined && env.DSH_NODE_EXECUTABLE.trim() !== '') {
    let current = path.dirname(path.resolve(env.DSH_NODE_EXECUTABLE))
    for (;;) {
      for (const candidate of [
        path.join(current, 'resources', 'app', 'dsh'),
        path.join(current, 'app', 'dsh'),
      ]) {
        if (isDshInstallRoot(candidate)) roots.add(candidate)
      }
      const parent = path.dirname(current)
      if (parent === current) break
      current = parent
    }
  }
  return [...roots]
}

function isExecutableFile(candidate: string): boolean {
  try {
    const stat = statSync(candidate)
    if (!stat.isFile()) return false
    if (process.platform !== 'win32') accessSync(candidate, constants.X_OK)
    return true
  } catch {
    return false
  }
}

function findOnPath(command: string, env: NodeJS.ProcessEnv): string | undefined {
  const pathValue = env.PATH ?? env.Path ?? ''
  const extensions =
    process.platform === 'win32'
      ? (env.PATHEXT ?? '.EXE;.CMD;.BAT;.COM').split(';').filter(Boolean)
      : ['']
  for (const rawDirectory of pathValue.split(path.delimiter)) {
    const directory = rawDirectory.replace(/^"|"$/g, '')
    if (directory === '') continue
    for (const extension of extensions) {
      const name = process.platform === 'win32' ? `${command}${extension.toLowerCase()}` : command
      const candidate = path.join(directory, name)
      if (isExecutableFile(candidate)) return candidate
    }
  }
  return undefined
}

function resolveNodeExecutable(env: NodeJS.ProcessEnv, engineRange: string): string {
  const testNode = env.DSH_TEST_NODE?.trim()
  const runtimeNode = env.DSH_NODE_EXECUTABLE?.trim()
  const configured = testNode !== undefined && testNode !== '' ? testNode : runtimeNode
  if (configured !== undefined && configured !== '') {
    const variable =
      testNode !== undefined && testNode !== '' ? 'DSH_TEST_NODE' : 'DSH_NODE_EXECUTABLE'
    const direct = path.resolve(configured)
    if (isExecutableFile(direct)) return direct
    if (!configured.includes('/') && !configured.includes('\\')) {
      const found = findOnPath(configured, env)
      if (found !== undefined) return path.resolve(found)
    }
    throw new DshTestConfigError(
      `${variable} points at ${configured}, which is not an executable Node binary. ` +
        `Set ${variable} to a Node satisfying ${engineRange}, or unset it to use PATH.`,
    )
  }
  const found = findOnPath('node', env)
  if (found === undefined) {
    throw new DshTestConfigError(
      `Could not find \`node\` on PATH. Set DSH_TEST_NODE (or DSH_NODE_EXECUTABLE) to a Node satisfying ${engineRange}.`,
    )
  }
  return path.resolve(found)
}

function readEnginesNode(): string {
  const manifestPath = path.join(WORKSPACE_ROOT, 'package.json')
  let manifest: unknown
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  } catch (error) {
    throw new DshTestConfigError(
      `Could not read ${manifestPath} to determine engines.node: ${errorMessage(error)}`,
    )
  }
  const range = (manifest as { engines?: { node?: unknown } }).engines?.node
  if (typeof range !== 'string' || range.trim() === '') {
    throw new DshTestConfigError(`package.json has no engines.node range at ${manifestPath}.`)
  }
  return range.trim()
}

function readNodeVersion(node: string, env: NodeJS.ProcessEnv): string {
  const result = spawnSync(node, ['--version'], {
    encoding: 'utf8',
    env: { ...env },
    windowsHide: true,
  })
  if (result.error !== undefined) {
    throw new DshTestConfigError(`Could not execute Node at ${node}: ${result.error.message}`)
  }
  if (result.status !== 0) {
    throw new DshTestConfigError(
      `Node at ${node} exited with code ${result.status ?? 'unknown'}: ${(result.stderr ?? '').trim()}`,
    )
  }
  const version = (result.stdout ?? '').trim().replace(/^v/, '')
  if (parseVersion(version) === undefined) {
    throw new DshTestConfigError(
      `Node at ${node} reported an unrecognized version: ${JSON.stringify(result.stdout)}`,
    )
  }
  return version
}

/** Options accepted while resolving the dedicated test environment. */
export interface ResolveDshTestConfigOptions {
  /** Environment to read; defaults to process.env. */
  readonly env?: NodeJS.ProcessEnv
  /** Create DSH_TEST_HOME when it does not exist (default true). */
  readonly createHome?: boolean
}

/** Validated paths and runtimes for one real-DSH test run. */
export interface DshTestConfig {
  /** Repository root containing the plugin under test. */
  readonly workspaceRoot: string
  /** Dedicated DSH installation root. */
  readonly installDir: string
  /** DSH CLI entry inside the dedicated installation. */
  readonly cliPath: string
  /** Installed DSH version. */
  readonly dshVersion: string
  /** Dedicated test data root. */
  readonly home: string
  /** Node executable used to run the DSH CLI. */
  readonly node: string
  /** Version of the selected Node executable. */
  readonly nodeVersion: string
  /** engines.node range the selected Node must satisfy. */
  readonly nodeEngineRange: string
}

function installEnvHint(): string {
  return [
    'Provision a dedicated read-only copy of a DSH 0.3.x installation, then point the tests at it:',
    '  node --import tsx scripts/dsh-test/provision.ts --bootstrap-from <dsh install root> --install .temp/dsh-test/install',
    '  DSH_TEST_INSTALL_DIR=.temp/dsh-test/install',
    '  DSH_TEST_HOME=.temp/dsh-test/home',
    'Never point DSH_TEST_INSTALL_DIR or DSH_TEST_HOME at the daily DSH installation or data directory.',
  ].join('\n')
}

/**
 * Resolve and validate the dedicated real-DSH test environment.
 * @param options - environment and directory-creation options.
 * @returns validated configuration.
 * @throws DshTestConfigError when a required variable is missing or points at the daily instance.
 */
export function resolveDshTestConfig(options: ResolveDshTestConfigOptions = {}): DshTestConfig {
  const env = options.env ?? process.env
  const installRaw = env.DSH_TEST_INSTALL_DIR?.trim()
  if (installRaw === undefined || installRaw === '') {
    throw new DshTestConfigError(`DSH_TEST_INSTALL_DIR is not set.\n${installEnvHint()}`)
  }
  const installDir = path.resolve(installRaw)
  let installStat: ReturnType<typeof statSync>
  try {
    installStat = statSync(installDir)
  } catch {
    throw new DshTestConfigError(
      `DSH_TEST_INSTALL_DIR does not exist: ${installDir}.\n${installEnvHint()}`,
    )
  }
  if (!installStat.isDirectory()) {
    throw new DshTestConfigError(
      `DSH_TEST_INSTALL_DIR is not a directory: ${installDir}.\n${installEnvHint()}`,
    )
  }
  const cliPath = dshCliPath(installDir)
  if (!existsSync(cliPath)) {
    throw new DshTestConfigError(
      `DSH_TEST_INSTALL_DIR is not a DSH installation root: missing ${cliPath}.\n${installEnvHint()}`,
    )
  }
  const realInstall = resolveRealPath(installDir)
  for (const daily of dailyInstallRoots(env)) {
    if (!existsSync(daily)) continue
    const realDaily = resolveRealPath(daily)
    if (isPathWithin(realDaily, realInstall)) {
      throw new DshTestConfigError(
        `DSH_TEST_INSTALL_DIR (${realInstall}) resolves inside the daily DSH installation (${realDaily}).\n` +
          `Copy it read-only into a dedicated directory first:\n` +
          `  node --import tsx scripts/dsh-test/provision.ts --bootstrap-from ${realDaily} --install .temp/dsh-test/install\n` +
          `Then point DSH_TEST_INSTALL_DIR at the copy instead of the daily installation.`,
      )
    }
  }
  const dshVersion = readDshVersion(installDir)
  assertSupportedDshVersion(dshVersion, `DSH installation at ${realInstall}`)

  const homeRaw = env.DSH_TEST_HOME?.trim()
  if (homeRaw === undefined || homeRaw === '') {
    throw new DshTestConfigError(
      [
        'DSH_TEST_HOME is not set.',
        'Set it to a dedicated data directory outside the daily DSH home, for example:',
        '  DSH_TEST_HOME=.temp/dsh-test/home',
        'The test instance writes profiles, sessions, storages and credentials only below this directory.',
      ].join('\n'),
    )
  }
  const home = path.resolve(homeRaw)
  const realHome = resolveRealPath(home)
  for (const daily of dailyHomeRoots(env)) {
    const realDaily = resolveRealPath(daily)
    if (isPathWithin(realDaily, realHome)) {
      throw new DshTestConfigError(
        `DSH_TEST_HOME (${realHome}) must not be the daily DSH home (${realDaily}) or inside it.\n` +
          'Choose a dedicated directory such as .temp/dsh-test/home; the test suite never writes to the daily instance.',
      )
    }
  }
  if (isPathWithin(realInstall, realHome)) {
    throw new DshTestConfigError(
      `DSH_TEST_HOME (${realHome}) must not be inside DSH_TEST_INSTALL_DIR (${realInstall}). ` +
        'Keep test data separate from the read-only installation copy.',
    )
  }
  if (options.createHome !== false) {
    try {
      mkdirSync(home, { recursive: true, mode: 0o700 })
    } catch (error) {
      throw new DshTestConfigError(`Cannot create DSH_TEST_HOME at ${home}: ${errorMessage(error)}`)
    }
  }

  const nodeEngineRange = readEnginesNode()
  const node = resolveNodeExecutable(env, nodeEngineRange)
  const nodeVersion = readNodeVersion(node, env)
  if (!nodeSatisfies(nodeVersion, nodeEngineRange)) {
    throw new DshTestConfigError(
      `Node ${nodeVersion} at ${node} does not satisfy the repository engines.node range ${nodeEngineRange}. ` +
        'Set DSH_TEST_NODE or DSH_NODE_EXECUTABLE to a compatible Node.',
    )
  }
  return {
    workspaceRoot: WORKSPACE_ROOT,
    installDir,
    cliPath,
    dshVersion,
    home,
    node,
    nodeVersion,
    nodeEngineRange,
  }
}
