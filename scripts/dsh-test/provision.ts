/**
 * Provision a dedicated, read-only copy of a DSH installation for real-DSH
 * tests. The source installation is only read; every write happens in the
 * dedicated destination directory. The copy records its source and version in
 * `install.json` so the dedicated environment can be audited.
 *
 * CLI:
 *   node --import tsx scripts/dsh-test/provision.ts --bootstrap-from <dsh install root> \
 *     [--install <dir>] [--home <dir>] [--force]
 */

import { existsSync } from 'node:fs'
import { cp, mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  assertSupportedDshVersion,
  DshTestConfigError,
  dailyHomeRoots,
  dailyInstallRoots,
  dshCliPath,
  isPathWithin,
  isSamePath,
  readDshVersion,
  resolveRealPath,
} from './config.ts'

/** Metadata written beside a provisioned installation copy. */
export interface ProvisionedInstallManifest {
  /** Manifest format version. */
  readonly format: 1
  /** DSH package the copy contains. */
  readonly package: string
  /** Installed DSH version. */
  readonly version: string
  /** Canonical source path the copy was made from. */
  readonly source: string
  /** ISO-8601 time the copy was made. */
  readonly provisionedAt: string
}

/** Result of provisioning one dedicated installation copy. */
export interface ProvisionedInstall {
  /** Canonical source path (read only). */
  readonly source: string
  /** Destination installation root. */
  readonly installDir: string
  /** Installed DSH version. */
  readonly version: string
  /** Path of the recorded `install.json`. */
  readonly manifestPath: string
}

/** Options for copying an existing installation into a dedicated directory. */
export interface ProvisionInstallOptions {
  /** Existing DSH installation root to read from. */
  readonly from: string
  /** Dedicated destination directory. */
  readonly installDir: string
  /** Replace an existing provisioned copy at the destination. */
  readonly force?: boolean
  /** Environment used for daily-path safety checks. */
  readonly env?: NodeJS.ProcessEnv
}

/** Options for the `--bootstrap-from` convenience wrapper. */
export interface BootstrapOptions {
  /** Explicit destination; defaults to `<DSH_TEST_HOME>/../install`. */
  readonly installDir?: string
  /** Dedicated data root used to derive the default destination. */
  readonly home?: string
  /** Replace an existing provisioned copy at the destination. */
  readonly force?: boolean
  /** Environment used for defaults and daily-path safety checks. */
  readonly env?: NodeJS.ProcessEnv
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function defaultInstallDir(home: string | undefined): string {
  if (home === undefined || home.trim() === '') {
    throw new DshTestConfigError(
      'Cannot derive a default installation directory without DSH_TEST_HOME. ' +
        'Pass --install <dir> or set DSH_TEST_HOME to a dedicated data directory.',
    )
  }
  return path.resolve(home, '..', 'install')
}

function looksLikeDshInstall(directory: string): boolean {
  return existsSync(path.join(directory, 'install.json')) || existsSync(dshCliPath(directory))
}

function assertSafeDestination(destination: string, source: string, env: NodeJS.ProcessEnv): void {
  const realDest = resolveRealPath(destination)
  const realSource = resolveRealPath(source)
  if (isSamePath(realDest, path.parse(realDest).root) || isSamePath(realDest, homedir())) {
    throw new DshTestConfigError(
      `Refusing to provision into ${realDest}: choose a dedicated directory.`,
    )
  }
  if (isPathWithin(realSource, realDest)) {
    throw new DshTestConfigError(
      `Refusing to provision into ${realDest}: the destination is the source installation or lies inside it. ` +
        'Choose a directory outside the source installation.',
    )
  }
  if (isPathWithin(realDest, realSource)) {
    throw new DshTestConfigError(
      `Refusing to provision into ${realDest}: it contains the source installation ${realSource}. ` +
        'Choose a separate directory.',
    )
  }
  for (const dailyHome of dailyHomeRoots(env)) {
    const realDailyHome = resolveRealPath(dailyHome)
    if (isPathWithin(realDailyHome, realDest) || isPathWithin(realDest, realDailyHome)) {
      throw new DshTestConfigError(
        `Refusing to provision into ${realDest}: it overlaps the daily DSH home ${realDailyHome}. ` +
          'Choose a dedicated directory such as .temp/dsh-test/install.',
      )
    }
  }
  for (const dailyInstall of dailyInstallRoots(env)) {
    if (!existsSync(dailyInstall)) continue
    const realDailyInstall = resolveRealPath(dailyInstall)
    if (isPathWithin(realDailyInstall, realDest) || isPathWithin(realDest, realDailyInstall)) {
      throw new DshTestConfigError(
        `Refusing to provision into ${realDest}: it overlaps the daily DSH installation ${realDailyInstall}. ` +
          'Choose a separate directory.',
      )
    }
  }
}

/**
 * Copy one DSH installation root into a dedicated directory.
 * @param options - source, destination and safety options.
 * @returns provisioned copy metadata.
 */
export async function provisionInstall(
  options: ProvisionInstallOptions,
): Promise<ProvisionedInstall> {
  const env = options.env ?? process.env
  const requestedSource = path.resolve(options.from)
  let sourceStat: Awaited<ReturnType<typeof stat>>
  try {
    sourceStat = await stat(requestedSource)
  } catch {
    throw new DshTestConfigError(`Source DSH installation does not exist: ${requestedSource}`)
  }
  if (!sourceStat.isDirectory()) {
    throw new DshTestConfigError(`Source DSH installation is not a directory: ${requestedSource}`)
  }
  const source = resolveRealPath(requestedSource)
  const cliPath = dshCliPath(source)
  if (!existsSync(cliPath)) {
    throw new DshTestConfigError(
      `Source is not a DSH installation root (missing ${cliPath}). ` +
        'Pass the directory that contains node_modules/@deepseek-ai/dsh.',
    )
  }
  const version = readDshVersion(source)
  assertSupportedDshVersion(version, `Source DSH installation at ${source}`)

  const installDir = path.resolve(options.installDir)
  const realDestination = resolveRealPath(installDir)
  assertSafeDestination(realDestination, source, env)

  let destinationExists = false
  try {
    const destinationStat = await stat(installDir)
    if (!destinationStat.isDirectory()) {
      throw new DshTestConfigError(`Destination exists and is not a directory: ${installDir}`)
    }
    destinationExists = true
  } catch (error) {
    if (error instanceof DshTestConfigError) throw error
    const code = (error as NodeJS.ErrnoException).code
    if (code !== 'ENOENT') {
      throw new DshTestConfigError(
        `Cannot inspect destination ${installDir}: ${errorMessage(error)}`,
      )
    }
  }
  if (destinationExists) {
    const entries = await readdir(installDir)
    if (entries.length > 0) {
      if (options.force !== true) {
        throw new DshTestConfigError(
          `Destination ${installDir} already exists and is not empty. ` +
            'Pass --force to replace an existing provisioned copy.',
        )
      }
      if (!looksLikeDshInstall(installDir)) {
        throw new DshTestConfigError(
          `Refusing to remove ${installDir}: it does not look like a provisioned DSH installation. ` +
            'Remove it manually if it is no longer needed.',
        )
      }
      await rm(installDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    }
  }

  await mkdir(installDir, { recursive: true })
  // The source is only read. Symlinks are dereferenced so the copy is portable
  // to Windows, where creating symlinks may require elevated privileges.
  await cp(source, installDir, {
    recursive: true,
    dereference: true,
    force: true,
    errorOnExist: false,
    preserveTimestamps: true,
  })
  const copiedVersion = readDshVersion(installDir)
  if (copiedVersion !== version) {
    throw new DshTestConfigError(
      `Copied DSH version ${copiedVersion} does not match the source version ${version}.`,
    )
  }
  const manifestPath = path.join(installDir, 'install.json')
  const manifest: ProvisionedInstallManifest = {
    format: 1,
    package: '@deepseek-ai/dsh',
    version,
    source,
    provisionedAt: new Date().toISOString(),
  }
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  return { source, installDir, version, manifestPath }
}

/**
 * Copy a DSH installation root to a dedicated directory, deriving the
 * destination from DSH_TEST_HOME unless an explicit directory is supplied.
 * @param source - existing DSH installation root to read from.
 * @param options - destination, home and safety options.
 * @returns provisioned copy metadata.
 */
export async function bootstrapFrom(
  source: string,
  options: BootstrapOptions = {},
): Promise<ProvisionedInstall> {
  const env = options.env ?? process.env
  const home = options.home ?? env.DSH_TEST_HOME
  const installDir = options.installDir ?? defaultInstallDir(home)
  return provisionInstall({
    from: source,
    installDir,
    ...(options.force === undefined ? {} : { force: options.force }),
    env,
  })
}

const USAGE = `Usage:
  node --import tsx scripts/dsh-test/provision.ts --bootstrap-from <dsh install root> \\
    [--install <dir>] [--home <dir>] [--force]

Copies a DSH 0.3.x installation read-only into a dedicated directory.
The default destination is <DSH_TEST_HOME>/../install; --home sets the
DSH_TEST_HOME used for that default. The source directory is never modified.`

interface CliArguments {
  readonly from?: string
  readonly install?: string
  readonly home?: string
  readonly force: boolean
  readonly help: boolean
}

function parseArguments(argv: string[]): CliArguments {
  let from: string | undefined
  let install: string | undefined
  let home: string | undefined
  let force = false
  let help = false
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index] ?? ''
    const [flag, inlineValue] = argument.includes('=')
      ? [argument.slice(0, argument.indexOf('=')), argument.slice(argument.indexOf('=') + 1)]
      : [argument, undefined]
    const takeValue = (): string => {
      if (inlineValue !== undefined) {
        if (inlineValue === '') throw new DshTestConfigError(`${flag} requires a value.`)
        return inlineValue
      }
      const next = argv[index + 1]
      if (next === undefined || next.startsWith('--')) {
        throw new DshTestConfigError(`${flag} requires a value.`)
      }
      index += 1
      return next
    }
    switch (flag) {
      case '--bootstrap-from':
        from = takeValue()
        break
      case '--install':
        install = takeValue()
        break
      case '--home':
        home = takeValue()
        break
      case '--force':
        force = true
        break
      case '--help':
      case '-h':
        help = true
        break
      default:
        throw new DshTestConfigError(`Unknown argument: ${argument}\n\n${USAGE}`)
    }
  }
  return {
    ...(from === undefined ? {} : { from }),
    ...(install === undefined ? {} : { install }),
    ...(home === undefined ? {} : { home }),
    force,
    help,
  }
}

async function main(argv: string[]): Promise<number> {
  let args: CliArguments
  try {
    args = parseArguments(argv)
  } catch (error) {
    console.error(errorMessage(error))
    return 1
  }
  if (args.help) {
    console.log(USAGE)
    return 0
  }
  if (args.from === undefined) {
    console.error(`--bootstrap-from <dsh install root> is required.\n\n${USAGE}`)
    return 1
  }
  try {
    const result = await bootstrapFrom(args.from, {
      ...(args.install === undefined ? {} : { installDir: args.install }),
      ...(args.home === undefined ? {} : { home: args.home }),
      ...(args.force ? { force: true } : {}),
    })
    const home = args.home ?? process.env.DSH_TEST_HOME
    console.log(`Provisioned DSH ${result.version} into ${result.installDir}`)
    console.log(`Source (read-only): ${result.source}`)
    console.log('Set these environment variables for the real-DSH tests:')
    console.log(`  DSH_TEST_INSTALL_DIR=${result.installDir}`)
    if (home !== undefined && home.trim() !== '') {
      console.log(`  DSH_TEST_HOME=${path.resolve(home)}`)
    } else {
      console.log('  DSH_TEST_HOME=<dedicated data directory, e.g. .temp/dsh-test/home>')
    }
    return 0
  } catch (error) {
    console.error(errorMessage(error))
    return 1
  }
}

function isMainModule(): boolean {
  const entry = process.argv[1]
  if (entry === undefined) return false
  return path.resolve(entry) === path.resolve(fileURLToPath(import.meta.url))
}

if (isMainModule()) {
  process.exitCode = await main(process.argv.slice(2))
}
