#!/usr/bin/env node
/**
 * Compose the GitHub Release notes for a version tag.
 *
 * The body is the tag's `## X.Y.Z` section from `docs/CHANGELOG.md` plus the install
 * copy every release repeats, so the release page, the changelog and the
 * published package cannot disagree. The tag must name the version in
 * `package.json`; a mismatch stops the release before the page is created.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** What a release tag says about the version it names. */
export interface ReleaseTarget {
  /** The tag as pushed, including its `v` prefix. */
  tag: string
  /** The npm version, without the prefix. */
  version: string
  /** A stable release moves `latest`; a preview is published under `dev`. */
  distTag: 'latest' | 'dev'
  /** GitHub marks a preview as a pre-release and keeps `latest` alone. */
  prerelease: boolean
}

/** The release body and the values it substitutes. */
export interface ReleaseNotesInput {
  target: ReleaseTarget
  /** The npm package name, as published. */
  packageName: string
  /** The changelog body for the version, without its heading. */
  section: string
  /** The repository's browser URL, without a trailing slash. */
  repository: string
  /** The published `engines.dsh` range. */
  dshRange: string
}

interface PackageManifest {
  name: string
  version: string
  engines: { dsh: string }
  repository: { url: string }
}

const TAG_PATTERN = /^v(\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?)$/

/** Read a `vX.Y.Z` or `vX.Y.Z-dev.N` tag, or fail with the accepted shapes. */
export function parseReleaseTag(tag: string): ReleaseTarget {
  const version = TAG_PATTERN.exec(tag)?.[1]
  if (version === undefined) {
    throw new Error(`release tag ${JSON.stringify(tag)} is not vX.Y.Z or vX.Y.Z-dev.N`)
  }
  const prerelease = version.includes('-')
  return { tag, version, distTag: prerelease ? 'dev' : 'latest', prerelease }
}

/** The changelog body under `## version`, ending at the next `## ` heading. */
export function changelogSection(changelog: string, version: string): string {
  const lines = changelog.split(/\r?\n/)
  const heading = `## ${version}`
  const start = lines.findIndex((line) => line.trimEnd() === heading)
  if (start === -1) {
    const headings = lines
      .filter((line) => line.startsWith('## '))
      .map((line) => line.slice(3).trim())
    throw new Error(`docs/CHANGELOG.md has no ${heading} section; it covers ${headings.join(', ')}`)
  }
  let end = start + 1
  while (end < lines.length && !(lines[end] ?? '').startsWith('## ')) end += 1
  const body = lines
    .slice(start + 1, end)
    .join('\n')
    .trim()
  if (body === '') throw new Error(`docs/CHANGELOG.md's ${heading} section is empty`)
  return body
}

/** Turn a `git+https` repository field into the browser URL. */
export function repositoryWebUrl(repository: string): string {
  return repository
    .replace(/^git\+/, '')
    .replace(/\.git$/, '')
    .replace(/\/+$/, '')
}

/** Build the release body: highlights, install copy, npm and changelog links. */
export function composeReleaseNotes(input: ReleaseNotesInput): string {
  const { target, packageName, section, repository, dshRange } = input
  const lines: string[] = [
    '## Highlights',
    '',
    section,
    '',
    '## Install',
    '',
    'The published npm package includes the built entries and needs no build. A',
    'source checkout does not, so build it first:',
    '',
    '```bash',
    'pnpm install --frozen-lockfile',
    'pnpm build',
    '```',
    '',
    `Install it from the registry with \`${packageName}@${target.version}\`, or add a`,
    'checkout through **Plugins → Add plugin** in DSH (`install_bundle`) after',
    `building it. It needs DSH \`${dshRange}\`.`,
  ]
  if (target.prerelease) {
    lines.push(
      '',
      '**Preview:** published under the `dev` dist-tag, so `latest` keeps pointing',
      'at the newest stable; give the exact version when installing.',
    )
  }
  const npmUrl = `https://www.npmjs.com/package/${packageName}/v/${target.version}`
  lines.push(
    '',
    `**npm package:** [\`${packageName}@${target.version}\`](${npmUrl})`,
    '',
    `**Full changelog:** [CHANGELOG.md](${repository}/blob/${target.tag}/docs/CHANGELOG.md)`,
    '',
  )
  return lines.join('\n')
}

async function main(argv: readonly string[]): Promise<void> {
  const [tag, output] = argv
  if (tag === undefined || argv.length > 2) {
    throw new Error('usage: release-notes.ts <tag> [output.md]')
  }
  const target = parseReleaseTag(tag)
  const manifest: PackageManifest = JSON.parse(
    await readFile(path.join(ROOT, 'package.json'), 'utf8'),
  )
  if (manifest.version !== target.version) {
    throw new Error(`tag ${tag} does not match package.json version ${manifest.version}`)
  }
  const changelog = await readFile(path.join(ROOT, 'docs/CHANGELOG.md'), 'utf8')
  const notes = composeReleaseNotes({
    target,
    packageName: manifest.name,
    section: changelogSection(changelog, target.version),
    repository: repositoryWebUrl(manifest.repository.url),
    dshRange: manifest.engines.dsh,
  })
  if (output === undefined) {
    process.stdout.write(notes)
    return
  }
  const file = path.resolve(output)
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, notes)
  process.stdout.write(`${target.tag}: ${target.version} (${target.distTag}) -> ${file}\n`)
}

const entry = process.argv[1]
if (entry !== undefined && path.resolve(entry) === fileURLToPath(import.meta.url)) {
  try {
    await main(process.argv.slice(2))
  } catch (error) {
    // A release stops on the message, not on a stack trace in the job log.
    process.stderr.write(`release-notes: ${error instanceof Error ? error.message : error}\n`)
    process.exitCode = 1
  }
}
