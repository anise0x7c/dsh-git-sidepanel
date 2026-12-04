import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const manifest: {
  packageManager: string
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  engines: Record<string, string>
  exports: Record<string, string>
  files: string[]
  peerDependencies: Record<string, string>
  scripts: Record<string, string>
} = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const tsconfig: {
  compilerOptions?: Record<string, unknown>
  include?: string[]
} = JSON.parse(await readFile(new URL('../tsconfig.json', import.meta.url), 'utf8'))

test('the typecheck gate keeps the strict rules the tests rely on', () => {
  assert.equal(tsconfig.compilerOptions?.strict, true)
  assert.equal(tsconfig.compilerOptions?.exactOptionalPropertyTypes, true)
  assert.equal(tsconfig.compilerOptions?.noUncheckedIndexedAccess, true)
  const included = tsconfig.include ?? []
  for (const directory of ['src', 'scripts', 'test']) {
    assert.ok(
      included.some((pattern) => pattern.startsWith(`${directory}/`)),
      `tsconfig.json must typecheck ${directory}`,
    )
  }
})

test('the maintenance gate checks without rebuilding or rewriting sources', () => {
  assert.match(manifest.packageManager, /^pnpm@\d+\.\d+\.\d+$/)
  assert.equal(
    manifest.scripts.check,
    'pnpm typecheck && pnpm lint && pnpm test:run && pnpm check:build',
  )
  const testRun = manifest.scripts['test:run']
  assert.ok(testRun !== undefined, 'the maintenance gate defines test:run')
  assert.doesNotMatch(testRun, /(?:^|&&\s*)pnpm build/)
  const checkBuild = manifest.scripts['check:build']
  assert.ok(checkBuild !== undefined, 'the maintenance gate defines check:build')
  assert.match(checkBuild, /--check/)
  assert.equal(manifest.scripts.precheck, undefined)
  assert.equal(manifest.scripts['pretest:run'], undefined)
  assert.deepEqual(manifest.dependencies ?? {}, {})
})

test('the published DSH range admits the stable 0.2.2 line and matches the READMEs', async () => {
  // The lower bound is a decision, not a detail: 0.2.2-rc.5 is the stable line
  // users run, and its Host ignores the routes' `auth` field. Tighten it only
  // together with the compatibility statement in the changelog and guides.
  assert.equal(manifest.engines.dsh, '>=0.2.2-rc.5 <0.3.0-0')
  assert.equal(
    manifest.peerDependencies['@deepseek-ai/dsh-client-ui-primitives'],
    manifest.engines.dsh,
  )
  for (const name of ['README.md', 'README.zh.md']) {
    const text = await readFile(path.join(root, name), 'utf8')
    assert.ok(text.includes(manifest.engines.dsh), `${name} must state the engines.dsh range`)
  }
})

test('the react peer admits both Host lines and the types follow the newer one', () => {
  // A 0.2.2 Host puts React 18.3 in the module table and a 0.2.3 Host puts
  // React 19.3. The bundle bundles neither copy, so one source must serve
  // both; compile against the newer line so a React 19-only API cannot slip in.
  assert.equal(manifest.peerDependencies.react, '^18.2.0 || ^19.3.1')
  assert.match(manifest.devDependencies?.['@types/react'] ?? '', /^~19\.3/)
})

test('the declared Node range covers every supported Host and the CI matrix', async () => {
  // The Host supplies the runtime, so this floor is the older supported Host's
  // Node, not a development preference: the 0.2.2 line ships Node 24.21.0 and
  // the 0.2.3 line 24.22.3, which also admits Node 26.13.1 or newer. No
  // supported Host runs Node 22, so CI must not spend a job there.
  assert.equal(manifest.engines.node, '>=24.21.0')
  const workflow = await readFile(path.join(root, '.github/workflows/check.yml'), 'utf8')
  assert.match(workflow, /node: \[24, 26\]/)
  for (const name of ['README.md', 'README.zh.md']) {
    const text = await readFile(path.join(root, name), 'utf8')
    assert.ok(text.includes('24.21'), `${name} must state the runtime Node floor`)
  }
})

test('all authored executable source, test and script files are TypeScript', async () => {
  async function verify(directory: string): Promise<void> {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name)
      if (entry.isDirectory()) await verify(file)
      else assert.doesNotMatch(file, /\.(?:[cm]?js|jsx)$/, `unmigrated authored code: ${file}`)
    }
  }
  for (const directory of ['src', 'scripts', 'test']) await verify(path.join(root, directory))
})

test('both generated maps contain TypeScript sources and no bundled dependencies', async () => {
  for (const name of ['index.js', 'client.js']) {
    assert.ok(manifest.files.includes(name))
    assert.ok(manifest.files.includes(`${name}.map`))
    const artifact = await readFile(path.join(root, name), 'utf8')
    const map: { sources: string[]; sourcesContent: string[] } = JSON.parse(
      await readFile(path.join(root, `${name}.map`), 'utf8'),
    )
    assert.match(artifact, /generated by scripts\/build\.ts/)
    assert.ok(map.sources.some((source) => source.endsWith('.ts')))
    assert.ok(map.sources.every((source) => !source.includes('node_modules')))
    assert.equal(map.sourcesContent.length, map.sources.length)
    assert.ok(
      map.sourcesContent.every((content) => typeof content === 'string' && content.length > 0),
    )
  }
  assert.equal(manifest.exports['.'], './index.js')
  assert.equal(manifest.exports['./client'], './client.js')
  // The maps carry the sources, so the package ships no duplicate source tree.
  assert.ok(!manifest.files.includes('src'))
})

test('generated artifacts ship in the package but stay out of the source repository', async () => {
  const ignore = (await readFile(path.join(root, '.gitignore'), 'utf8')).split(/\r?\n/)
  for (const name of ['index.js', 'index.js.map', 'client.js', 'client.js.map']) {
    assert.ok(manifest.files.includes(name), `the published package includes ${name}`)
    assert.ok(ignore.includes(`/${name}`), `.gitignore must ignore generated ${name}`)
  }
  const workflow = await readFile(path.join(root, '.github/workflows/check.yml'), 'utf8')
  assert.match(
    workflow,
    /- run: pnpm build\s*\n\s*- run: pnpm check/,
    'CI builds the ignored artifacts before the read-only gate',
  )
})

test('the distributed Host entry loads and disposes without a compiler or node_modules', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'dsh-git-sidepanel-artifact-'))
  try {
    await cp(path.join(root, 'index.js'), path.join(directory, 'index.js'))
    await writeFile(path.join(directory, 'package.json'), '{"type":"module"}\n')
    const program = `
      import assert from 'node:assert/strict'
      import { inject, apply } from './index.js'
      assert.deepEqual(inject, ['webServer'])
      const routes = new Map()
      const cleanup = apply({
        effect: (setup) => setup(),
        webServer: { register: (route) => {
          routes.set(route.path, route)
          return () => routes.delete(route.path)
        } },
        get: () => undefined,
      })
      assert.equal(routes.size, 2)
      assert.ok(routes.has('/api/dsh-git-sidepanel/rpc'))
      assert.ok(routes.has('/api/dsh-git-sidepanel/health'))
      assert.equal(routes.get('/api/dsh-git-sidepanel/rpc').auth, 'required')
      assert.equal(routes.get('/api/dsh-git-sidepanel/health').auth, 'required')
      cleanup()
      assert.equal(routes.size, 0)
    `
    execFileSync(process.execPath, ['--input-type=module', '--eval', program], {
      cwd: directory,
      env: { ...process.env, NODE_OPTIONS: '', NODE_PATH: '' },
      stdio: 'pipe',
    })
  } finally {
    // Only this exact mkdtemp-owned directory is eligible for cleanup.
    assert.equal(path.dirname(directory), tmpdir())
    assert.ok(path.basename(directory).startsWith('dsh-git-sidepanel-artifact-'))
    await rm(directory, { recursive: true, force: true })
  }
})
