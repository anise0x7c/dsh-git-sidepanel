import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  type ArchitectureReport,
  type ArchitectureRule,
  CLIENT_ENTRY,
  HOST_ENTRY,
  validateArchitecture,
} from './support/architecture.ts'
import {
  GUARDS_MODULE,
  HOOK_FUNCTION_LINES,
  HOOK_LIMITS,
  HOOK_MODULE_LINES,
  HOOK_RETURN_MEMBERS,
  MOUNTED_EXCEPTIONS,
  PANEL_ASSEMBLY_CALLS,
} from './support/hook-baseline.ts'
import { isHookModule, isPanelAssembly, measureHookShape } from './support/hook-shape.ts'

const root = fileURLToPath(new URL('..', import.meta.url))

function check(files: Record<string, string>): ArchitectureReport {
  return validateArchitecture(new Map(Object.entries(files)))
}

function assertViolation(
  files: Record<string, string>,
  rule: ArchitectureRule,
  message: RegExp,
): void {
  const report = check(files)
  const matching = report.violations.filter((violation) => violation.rule === rule)
  assert.ok(
    matching.some((violation) => message.test(violation.message)),
    `expected ${rule} matching ${message}: ${JSON.stringify(report.violations, null, 2)}`,
  )
}

async function collectSources(
  directory: string,
  prefix: string,
  files: Map<string, string>,
): Promise<void> {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const virtual = `${prefix}${entry.name}`
    if (entry.isDirectory()) {
      await collectSources(path.join(directory, entry.name), `${virtual}/`, files)
    } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
      files.set(virtual, await readFile(path.join(directory, entry.name), 'utf8'))
    }
  }
}

/** A small valid tree: Host/Node, browser/React, pure client and erased types. */
function validTree(): Record<string, string> {
  return {
    [HOST_ENTRY]: `
      import { join } from 'node:path'
      import { read } from './host/read.ts'
      import type { Wire } from './shared/git.ts'
      export const inject = ['webServer']
      export function apply(): string { return read(join('a', 'b')) }
      export type Result = Wire
    `,
    'src/host/read.ts': `
      import type { Wire } from '../shared/git.ts'
      export function read(value: string): string { return value }
      export type Wired = Wire
    `,
    'src/host/context.ts': `
      export interface HostContext { readonly effect: (setup: () => void) => () => void }
    `,
    [CLIENT_ENTRY]: `
      import { createElement } from 'react'
      import './client/styles/graph.module.css'
      import { mount } from './client/plugin.ts'
      export const inject: unknown[] = []
      export function apply(): unknown { return createElement('div', null, mount()) }
    `,
    'src/client/plugin.ts': `
      import type { Wire } from '../shared/git.ts'
      import { PACKAGE_ID } from './constants.ts'
      import { format } from './git/format.ts'
      export function mount(): string { return PACKAGE_ID + format() }
      export type Wired = Wire
    `,
    'src/client/constants.ts': `
      import type { Wire } from '../shared/git.ts'
      export const PACKAGE_ID = 'pkg'
      export type Wired = Wire
    `,
    'src/client/git/format.ts': `
      import type { Entry } from '../types/domain.ts'
      export function format(entry?: Entry): string { return entry?.path ?? '' }
    `,
    'src/client/types/domain.ts': `export interface Entry { readonly path: string }`,
    'src/shared/git.ts': `export interface Wire { readonly ok: boolean }`,
  }
}

test('the real src tree satisfies the architecture rules', async () => {
  const files = new Map<string, string>()
  await collectSources(path.join(root, 'src'), 'src/', files)
  const report = validateArchitecture(files)
  assert.deepEqual(report.violations, [])
  assert.ok(report.modules.includes(HOST_ENTRY))
  assert.ok(report.modules.includes(CLIENT_ENTRY))
  assert.ok(report.modules.every((module) => /\.tsx?$/.test(module)))
  assert.ok(
    report.modules
      .filter((module) => module === HOST_ENTRY || module.startsWith('src/host/'))
      .every((module) => module.endsWith('.ts')),
    'the Host half stays authored as TypeScript `.ts`',
  )
  assert.ok(
    report.modules
      .filter((module) => module.startsWith('src/shared/'))
      .every((module) => module.endsWith('.ts')),
    'the shared wire module stays `.ts`',
  )
  assert.ok(
    report.modules.some((module) => module.endsWith('.tsx')),
    'the browser half scans its TSX modules',
  )
})

test('a valid tree permits erased type imports and the allowed externals', () => {
  assert.deepEqual(check(validTree()).violations, [])
})

test('a runtime cycle is reported with its complete path', () => {
  assertViolation(
    {
      [HOST_ENTRY]: `import { a } from './host/a.ts'\na()`,
      'src/host/a.ts': `import { b } from './b.ts'\nexport function a(): void { b() }`,
      'src/host/b.ts': `import { a } from './a.ts'\nexport function b(): void { a() }`,
    },
    'runtime-cycle',
    /src\/host\/a\.ts -> src\/host\/b\.ts -> src\/host\/a\.ts/,
  )
})

test('type-only imports do not create a runtime cycle', () => {
  const report = check({
    [HOST_ENTRY]: `import { start } from './host/a.ts'\nstart()`,
    'src/host/a.ts': `
      import type { B } from './b.ts'
      export function start(): void {}
      export interface A { readonly b?: B }
    `,
    'src/host/b.ts': `
      import type { A } from './a.ts'
      export interface B { readonly a?: A }
    `,
  })
  assert.deepEqual(report.violations, [])
})

test('imports across runtime halves are rejected even when type-only', () => {
  assertViolation(
    {
      [HOST_ENTRY]: `import { rpc } from './host/rpc.ts'\nrpc()`,
      'src/host/rpc.ts': `
        import { GitPanel } from '../client/panel/GitPanel.ts'
        export function rpc(): unknown { return GitPanel }
      `,
      [CLIENT_ENTRY]: `import { GitPanel } from './client/panel/GitPanel.ts'\nexport const panel = GitPanel`,
      'src/client/panel/GitPanel.ts': `export const GitPanel = 'panel'`,
    },
    'cross-runtime',
    /src\/host\/rpc\.ts -> src\/client\/panel\/GitPanel\.ts \(runtime import/,
  )
  assertViolation(
    {
      [HOST_ENTRY]: `
        import type { LocaleBinder } from './client/types/dsh.ts'
        export const bind: LocaleBinder | undefined = undefined
      `,
      'src/client/types/dsh.ts': `export interface LocaleBinder { readonly id: string }`,
    },
    'cross-runtime',
    /src\/host-entry\.ts -> src\/client\/types\/dsh\.ts \(type import/,
  )
})

test('shared wire modules stay type-only and are imported type-only', () => {
  assertViolation(
    {
      [HOST_ENTRY]: `
        import type { Wire } from './shared/git.ts'
        export const wire: Wire | undefined = undefined
      `,
      'src/shared/git.ts': `
        export interface Wire { readonly ok: boolean }
        export const WIRE = 1
      `,
    },
    'shared-runtime',
    /executable declaration 'WIRE'/,
  )
  assertViolation(
    {
      [HOST_ENTRY]: `export const host = 1`,
      'src/shared/git.ts': `
        import { join } from 'node:path'
        export interface Wire { readonly path: string }
        export const wirePath = (value: string): string => join(value)
      `,
    },
    'shared-runtime',
    /runtime dependency on 'node:path'/,
  )
  assertViolation(
    {
      [HOST_ENTRY]: `
        import { type Wire } from './shared/git.ts'
        export const wire: Wire | undefined = undefined
      `,
      'src/shared/git.ts': `export interface Wire { readonly ok: boolean }`,
    },
    'shared-runtime',
    /imports type-only shared module src\/shared\/git\.ts as a runtime value/,
  )
  assertViolation(
    {
      [HOST_ENTRY]: `
        import { WIRE } from './shared/git.ts'
        export const value = WIRE
      `,
      'src/shared/git.ts': `
        export interface Wire { readonly ok: boolean }
        export const WIRE = 1
      `,
    },
    'shared-runtime',
    /imports type-only shared module src\/shared\/git\.ts as a runtime value/,
  )
})

test('pure client modules may only reach other pure modules at runtime', () => {
  assertViolation(
    {
      [CLIENT_ENTRY]: `import { el } from './client/constants.ts'\nexport const node = el`,
      'src/client/constants.ts': `
        import { createElement } from 'react'
        export const el = createElement('div')
      `,
    },
    'pure-dependency',
    /src\/client\/constants\.ts.*runtime dependency on 'react'/,
  )
  assertViolation(
    {
      [CLIENT_ENTRY]: `import { mount } from './client/plugin.ts'\nmount()`,
      'src/client/plugin.ts': `
        import { format } from './git/format.ts'
        export function mount(): string { return format() }
      `,
      'src/client/git/format.ts': `
        import { PANEL } from '../panel/GitPanel.ts'
        export function format(): string { return PANEL }
      `,
      'src/client/panel/GitPanel.ts': `export const PANEL = 'panel'`,
    },
    'pure-dependency',
    /src\/client\/git\/format\.ts.*panel\/GitPanel\.ts/,
  )
})

test('whole-clause type imports are erased while inline type specifiers load the module', () => {
  const erased: Record<string, string> = {
    [CLIENT_ENTRY]: `import { el } from './client/constants.ts'\nexport const node = el`,
    'src/client/constants.ts': `
      import type { PanelProps } from './panel/GitPanel.ts'
      export const el: PanelProps | undefined = undefined
    `,
    'src/client/panel/GitPanel.ts': `export interface PanelProps { readonly id: string }`,
  }
  assert.deepEqual(check(erased).violations, [])

  const inline: Record<string, string> = {
    [CLIENT_ENTRY]: `import { el } from './client/constants.ts'\nexport const node = el`,
    'src/client/constants.ts': `
      import { type PanelProps } from './panel/GitPanel.ts'
      export const el: PanelProps | undefined = undefined
    `,
    'src/client/panel/GitPanel.ts': `export interface PanelProps { readonly id: string }`,
  }
  assertViolation(inline, 'pure-dependency', /src\/client\/constants\.ts.*panel\/GitPanel\.ts/)

  const exported: Record<string, string> = {
    [CLIENT_ENTRY]: `import './client/constants.ts'\nexport const node = 1`,
    'src/client/constants.ts': `export { type PanelProps } from './panel/GitPanel.ts'`,
    'src/client/panel/GitPanel.ts': `export interface PanelProps { readonly id: string }`,
  }
  assertViolation(exported, 'pure-dependency', /src\/client\/constants\.ts.*panel\/GitPanel\.ts/)

  const mixed: Record<string, string> = {
    [CLIENT_ENTRY]: `
      import { PANEL } from './client/panel/GitPanel.ts'
      import { el } from './client/constants.ts'
      export const node = PANEL + el
    `,
    'src/client/constants.ts': `
      import { type PanelProps, PANEL } from './panel/GitPanel.ts'
      export const el: PanelProps | undefined = PANEL
    `,
    'src/client/panel/GitPanel.ts': `
      export interface PanelProps { readonly id: string }
      export const PANEL = 'panel'
    `,
  }
  assertViolation(mixed, 'pure-dependency', /src\/client\/constants\.ts.*panel\/GitPanel\.ts/)
})

test('side-effect imports are runtime edges', () => {
  assertViolation(
    {
      [HOST_ENTRY]: `import './host/a.ts'\nexport const entry = 1`,
      'src/host/a.ts': `import './b.ts'\nexport function a(): void {}`,
      'src/host/b.ts': `import './a.ts'\nexport function b(): void {}`,
    },
    'runtime-cycle',
    /src\/host\/a\.ts -> src\/host\/b\.ts -> src\/host\/a\.ts/,
  )
})

test('literal dynamic imports and require calls join the runtime graph', () => {
  assertViolation(
    {
      [HOST_ENTRY]: `import { a } from './host/a.ts'\na()`,
      'src/host/a.ts': `
        export async function a(): Promise<void> { await import('./b.ts') }
      `,
      'src/host/b.ts': `import { a } from './a.ts'\nexport function b(): void { a() }`,
    },
    'runtime-cycle',
    /src\/host\/a\.ts -> src\/host\/b\.ts -> src\/host\/a\.ts/,
  )
  assertViolation(
    {
      [HOST_ENTRY]: `const a = require('./host/a.ts')\nexport const entry = a`,
      'src/host/a.ts': `import { entry } from '../host-entry.ts'\nexport const a = entry`,
    },
    'runtime-cycle',
    /src\/host-entry\.ts -> src\/host\/a\.ts -> src\/host-entry\.ts/,
  )
})

test('non-literal dynamic imports and require calls are rejected', () => {
  const report = check({
    [HOST_ENTRY]: `
      const target = './host/a.ts'
      void import(target)
      require(target)
      export const entry = 1
    `,
    'src/host/a.ts': `export const a = 1`,
  })
  const rejected = report.violations.filter((violation) => violation.rule === 'dynamic-import')
  assert.equal(rejected.length, 2)
  assert.ok(rejected.some((violation) => /non-literal dynamic import/.test(violation.message)))
  assert.ok(rejected.some((violation) => /non-literal require call/.test(violation.message)))
})

test('orphaned executable modules are rejected while type-only modules are exempt', () => {
  const report = check({
    [HOST_ENTRY]: `export const host = 1`,
    [CLIENT_ENTRY]: `export const client = 1`,
    'src/client/panel/orphan.ts': `export const orphan = 1`,
    'src/client/types/local.ts': `export interface Local { readonly id: string }`,
  })
  const orphans = report.violations.filter((violation) => violation.rule === 'orphan-module')
  assert.ok(orphans.some((violation) => /src\/client\/panel\/orphan\.ts/.test(violation.message)))
  assert.ok(!orphans.some((violation) => /src\/client\/types\/local\.ts/.test(violation.message)))
})

test('runtime externals stay within the half allowlists', () => {
  assertViolation(
    {
      [HOST_ENTRY]: `
        import { createElement } from 'react'
        export const node = createElement('div')
      `,
    },
    'external-runtime',
    /'react' is not allowed in the host half/,
  )
  assertViolation(
    {
      [CLIENT_ENTRY]: `
        import { readFile } from 'node:fs/promises'
        export const read = readFile
      `,
    },
    'external-runtime',
    /'node:fs\/promises' is not allowed in the client half/,
  )
  assertViolation(
    {
      [HOST_ENTRY]: `import 'node:fake'\nexport const value = 1`,
    },
    'external-runtime',
    /'node:fake' is not allowed in the host half/,
  )
})

test('only the two guarded host-primitive wrappers may request the shared primitives', () => {
  assert.deepEqual(
    check({
      [HOST_ENTRY]: `export const inject = []\nexport function apply(): void {}`,
      [CLIENT_ENTRY]: `
        import { createElement } from 'react'
        import { HostFileIcon } from './client/host-file-icon.ts'
        export function apply(): unknown { return createElement('div', null, HostFileIcon()) }
      `,
      'src/client/host-file-icon.ts': `
        export function HostFileIcon(): unknown {
          return require('@deepseek-ai/dsh-client-ui-primitives')
        }
      `,
    }).violations,
    [],
  )
  assert.deepEqual(
    check({
      [HOST_ENTRY]: `export const inject = []\nexport function apply(): void {}`,
      [CLIENT_ENTRY]: `
        import { createElement } from 'react'
        import { ToastHost } from './client/toast/ToastHost.ts'
        export function apply(): unknown { return createElement('div', null, ToastHost()) }
      `,
      'src/client/toast/ToastHost.ts': `
        export function ToastHost(): unknown {
          return require('@deepseek-ai/dsh-client-ui-primitives')
        }
      `,
    }).violations,
    [],
  )
  assertViolation(
    {
      [HOST_ENTRY]: `export const inject = []\nexport function apply(): void {}`,
      [CLIENT_ENTRY]: `import { icon } from './client/icons.ts'\nexport function apply(): unknown { return icon() }`,
      'src/client/icons.ts': `
        export function icon(): unknown {
          return require('@deepseek-ai/dsh-client-ui-primitives')
        }
      `,
    },
    'external-runtime',
    /'@deepseek-ai\/dsh-client-ui-primitives' is not allowed in the client half/,
  )
  assertViolation(
    {
      [HOST_ENTRY]: `export const inject = []\nexport function apply(): void {}`,
      [CLIENT_ENTRY]: `
        import { ToastHost } from './client/toast/ToastHost.ts'
        export function apply(): unknown { return ToastHost() }
      `,
      'src/client/toast/ToastHost.ts': `
        export function ToastHost(): unknown {
          return require('@deepseek-ai/dsh-client-ui-sidebar-files')
        }
      `,
    },
    'external-runtime',
    /'@deepseek-ai\/dsh-client-ui-sidebar-files' is not allowed in the client half/,
  )
})

test('only the configuration module may request the schema library', () => {
  assert.deepEqual(
    check({
      [HOST_ENTRY]: `import { Config } from './host/config.ts'\nexport { Config }`,
      'src/host/config.ts': `
        import z from '@deepseek-ai/schemastery'
        export const Config = z.object({})
      `,
    }).violations,
    [],
  )
  assertViolation(
    {
      [HOST_ENTRY]: `import { schema } from './host/other.ts'\nexport const value = schema`,
      'src/host/other.ts': `
        import z from '@deepseek-ai/schemastery'
        export const schema = z.object({})
      `,
    },
    'external-runtime',
    /'@deepseek-ai\/schemastery' is not allowed in the host half/,
  )
  assertViolation(
    {
      [CLIENT_ENTRY]: `
        import z from '@deepseek-ai/schemastery'
        export const schema = z.object({})
      `,
    },
    'external-runtime',
    /'@deepseek-ai\/schemastery' is not allowed in the client half/,
  )
})

test('browser TSX resolves explicit, extensionless and index specifiers', () => {
  const report = check({
    [HOST_ENTRY]: `export const inject = []\nexport function apply(): void {}`,
    [CLIENT_ENTRY]: `
      import { PanelView } from './client/panel/PanelView.tsx'
      import { Toolbar } from './client/panel/Toolbar'
      import { Body } from './client/panel/parts'
      export function apply(): unknown { return [PanelView(), Toolbar(), Body()] }
    `,
    'src/client/panel/PanelView.tsx': `
      import * as React from 'react'
      export function PanelView(): React.ReactElement { return <div>panel</div> }
    `,
    'src/client/panel/Toolbar.tsx': `
      import * as React from 'react'
      export function Toolbar(): React.ReactElement { return <button type="button">go</button> }
    `,
    'src/client/panel/parts/index.tsx': `
      import * as React from 'react'
      export function Body(): React.ReactElement { return <><span>body</span></> }
    `,
  })
  assert.deepEqual(report.violations, [])
  for (const module of ['PanelView.tsx', 'Toolbar.tsx', 'parts/index.tsx']) {
    assert.ok(report.modules.includes(`src/client/panel/${module}`), `${module} is scanned`)
  }
})

test('the parser picks ScriptKind by extension, so JSX is not read as a type assertion', () => {
  // The `.ts` fixture only parses with ScriptKind.TS; the `.tsx` dynamic import
  // is only reached inside JSX with ScriptKind.TSX. Both edges must be seen.
  const report = check({
    [CLIENT_ENTRY]: `
      import { View } from './client/panel/View.tsx'
      import { asNumber } from './client/git/cast.ts'
      export function apply(): unknown { return [View(), asNumber('1')] }
    `,
    'src/client/panel/View.tsx': `
      import * as React from 'react'
      export function View(): React.ReactElement {
        return <div>{void import('./lazy.ts').then((module) => module.lazy())}</div>
      }
    `,
    'src/client/panel/lazy.ts': `
      import { View } from './View.tsx'
      export function lazy(): unknown { return View }
    `,
    'src/client/git/cast.ts': `
      export function asNumber(value: unknown): number { return <number>value }
    `,
  })
  // Parsed as TSX, `<number>value` would be a JSX element and trigger the
  // missing-classic-factory rule. It must stay a type assertion in `.ts`.
  assert.equal(
    report.violations.filter((violation) => violation.rule === 'jsx-binding').length,
    0,
    JSON.stringify(report.violations),
  )
  assert.ok(
    report.violations.some(
      (violation) =>
        violation.rule === 'runtime-cycle' &&
        /src\/client\/panel\/View\.tsx -> src\/client\/panel\/lazy\.ts -> src\/client\/panel\/View\.tsx/.test(
          violation.message,
        ),
    ),
    JSON.stringify(report.violations),
  )
})

test('a runtime cycle through TSX is reported with its complete path', () => {
  assertViolation(
    {
      [CLIENT_ENTRY]: `import { first } from './client/panel/first.tsx'\nexport const value = first`,
      'src/client/panel/first.tsx': `
        import * as React from 'react'
        import { second } from './second.ts'
        export function first(): React.ReactElement { return <div>{second()}</div> }
      `,
      'src/client/panel/second.ts': `
        import { first } from './first.tsx'
        export function second(): unknown { return first }
      `,
    },
    'runtime-cycle',
    /src\/client\/panel\/first\.tsx -> src\/client\/panel\/second\.ts -> src\/client\/panel\/first\.tsx/,
  )
})

test('an orphaned TSX module is rejected while its type-only sibling is exempt', () => {
  const report = check({
    [HOST_ENTRY]: `export const inject = []\nexport function apply(): void {}`,
    [CLIENT_ENTRY]: `
      import * as React from 'react'
      export const element = React.createElement('div')
    `,
    'src/client/panel/Orphan.tsx': `
      import * as React from 'react'
      export function Orphan(): React.ReactElement { return <div /> }
    `,
    'src/client/panel/orphan-types.ts': `export interface OrphanProps { readonly id: string }`,
  })
  const orphans = report.violations.filter((violation) => violation.rule === 'orphan-module')
  assert.ok(
    orphans.some((violation) => /panel\/Orphan\.tsx/.test(violation.message)),
    JSON.stringify(report.violations),
  )
  assert.ok(!orphans.some((violation) => /orphan-types\.ts/.test(violation.message)))
})

test('a TSX module is fenced by the runtime half and the external allowlist', () => {
  assertViolation(
    {
      [HOST_ENTRY]: `
        import { View } from './client/panel/View.tsx'
        export function apply(): unknown { return View() }
      `,
      'src/client/panel/View.tsx': `
        import * as React from 'react'
        export function View(): React.ReactElement { return <div /> }
      `,
    },
    'cross-runtime',
    /src\/host-entry\.ts -> src\/client\/panel\/View\.tsx \(runtime import/,
  )
  assertViolation(
    {
      [CLIENT_ENTRY]: `import { View } from './client/panel/View.tsx'\nexport const view = View`,
      'src/client/panel/View.tsx': `
        import * as React from 'react'
        import { readFile } from 'node:fs/promises'
        export function View(): React.ReactElement { return <div>{String(readFile)}</div> }
      `,
    },
    'external-runtime',
    /'node:fs\/promises' is not allowed in the client half/,
  )
})

test('TSX requires the classic React binding and rejects the automatic runtime', () => {
  const allowed = check({
    [CLIENT_ENTRY]: `import { View } from './client/panel/View.tsx'\nexport const view = View`,
    'src/client/panel/View.tsx': `
      import * as React from 'react'
      export function View(): React.ReactElement { return <div>ok</div> }
    `,
  })
  assert.deepEqual(allowed.violations, [])

  const missing = check({
    [CLIENT_ENTRY]: `import { View } from './client/panel/View.tsx'\nexport const view = View`,
    'src/client/panel/View.tsx': `
      import { createElement } from 'react'
      export function View(): unknown { return <div>{createElement('b')}</div> }
    `,
  })
  assert.ok(
    missing.violations.some(
      (violation) =>
        violation.rule === 'jsx-binding' &&
        /add `import \* as React from 'react'`/.test(violation.message),
    ),
    JSON.stringify(missing.violations),
  )

  const typeOnly = check({
    [CLIENT_ENTRY]: `import { view } from './client/panel/View.tsx'\nexport const element = view`,
    'src/client/panel/View.tsx': `
      import type * as React from 'react'
      export const view = <div>ok</div>
    `,
  })
  assert.ok(typeOnly.violations.some((violation) => violation.rule === 'jsx-binding'))

  const automatic = check({
    [CLIENT_ENTRY]: `import { view } from './client/panel/View.tsx'\nexport const element = view`,
    'src/client/panel/View.tsx': `
      import { jsx } from 'react/jsx-runtime'
      export const view = jsx('div', {})
    `,
  })
  assert.ok(
    automatic.violations.some(
      (violation) =>
        violation.rule === 'jsx-binding' && /automatic JSX runtime/.test(violation.message),
    ),
    JSON.stringify(automatic.violations),
  )
  assert.ok(
    automatic.violations.some(
      (violation) =>
        violation.rule === 'external-runtime' &&
        /'react\/jsx-runtime' is not allowed in the client half/.test(violation.message),
    ),
    JSON.stringify(automatic.violations),
  )
})

test('the pure zone includes the surfaces state module and keeps React and requests out', () => {
  const valid = check({
    [CLIENT_ENTRY]: `
      import { initialSurfaces } from './client/panel/surfaces.ts'
      export const state = initialSurfaces
    `,
    'src/client/panel/surfaces.ts': `export const initialSurfaces = { menu: null }`,
  })
  assert.deepEqual(valid.violations, [])

  assertViolation(
    {
      [CLIENT_ENTRY]: `
        import { initialSurfaces } from './client/panel/surfaces.ts'
        export const state = initialSurfaces
      `,
      'src/client/panel/surfaces.ts': `
        import { createElement } from 'react'
        export const initialSurfaces = createElement('div')
      `,
    },
    'pure-dependency',
    /panel\/surfaces\.ts.*runtime dependency on 'react'/,
  )
  assertViolation(
    {
      [CLIENT_ENTRY]: `
        import { initialSurfaces } from './client/panel/surfaces.ts'
        export const state = initialSurfaces
      `,
      'src/client/panel/surfaces.ts': `
        import { toFailure } from '../data/caller.ts'
        export const initialSurfaces = toFailure(null)
      `,
      'src/client/data/caller.ts': `export function toFailure(error: unknown): unknown { return error }`,
    },
    'pure-dependency',
    /panel\/surfaces\.ts.*data\/caller\.ts/,
  )
  // The pure set is keyed by module identity, not by the `.ts` spelling: a
  // future `.tsx` rename must not become an escape hatch for React.
  assertViolation(
    {
      [CLIENT_ENTRY]: `
        import { label } from './client/panel/scroll.tsx'
        export const value = label
      `,
      'src/client/panel/scroll.tsx': `
        import * as React from 'react'
        export const label = <div>scroll</div>
      `,
    },
    'pure-dependency',
    /panel\/scroll\.tsx.*runtime dependency on 'react'/,
  )
})

test('views receive the request layer only as types, while hooks may own the caller', () => {
  const allowed = check({
    [CLIENT_ENTRY]: `
      import { View } from './client/panel/views/View.tsx'
      import { useThing } from './client/panel/hooks/useThing.ts'
      export const all = [View, useThing]
    `,
    'src/client/panel/views/View.tsx': `
      import * as React from 'react'
      import type { RpcCall } from '../../data/caller.ts'
      export interface ViewProps { readonly call?: RpcCall }
      export function View(): React.ReactElement { return <div>view</div> }
    `,
    'src/client/panel/hooks/useThing.ts': `
      import { toFailure } from '../../data/caller.ts'
      export function useThing(): unknown { return toFailure(null) }
    `,
    'src/client/data/caller.ts': `
      export interface RpcCall { (op: string): Promise<unknown> }
      export function toFailure(error: unknown): unknown { return error }
    `,
  })
  assert.deepEqual(allowed.violations, [])

  assertViolation(
    {
      [CLIENT_ENTRY]: `import { View } from './client/panel/views/View.tsx'\nexport const view = View`,
      'src/client/panel/views/View.tsx': `
        import * as React from 'react'
        import { toFailure } from '../../data/caller.ts'
        export function View(): React.ReactElement { return <div>{String(toFailure)}</div> }
      `,
      'src/client/data/caller.ts': `export function toFailure(error: unknown): unknown { return error }`,
    },
    'view-request',
    /views\/View\.tsx.*imports the request layer src\/client\/data\/caller\.ts at runtime/,
  )
})

test('the pure zone includes the shared async guard scopes and keeps React out', () => {
  assert.deepEqual(
    check({
      [CLIENT_ENTRY]: `
        import { createTokenScope } from './client/panel/async-guard.ts'
        import { useRequestGuard } from './client/panel/hooks/guards.ts'
        export const all = [createTokenScope, useRequestGuard]
      `,
      'src/client/panel/async-guard.ts': `export function createTokenScope(): { begin(): number } { return { begin: () => 1 } }`,
      'src/client/panel/hooks/guards.ts': `
        import { useRef } from 'react'
        import { createTokenScope } from '../async-guard.ts'
        export function useRequestGuard(): unknown {
          const scope = useRef(createTokenScope())
          return scope.current
        }
      `,
    }).violations,
    [],
  )

  assertViolation(
    {
      [CLIENT_ENTRY]: `import { createTokenScope } from './client/panel/async-guard.ts'\nexport const scope = createTokenScope`,
      'src/client/panel/async-guard.ts': `
        import { useRef } from 'react'
        export function createTokenScope(): unknown { return useRef(0) }
      `,
    },
    'pure-dependency',
    /panel\/async-guard\.ts.*runtime dependency on 'react'/,
  )
})

test('the pure zone includes the menu command tables and the list transitions', () => {
  assert.deepEqual(
    check({
      [CLIENT_ENTRY]: `
        import { runCommand } from './client/panel/commands/run.ts'
        import { scmListsReducer } from './client/panel/scm-lists.ts'
        export const all = [runCommand, scmListsReducer]
      `,
      'src/client/panel/commands/run.ts': `
        import { allows } from './predicates.ts'
        export function runCommand(): boolean { return allows() }
      `,
      'src/client/panel/commands/predicates.ts': `export function allows(): boolean { return true }`,
      'src/client/panel/scm-lists.ts': `export function scmListsReducer(): number { return 0 }`,
    }).violations,
    [],
  )

  assertViolation(
    {
      [CLIENT_ENTRY]: `import { runCommand } from './client/panel/commands/run.ts'\nexport const run = runCommand`,
      'src/client/panel/commands/run.ts': `
        import { useRef } from 'react'
        export function runCommand(): unknown { return useRef(0) }
      `,
    },
    'pure-dependency',
    /panel\/commands\/run\.ts.*runtime dependency on 'react'/,
  )

  assertViolation(
    {
      [CLIENT_ENTRY]: `import { scmListsReducer } from './client/panel/scm-lists.ts'\nexport const reduce = scmListsReducer`,
      'src/client/panel/scm-lists.ts': `
        import { toFailure } from '../data/caller.ts'
        export function scmListsReducer(): unknown { return toFailure(null) }
      `,
      'src/client/data/caller.ts': `export function toFailure(error: unknown): unknown { return error }`,
    },
    'pure-dependency',
    /panel\/scm-lists\.ts.*data\/caller\.ts/,
  )
})

test('panel submodules cannot depend on the GitPanel entry at runtime', () => {
  const allowed = check({
    [CLIENT_ENTRY]: `
      import { GitPanel } from './client/panel/GitPanel.tsx'
      import { useThing } from './client/panel/hooks/useThing.ts'
      export const all = [GitPanel, useThing]
    `,
    'src/client/panel/GitPanel.tsx': `
      import * as React from 'react'
      export interface GitPanelProps { readonly id: string }
      export function GitPanel(): React.ReactElement { return <div>panel</div> }
    `,
    'src/client/panel/hooks/useThing.ts': `
      import type { GitPanelProps } from '../GitPanel.tsx'
      export function useThing(): GitPanelProps | undefined { return undefined }
    `,
  })
  assert.deepEqual(allowed.violations, [])

  assertViolation(
    {
      [CLIENT_ENTRY]: `
        import { GitPanel } from './client/panel/GitPanel.tsx'
        import { useThing } from './client/panel/hooks/useThing.ts'
        export const all = [GitPanel, useThing]
      `,
      'src/client/panel/GitPanel.tsx': `
        import * as React from 'react'
        export function GitPanel(): React.ReactElement { return <div>panel</div> }
      `,
      'src/client/panel/hooks/useThing.ts': `
        import { GitPanel } from '../GitPanel.tsx'
        export function useThing(): unknown { return GitPanel }
      `,
    },
    'panel-entry',
    /hooks\/useThing\.ts.*imports the GitPanel entry src\/client\/panel\/GitPanel\.tsx at runtime/,
  )
})

test('a small hook module and a lean assembly entry pass the governance rules', () => {
  assert.deepEqual(
    check({
      [CLIENT_ENTRY]: `import { GitPanel } from './client/panel/GitPanel.tsx'\nexport const panel = GitPanel`,
      'src/client/panel/GitPanel.tsx': `
        import * as React from 'react'
        import { useThing } from './hooks/useThing.ts'
        export function GitPanel(): React.ReactElement {
          return <div>{useThing()}</div>
        }
      `,
      'src/client/panel/hooks/useThing.ts': `
        import { useRef } from 'react'
        export function useThing(): number {
          const value = useRef(0)
          return value.current
        }
      `,
    }).violations,
    [],
  )
})

test('a hook outside the exception list may not read mounted itself', () => {
  assertViolation(
    {
      [CLIENT_ENTRY]: `import { useThing } from './client/panel/hooks/useThing.ts'\nexport const thing = useThing`,
      'src/client/panel/hooks/useThing.ts': `
        import type { PanelRefs } from '../menu.ts'
        import { useRef } from 'react'
        export function useThing(refs: PanelRefs): boolean {
          const value = useRef(true)
          return refs.mounted.current && value.current
        }
      `,
    },
    'hook-guard',
    /src\/client\/panel\/hooks\/useThing\.ts:\d+ reads `mounted` directly; take it from src\/client\/panel\/hooks\/guards\.ts/,
  )
})

test('an excepted hook module keeps reading mounted without a violation', () => {
  assert.deepEqual(
    check({
      [CLIENT_ENTRY]: `import { useRepoStatus } from './client/panel/hooks/useRepoStatus.ts'\nexport const status = useRepoStatus`,
      'src/client/panel/hooks/useRepoStatus.ts': `
        import type { PanelRefs } from '../menu.ts'
        import { useRef } from 'react'
        export function useRepoStatus(refs: PanelRefs): boolean {
          const value = useRef(true)
          return refs.mounted.current && value.current
        }
      `,
    }).violations,
    [],
  )
})

test('a hook module over the line limit is rejected', () => {
  const padding = Array.from({ length: 320 }, (_value, index) => `const pad${index} = ${index}`)
  assertViolation(
    {
      [CLIENT_ENTRY]: `import { pad } from './client/panel/hooks/useThing.ts'\nexport const value = pad`,
      'src/client/panel/hooks/useThing.ts': `export const pad = 1\n${padding.join('\n')}\n`,
    },
    'hook-size',
    /src\/client\/panel\/hooks\/useThing\.ts is 321 lines; the hook module limit is 300/,
  )
})

test('a function over the line limit is rejected', () => {
  const body = Array.from({ length: 160 }, (_value, index) => `  const step${index} = ${index}`)
  assertViolation(
    {
      [CLIENT_ENTRY]: `import { useBig } from './client/panel/hooks/useThing.ts'\nexport const value = useBig`,
      'src/client/panel/hooks/useThing.ts': `export function useBig(): number {\n${body.join('\n')}\n  return 0\n}\n`,
    },
    'hook-size',
    /function useBig is 163 lines; the limit is 150/,
  )
})

test('a hook returning more members than the limit is rejected', () => {
  const members = Array.from({ length: 13 }, (_value, index) => `member${index}: ${index}`)
  assertViolation(
    {
      [CLIENT_ENTRY]: `import { useWide } from './client/panel/hooks/useThing.ts'\nexport const value = useWide`,
      'src/client/panel/hooks/useThing.ts': `export function useWide(): Record<string, number> {\n  return { ${members.join(', ')} }\n}\n`,
    },
    'hook-size',
    /hook useWide returns 13 members; the limit is 12/,
  )
})

test('the panel assembly entry may not call more hooks than its recorded count', () => {
  const calls = Array.from(
    { length: PANEL_ASSEMBLY_CALLS + 1 },
    (_value, index) => `useHook${index}()`,
  )
  assertViolation(
    {
      [CLIENT_ENTRY]: `import { GitPanel } from './client/panel/GitPanel.tsx'\nexport const panel = GitPanel`,
      'src/client/panel/GitPanel.tsx': `
        import * as React from 'react'
        export function GitPanel(): React.ReactElement {
          return <div>{${calls.join(', ')}}</div>
        }
      `,
    },
    'panel-assembly',
    new RegExp(
      `calls ${PANEL_ASSEMBLY_CALLS + 1} hooks directly; the assembly limit is ${PANEL_ASSEMBLY_CALLS}`,
    ),
  )
})

test('the hook baseline records only modules that still exceed the default limits', async () => {
  const files = new Map<string, string>()
  await collectSources(path.join(root, 'src'), 'src/', files)
  const shapes = new Map<string, ReturnType<typeof measureHookShape>>()
  for (const [file, source] of files) {
    const shape = measureHookShape(file, source)
    if (shape !== undefined) shapes.set(file, shape)
  }

  for (const [file, limit] of Object.entries(HOOK_MODULE_LINES)) {
    const shape = shapes.get(file)
    assert.ok(shape !== undefined, `${file} is baselined but no longer a measured module`)
    assert.ok(
      shape.moduleLines > HOOK_LIMITS.moduleLines,
      `${file} fits the default module limit; delete its baseline entry`,
    )
    assert.ok(shape.moduleLines <= limit, `${file} grew past its recorded ${limit} lines`)
  }
  for (const [file, limit] of Object.entries(HOOK_FUNCTION_LINES)) {
    const shape = shapes.get(file)
    assert.ok(shape !== undefined, `${file} is baselined but no longer a measured module`)
    assert.ok(shape.longestFunction !== undefined, `${file} has no function to baseline`)
    assert.ok(
      shape.longestFunction.lines > HOOK_LIMITS.functionLines,
      `${file} fits the default function limit; delete its baseline entry`,
    )
    assert.ok(
      shape.longestFunction.lines <= limit,
      `${file} grew past its recorded ${limit}-line function`,
    )
  }
  for (const [file, limit] of Object.entries(HOOK_RETURN_MEMBERS)) {
    const shape = shapes.get(file)
    assert.ok(shape !== undefined, `${file} is baselined but no longer a measured module`)
    assert.ok(shape.widestReturn !== undefined, `${file} has no hook return to baseline`)
    assert.ok(
      shape.widestReturn.members > HOOK_LIMITS.returnMembers,
      `${file} fits the default return limit; delete its baseline entry`,
    )
    assert.ok(
      shape.widestReturn.members <= limit,
      `${file} grew past its recorded ${limit} returned members`,
    )
  }
  for (const file of MOUNTED_EXCEPTIONS) {
    const shape = shapes.get(file)
    assert.ok(shape !== undefined, `${file} is excepted but no longer a measured module`)
    if (file === GUARDS_MODULE) continue
    assert.ok(
      shape.mountedLines.length > 0,
      `${file} no longer reads \`mounted\`; delete its exception entry`,
    )
  }
  for (const file of shapes.keys()) {
    assert.ok(isHookModule(file) || isPanelAssembly(file), `${file} should not be measured`)
  }
})
