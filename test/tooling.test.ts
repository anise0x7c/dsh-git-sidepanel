import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { transform } from 'esbuild'
import * as ts from 'typescript'

const root = fileURLToPath(new URL('..', import.meta.url))
const manifest: {
  dsh?: { client?: { external?: string[] } }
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

/** Whether one `package.json` files entry covers a concrete repository path. */
function packageEntryMatches(entry: string, file: string): boolean {
  if (entry === file) return true
  if (!entry.includes('*')) return false
  const pattern = entry
    .split('*')
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('[^/]*')
  return new RegExp(`^${pattern}$`).test(file)
}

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
  assert.ok(included.includes('playwright.config.ts'), 'tsconfig.json typechecks the E2E config')
  assert.equal(tsconfig.compilerOptions?.jsx, 'react')
  assert.equal(tsconfig.compilerOptions?.jsxFactory, 'React.createElement')
  assert.equal(tsconfig.compilerOptions?.jsxFragmentFactory, 'React.Fragment')
  assert.ok(included.includes('src/**/*.tsx'), 'tsconfig.json typechecks browser TSX')
  assert.ok(included.includes('test/**/*.tsx'), 'tsconfig.json typechecks TSX tests')
})

test('TypeScript, esbuild and the tsx loader emit classic createElement/Fragment', async () => {
  const fixture = `
    import * as React from 'react'
    export const view = (
      <>
        <span title="classic">ok</span>
      </>
    )
  `
  const tsOutput = ts.transpileModule(fixture, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.NodeNext,
      jsx: ts.JsxEmit.React,
      jsxFactory: 'React.createElement',
      jsxFragmentFactory: 'React.Fragment',
    },
    fileName: 'fixture.tsx',
  }).outputText
  assert.match(tsOutput, /React\.createElement/)
  assert.match(tsOutput, /React\.Fragment/)
  assert.doesNotMatch(tsOutput, /jsx-runtime/)

  const esbuildOutput = (
    await transform(fixture, {
      loader: 'tsx',
      target: 'es2022',
      format: 'esm',
      jsx: 'transform',
      jsxFactory: 'React.createElement',
      jsxFragment: 'React.Fragment',
    })
  ).code
  assert.match(esbuildOutput, /React\.createElement/)
  assert.match(esbuildOutput, /React\.Fragment/)
  assert.doesNotMatch(esbuildOutput, /jsx-runtime/)

  // The loader used by `node --import tsx` must make the same choice. A local
  // marker factory distinguishes the classic call from an automatic runtime.
  const directory = await mkdtemp(path.join(tmpdir(), 'dsh-git-sidepanel-jsx-'))
  try {
    const probe = path.join(directory, 'probe.tsx')
    await writeFile(
      probe,
      `
        const React = {
          Fragment: Symbol.for('classic.fragment'),
          createElement: (type, props, ...children) => ({ type, props, children }),
        }
        const view = <><span>ok</span></>
        if (view.type !== React.Fragment) throw new Error('automatic JSX runtime')
        console.log('classic-ok')
      `,
    )
    const stdout = execFileSync(process.execPath, ['--import', 'tsx', probe], {
      cwd: root,
      env: { ...process.env, NODE_OPTIONS: '' },
      encoding: 'utf8',
      stdio: 'pipe',
    })
    assert.equal(stdout.trim(), 'classic-ok')
  } finally {
    // Only this exact mkdtemp-owned directory is eligible for cleanup.
    assert.equal(path.dirname(directory), tmpdir())
    assert.ok(path.basename(directory).startsWith('dsh-git-sidepanel-jsx-'))
    await rm(directory, { recursive: true, force: true })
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
  // Browser E2E is a separate gate with its own build and browser cache, not
  // part of the fast portable check that every change runs.
  assert.ok(manifest.scripts['test:e2e'] !== undefined, 'the browser E2E gate has a script')
  assert.doesNotMatch(manifest.scripts.check, /e2e/)
  // The schema library is the bundle's one runtime dependency: DSH reads an
  // exported `Config` through schemastery's own protocol, so the Host half
  // cannot declare its configuration without it. Nothing else may join it.
  assert.deepEqual(manifest.dependencies, { '@deepseek-ai/schemastery': '~3.19.0' })
})

test('the published DSH range admits the 0.3 line and matches the READMEs', async () => {
  // The lower bound admits the 0.3 release candidate the Host ships and the
  // upper bound keeps the whole 0.3 line, which keeps every service and
  // registry this bundle uses. Tighten either end only together with the
  // compatibility statement in the changelog and guides.
  assert.equal(manifest.engines.dsh, '>=0.3.0-rc.4 <0.4.0-0')
  assert.equal(
    manifest.peerDependencies['@deepseek-ai/dsh-client-ui-primitives'],
    manifest.engines.dsh,
  )
  for (const name of ['README.md', 'README.zh.md']) {
    const text = await readFile(path.join(root, name), 'utf8')
    assert.ok(text.includes(manifest.engines.dsh), `${name} must state the engines.dsh range`)
  }
})

test('the manifest names the client host module the bundle requires at runtime', () => {
  // DSH orders client rows with `orderByModuleGraph` over `dsh.client.external`,
  // and the module table throws when a require names a package that has not
  // arrived. The guarded request in `host-file-icon.tsx` would then fall back
  // without a trace, so the row this factory borrows must be declared. React
  // stays out: the page shell seeds it, so it is no graph row.
  assert.deepEqual(manifest.dsh?.client?.external, ['@deepseek-ai/dsh-client-ui-primitives'])
  for (const name of manifest.dsh?.client?.external ?? []) {
    assert.ok(
      name in manifest.peerDependencies,
      `${name} must also be a peer dependency, so a profile keeps one copy`,
    )
  }
})

test('the react peer admits the React 19 line the Host seeds', () => {
  // A 0.3 Host puts React 19.3 in the module table and the bundle bundles no
  // copy of its own, so the peer range follows the Host's seeded line.
  assert.equal(manifest.peerDependencies.react, '^19.3.1')
  assert.match(manifest.devDependencies?.['@types/react'] ?? '', /^~19\.3/)
})

test('the declared Node range covers every supported Host and the CI matrix', async () => {
  // The Host supplies the runtime, so this floor is the older supported Host's
  // Node, not a development preference: the 0.2.2 line ships Node 24.21.0 and
  // the 0.2.3 line 24.22.3, which also admits Node 26.13.1 or newer. No
  // supported Host runs Node 22, so CI must not spend a job there.
  assert.equal(manifest.engines.node, '>=24.21.0')
  const nodeMajor = manifest.engines.node.match(/>=\s*(\d+)/)?.[1]
  const nodeTypes = manifest.devDependencies?.['@types/node'] ?? ''
  assert.equal(nodeTypes.match(/\^?(\d+)/)?.[1], nodeMajor, '@types/node follows the Node line')
  const lock = await readFile(path.join(root, 'pnpm-lock.yaml'), 'utf8')
  const escapedTypes = nodeTypes.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  assert.match(
    lock,
    new RegExp(`'@types/node':\\n\\s+specifier: ${escapedTypes}\\n\\s+version: ${nodeMajor}\\.`),
    'the lockfile resolves the @types/node version the manifest declares',
  )
  const workflow = await readFile(path.join(root, '.github/workflows/check.yml'), 'utf8')
  // The portable gate covers every supported desktop platform on the Host
  // runtime and the newer admitted Node line on Linux, without multiplying the
  // whole matrix.
  assert.match(workflow, /- os: ubuntu-latest\s+node: 24/)
  assert.match(workflow, /- os: ubuntu-latest\s+node: 26/)
  assert.match(workflow, /- os: windows-latest\s+node: 24/)
  assert.match(workflow, /- os: macos-latest\s+node: 24/)
  assert.doesNotMatch(workflow, /node: 22/)
  for (const name of ['README.md', 'README.zh.md']) {
    const text = await readFile(path.join(root, name), 'utf8')
    assert.ok(text.includes('24.21'), `${name} must state the runtime Node floor`)
  }
})

test('all authored executable source, test and script files are TypeScript', async () => {
  const files: string[] = []
  async function verify(directory: string): Promise<void> {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name)
      if (entry.isDirectory()) await verify(file)
      else {
        assert.doesNotMatch(file, /\.(?:[cm]?js|jsx)$/, `unmigrated authored code: ${file}`)
        files.push(path.relative(root, file).split(path.sep).join('/'))
      }
    }
  }
  for (const directory of ['src', 'scripts', 'test']) await verify(path.join(root, directory))

  assert.ok(files.includes('src/host-entry.ts'))
  assert.ok(files.includes('src/client-entry.ts'))
  assert.ok(!files.includes('src/host-entry.tsx'), 'the Host entry stays .ts')
  assert.ok(!files.includes('src/client-entry.tsx'), 'the browser entry stays .ts')
  assert.ok(!files.some((file) => file.startsWith('src/host/') && file.endsWith('.tsx')))
  assert.ok(!files.some((file) => file.startsWith('src/shared/') && file.endsWith('.tsx')))
  assert.ok(
    files.some((file) => file.startsWith('src/client/') && file.endsWith('.tsx')),
    'the trial migration uses browser TSX',
  )
})

test('both generated maps contain TypeScript sources and no bundled dependencies', async () => {
  for (const name of ['index.js', 'client.js']) {
    assert.ok(manifest.files.includes(name))
    // The map stays in the checkout for debugging the build; publishing it
    // would double the package for sources the repository already carries.
    assert.ok(!manifest.files.includes(`${name}.map`))
    const artifact = await readFile(path.join(root, name), 'utf8')
    const map: { sources: string[]; sourcesContent: string[] } = JSON.parse(
      await readFile(path.join(root, `${name}.map`), 'utf8'),
    )
    assert.match(artifact, /generated by scripts\/build\.ts/)
    // The map link is stripped, so an installed copy never requests a map the
    // package does not carry.
    assert.doesNotMatch(artifact, /sourceMappingURL/)
    assert.ok(!artifact.endsWith('\n\n'), `${name} ends after one trailing newline`)
    assert.ok(map.sources.every((source) => source.startsWith('src/')))
    assert.ok(map.sources.some((source) => /\.tsx?$/.test(source)))
    if (name === 'index.js') {
      // The Host stays authored as `.ts`; no JSX enters the Node target.
      assert.ok(map.sources.every((source) => source.endsWith('.ts')))
    } else {
      // The browser map carries TS/TSX plus the text CSS modules, never JS.
      assert.ok(map.sources.every((source) => /\.(?:ts|tsx|css)$/.test(source)))
      assert.ok(map.sources.some((source) => source.endsWith('.tsx')))
    }
    assert.doesNotMatch(artifact, /jsx-runtime/)
    assert.ok(map.sources.every((source) => !source.includes('node_modules')))
    assert.equal(map.sourcesContent.length, map.sources.length)
    assert.ok(
      map.sourcesContent.every((content) => typeof content === 'string' && content.length > 0),
    )
  }
  assert.equal(manifest.exports['.'], './index.js')
  assert.equal(manifest.exports['./client'], './client.js')
  // Neither the maps nor a source tree ship; the published entries carry only
  // the generated JavaScript, so read the sources in this repository.
  assert.ok(!manifest.files.includes('src'))
})

test('generated entries ship in the package while local maps stay out of it', async () => {
  const ignore = (await readFile(path.join(root, '.gitignore'), 'utf8')).split(/\r?\n/)
  for (const name of ['index.js', 'client.js']) {
    assert.ok(manifest.files.includes(name), `the published package includes ${name}`)
  }
  for (const name of ['index.js.map', 'client.js.map']) {
    assert.ok(!manifest.files.includes(name), `the published package leaves ${name} local`)
  }
  for (const name of ['index.js', 'index.js.map', 'client.js', 'client.js.map']) {
    assert.ok(ignore.includes(`/${name}`), `.gitignore must ignore generated ${name}`)
  }
  const workflow = await readFile(path.join(root, '.github/workflows/check.yml'), 'utf8')
  assert.match(
    workflow,
    /- run: pnpm build\s*\n\s*- run: pnpm check/,
    'CI builds the ignored artifacts before the read-only gate',
  )
  const gate = workflow.indexOf('- run: pnpm check')
  const prepare = workflow.indexOf('scripts/prepare-contract.ts')
  const contract = workflow.indexOf('run: pnpm verify:contract')
  assert.ok(gate !== -1 && prepare !== -1 && contract !== -1)
  assert.ok(gate < prepare && prepare < contract, 'CI runs the real DSH contract check')
  assert.match(workflow, /profile: \['0\.3'\]/, 'CI runs the supported DSH contract profile')
  assert.match(
    workflow,
    /prepare-contract\.ts --profile \$\{\{ matrix\.profile \}\}/,
    'CI prepares each profile from its locked template',
  )
  assert.match(
    workflow,
    /verify:contract --profile \$\{\{ matrix\.profile \}\}/,
    'CI verifies each prepared profile',
  )
  assert.match(
    workflow,
    /DSH_ROOT: \$\{\{ github\.workspace \}\}\/\.temp\/dsh-contract\/\$\{\{ matrix\.profile \}\}/,
    'CI points each contract check at its prepared profile root',
  )
  assert.match(workflow, /pnpm e2e:install/, 'CI installs the pinned Playwright Chromium')
  assert.match(workflow, /pnpm test:e2e/, 'CI runs the real-browser E2E job')
  const provision = workflow.indexOf('scripts/dsh-test/provision.ts')
  const hostSuite = workflow.indexOf('run: pnpm test:dsh')
  const e2eSuite = workflow.indexOf('run: pnpm test:e2e')
  assert.ok(
    provision !== -1 && provision < hostSuite && provision < e2eSuite,
    'CI provisions a dedicated DSH 0.3.x copy before the real-DSH suites',
  )
  assert.match(
    workflow,
    /@deepseek-ai\/dsh@0\.3\./,
    'CI installs a DSH 0.3.x installation for the real-DSH suites',
  )
  assert.match(
    workflow,
    /DSH_TEST_INSTALL_DIR: \$\{\{ github\.workspace \}\}\/\.temp\/dsh-test\/install/,
    'CI points the real-DSH suites at the provisioned installation',
  )
  assert.match(
    workflow,
    /DSH_TEST_HOME: \$\{\{ github\.workspace \}\}\/\.temp\/dsh-test\/home/,
    'CI points the real-DSH suites at a dedicated data root',
  )
  assert.doesNotMatch(workflow, /continue-on-error/, 'a failing contract or E2E check blocks CI')
  // A manual publish must ship current entries too, not whatever a checkout
  // happened to build last, and run the same read-only gate before uploading.
  assert.equal(manifest.scripts.prepublishOnly, 'pnpm build && pnpm check')
  assert.equal(manifest.scripts['release:notes'], 'node --import tsx scripts/release-notes.ts')
})

test('the contract check requires an explicit DSH root and never guesses an install', async () => {
  const baseEnv: NodeJS.ProcessEnv = { ...process.env, NODE_OPTIONS: '' }
  delete baseEnv.DSH_ROOT
  const run = (args: string[], env: NodeJS.ProcessEnv) =>
    spawnSync(process.execPath, ['--import', 'tsx', 'scripts/verify-contract.ts', ...args], {
      cwd: root,
      env,
      encoding: 'utf8',
    })
  const missing = run([], baseEnv)
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /DSH root is required; pass --dsh-root <path> or set DSH_ROOT/)
  assert.match(run([], { ...baseEnv, DSH_ROOT: '   ' }).stderr, /DSH root is required/)

  const directory = await mkdtemp(path.join(tmpdir(), 'dsh-git-sidepanel-contract-'))
  try {
    const fromEnv = path.join(directory, 'from-env')
    const fromCli = path.join(directory, 'from-cli')
    const envOnly = run([], { ...baseEnv, DSH_ROOT: fromEnv })
    assert.equal(envOnly.status, 1)
    assert.ok(envOnly.stderr.includes(`DSH installation not found at ${fromEnv}`))
    const cliWins = run(['--dsh-root', fromCli], { ...baseEnv, DSH_ROOT: fromEnv })
    assert.equal(cliWins.status, 1)
    assert.ok(cliWins.stderr.includes(`DSH installation not found at ${fromCli}`))
    assert.ok(!cliWins.stderr.includes(fromEnv), '--dsh-root takes precedence over DSH_ROOT')
  } finally {
    assert.equal(path.dirname(directory), tmpdir())
    assert.ok(path.basename(directory).startsWith('dsh-git-sidepanel-contract-'))
    await rm(directory, { recursive: true, force: true })
  }
})

test('the published package ships user-facing docs, metadata and assets without internal files', async () => {
  for (const internal of ['docs', '.spec-driven-dev', 'src', 'test', 'scripts']) {
    assert.ok(
      !manifest.files.some((entry) => entry === internal || entry.startsWith(`${internal}/`)),
      `package.json files must not publish ${internal}`,
    )
  }
  for (const file of manifest.files) {
    assert.ok(!file.endsWith('.map'), `package.json files must not publish source maps: ${file}`)
  }
  for (const shipped of [
    'README.md',
    'README.zh.md',
    'LICENSE',
    'THIRD-PARTY-NOTICES.md',
    'cordis.patch.yml',
    'icon.svg',
    'locale/*.json',
    'assets/cover.png',
    'assets/cover.zh.png',
    'assets/full-ui-preview.png',
  ]) {
    assert.ok(manifest.files.includes(shipped), `package.json files must publish ${shipped}`)
  }
  for (const file of [
    'README.md',
    'README.zh.md',
    'LICENSE',
    'THIRD-PARTY-NOTICES.md',
    'cordis.patch.yml',
    'icon.svg',
  ]) {
    assert.ok(existsSync(path.join(root, file)), `${file} must exist in the package sources`)
  }
  for (const file of await readdir(path.join(root, 'locale'))) {
    assert.match(file, /\.json$/, 'locale metadata stays JSON')
    assert.ok(
      manifest.files.some((entry) => packageEntryMatches(entry, `locale/${file}`)),
      `package.json files must publish locale/${file}`,
    )
  }
  // Every file under assets/ must be a real published asset, so an unreferenced
  // stale screenshot or icon cannot linger outside the package file list.
  const assets = await readdir(path.join(root, 'assets'))
  assert.ok(assets.length > 0, 'the package keeps its screenshots')
  for (const file of assets) {
    assert.ok(existsSync(path.join(root, 'assets', file)), `assets/${file} must exist`)
    assert.ok(
      manifest.files.includes(`assets/${file}`),
      `package.json files must publish assets/${file}`,
    )
  }
})

test('both READMEs link to existing local files and reference only packaged images', async () => {
  const images = new Set<string>()
  for (const name of ['README.md', 'README.zh.md']) {
    const text = await readFile(path.join(root, name), 'utf8')
    for (const match of text.matchAll(/(!?)\[[^\]]*\]\(([^)]+)\)/g)) {
      const image = match[1] === '!'
      let target = (match[2] ?? '').trim()
      if (target.startsWith('<') && target.endsWith('>')) target = target.slice(1, -1)
      if (target === '' || target.startsWith('#') || /^[a-z][a-z\d+.-]*:/i.test(target)) continue
      const relative = target.split('#')[0] ?? ''
      assert.ok(relative !== '', `${name} has a local target`)
      assert.ok(
        existsSync(path.join(root, relative)),
        `${name} links to missing local file ${relative}`,
      )
      if (!image) continue
      images.add(relative)
      assert.ok(
        manifest.files.some((entry) => packageEntryMatches(entry, relative)),
        `${name} image ${relative} must be published in package.json files`,
      )
    }
  }
  assert.ok(images.size > 0, 'the READMEs show packaged screenshots')
  for (const file of await readdir(path.join(root, 'assets'))) {
    assert.ok(images.has(`assets/${file}`), `assets/${file} must be referenced by a README`)
  }
})

test('the release workflow creates the GitHub Release for the tagged version', async () => {
  const workflow = await readFile(path.join(root, '.github/workflows/release.yml'), 'utf8')
  assert.match(workflow, /- 'v\*\.\*\.\*'/, 'a version tag is the release trigger')
  assert.match(workflow, /contents: write/, 'creating the GitHub Release needs contents: write')
  assert.match(workflow, /pnpm install --frozen-lockfile/)
  // Publishing stays a local step, so the job needs no registry credentials.
  assert.doesNotMatch(workflow, /id-token: write/)
  assert.doesNotMatch(workflow, /npm publish/)
  const build = workflow.indexOf('run: pnpm build')
  const gate = workflow.indexOf('run: pnpm check')
  const contractJob = workflow.indexOf('contracts:')
  const prepare = workflow.indexOf('scripts/prepare-contract.ts')
  const contract = workflow.indexOf('run: pnpm verify:contract')
  const notes = workflow.indexOf('scripts/release-notes.ts')
  const release = workflow.indexOf('gh release create')
  for (const [step, index] of [
    ['build', build],
    ['gate', gate],
    ['contract preparation', prepare],
    ['contract check', contract],
    ['notes', notes],
    ['release', release],
  ] as const) {
    assert.notEqual(index, -1, `the workflow keeps the ${step} step`)
  }
  assert.ok(build < gate, 'the ignored artifacts are built before the read-only gate')
  assert.ok(contractJob !== -1 && contractJob < prepare, 'the release has a contract matrix job')
  assert.match(workflow, /needs: contracts/, 'the release waits for the supported contract profile')
  assert.match(workflow, /profile: \['0\.3'\]/)
  assert.ok(prepare < contract, 'the release prepares the real DSH contract')
  assert.ok(contract < release, 'a red gate or contract check stops the release')
  assert.match(
    workflow,
    /DSH_ROOT: \$\{\{ github\.workspace \}\}\/\.temp\/dsh-contract\/\$\{\{ matrix\.profile \}\}/,
    'the release contract check uses each prepared profile root',
  )
  assert.match(
    workflow,
    /verify:contract --profile \$\{\{ matrix\.profile \}\}/,
    'the release checks the supported contract profile',
  )
  assert.doesNotMatch(workflow, /continue-on-error/)
  assert.ok(notes < release, 'the release body is the composed notes file')
})

test('the distributed Host entry loads and disposes without a compiler or development dependencies', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'dsh-git-sidepanel-artifact-'))
  try {
    await cp(path.join(root, 'index.js'), path.join(directory, 'index.js'))
    await writeFile(path.join(directory, 'package.json'), '{"type":"module"}\n')
    // The package manager installs the one runtime dependency beside the
    // plugin; a link to the workspace copy stands in for that install here.
    const scope = path.join(directory, 'node_modules', '@deepseek-ai')
    await mkdir(scope, { recursive: true })
    await cp(
      path.join(root, 'node_modules', '@deepseek-ai', 'schemastery'),
      path.join(scope, 'schemastery'),
      { recursive: true },
    )
    const program = `
      import assert from 'node:assert/strict'
      import { inject, apply, Config } from './index.js'
      assert.deepEqual(inject, ['webServer'])
      assert.equal(Config['~standard'].vendor, 'schemastery')
      const resolved = Config({ aiCommit: { language: 'zh' } })
      assert.equal(resolved.aiCommit.get().language, 'zh')
      assert.equal(resolved.aiCommit.get().scope, 'all')
      assert.deepEqual(resolved.views.get(), {
        repositories: false,
        workspace: true,
        graph: true,
      })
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
