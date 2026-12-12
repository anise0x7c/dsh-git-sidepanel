/**
 * Pure architecture checks over a virtual `src` file map.
 *
 * The checker parses every TypeScript or browser TSX module with the project's
 * own TypeScript compiler and the matching `ScriptKind`, so JSX is never
 * misread as an angle-bracket type assertion (or the reverse). Static imports,
 * re-exports and literal dynamic `import()`/`require` calls form the runtime
 * graph, including the extensionless and `index` spellings that resolve to a
 * local `.tsx`. Under `verbatimModuleSyntax`, a whole-clause `import type`/
 * `export type` is erased, while an inline `{ type X }` specifier still emits
 * an empty import/re-export and therefore keeps the runtime module edge. A TSX
 * module that uses JSX must bind the classic factory (`import * as React from
 * 'react'`); the automatic `react/jsx-runtime` request is rejected everywhere.
 * The real file system is read by the caller, so the rules stay deterministic
 * and directly testable.
 *
 * The rules mirror the documented module boundaries: one runtime cycle-free
 * graph per distribution entry, isolated Host/browser halves, type-only shared
 * wire declarations, a small pure client zone, one-directional panel/view
 * ownership and no unreachable executable modules. The hook governance rules
 * (`hook-guard`, `hook-size`, `panel-assembly`) keep the panel hooks small and
 * route their asynchronous guards through one module; they ratchet against
 * `hook-baseline.ts` instead of failing the existing tree.
 */

import { isBuiltin } from 'node:module'
import path from 'node:path'
import * as ts from 'typescript'
import {
  GUARDS_MODULE,
  HOOK_FUNCTION_LINES,
  HOOK_LIMITS,
  HOOK_MODULE_LINES,
  HOOK_RETURN_MEMBERS,
  MOUNTED_EXCEPTIONS,
  PANEL_ASSEMBLY_CALLS,
} from './hook-baseline.ts'
import { isHookModule, isPanelAssembly, measureHookShape } from './hook-shape.ts'

/** Virtual path of the distribution Host entry. */
export const HOST_ENTRY = 'src/host-entry.ts'
/** Virtual path of the distribution browser entry. */
export const CLIENT_ENTRY = 'src/client-entry.ts'
/**
 * The bundle's non-React runtime request, resolved from the host's frozen
 * module table instead of being bundled.
 */
const HOST_PRIMITIVES_REQUEST = '@deepseek-ai/dsh-client-ui-primitives'
/**
 * The two guarded client modules allowed to borrow from that host entry: the
 * file-type glyph and the native Toast host that renders type-distinguished
 * notifications. Like the pure set, each keeps its identity when the browser
 * half renames it to `.tsx`.
 */
const HOST_PRIMITIVES_MODULES = new Set([
  'src/client/host-file-icon.ts',
  'src/client/toast/ToastHost.ts',
])
/**
 * The schema library the loader validates a plugin's configuration with. DSH
 * reads an exported `Config` through schemastery's own protocol, so the Host
 * half depends on it at runtime; only the configuration module may request it,
 * which keeps the one runtime dependency visible in one place.
 */
const HOST_SCHEMA_REQUEST = '@deepseek-ai/schemastery'
const HOST_SCHEMA_MODULES = new Set(['src/host/config.ts'])

/** Architecture rule a violation belongs to. */
export type ArchitectureRule =
  | 'cross-runtime'
  | 'dynamic-import'
  | 'external-runtime'
  | 'hook-guard'
  | 'hook-size'
  | 'jsx-binding'
  | 'orphan-module'
  | 'panel-assembly'
  | 'panel-entry'
  | 'pure-dependency'
  | 'runtime-cycle'
  | 'shared-runtime'
  | 'view-request'

/** One rejected source dependency or module. */
export interface ArchitectureViolation {
  /** Rule that rejected the source. */
  readonly rule: ArchitectureRule
  /** Human-readable diagnostic naming the offending modules. */
  readonly message: string
}

/** Result of checking one virtual source tree. */
export interface ArchitectureReport {
  /** Rejected dependencies and modules. Empty when the tree is valid. */
  readonly violations: readonly ArchitectureViolation[]
  /** Module paths considered by the checker, sorted. */
  readonly modules: readonly string[]
}

type Half = 'client' | 'host' | 'other' | 'shared'
type DependencyKind = 'runtime' | 'type'

interface ParsedDependency {
  readonly specifier: string
  readonly kind: DependencyKind
  readonly line: number
}

interface InvalidDynamicImport {
  readonly expression: string
  readonly line: number
}

interface ParsedModule {
  readonly dependencies: readonly ParsedDependency[]
  readonly executable: readonly string[]
  readonly invalidImports: readonly InvalidDynamicImport[]
  /** First line carrying JSX, or `undefined` when the module is plain TS. */
  readonly jsxLine: number | undefined
  /** Whether the module imports the classic React factory as a namespace value. */
  readonly classicReact: boolean
}

interface ModuleDependency extends ParsedDependency {
  readonly target?: string
  readonly external: boolean
  readonly resource: boolean
}

interface ModuleRecord {
  readonly path: string
  readonly half: Half
  readonly dependencies: readonly ModuleDependency[]
  readonly runtimeTargets: readonly string[]
  readonly executable: readonly string[]
  readonly hasRuntimeCode: boolean
}

/**
 * Check a virtual source tree against the architecture rules.
 * @param files - virtual path (`src/...`, forward slashes) to TypeScript source.
 * @returns every violation and the modules the checker considered.
 */
export function validateArchitecture(files: ReadonlyMap<string, string>): ArchitectureReport {
  const sources = new Map<string, string>()
  for (const [file, source] of files) {
    const normalized = normalizePath(file)
    if (
      (normalized.endsWith('.ts') || normalized.endsWith('.tsx')) &&
      !normalized.endsWith('.d.ts')
    ) {
      sources.set(normalized, source)
    }
  }

  const modulePaths = new Set(sources.keys())
  const records = new Map<string, ModuleRecord>()
  const violations: ArchitectureViolation[] = []
  const sharedModules = new Set([...modulePaths].filter((file) => halfOf(file) === 'shared'))

  for (const file of [...sources.keys()].sort()) {
    const parsed = parseModule(file, sources.get(file) ?? '')
    for (const invalid of parsed.invalidImports) {
      violations.push({
        rule: 'dynamic-import',
        message: `${file}:${invalid.line} has a non-literal ${invalid.expression} that cannot be checked`,
      })
    }
    if (parsed.jsxLine !== undefined && !parsed.classicReact) {
      violations.push({
        rule: 'jsx-binding',
        message: `${file}:${parsed.jsxLine} uses JSX without the classic factory; add \`import * as React from 'react'\``,
      })
    }
    for (const dependency of parsed.dependencies) {
      if (isAutomaticJsxRuntime(dependency.specifier)) {
        violations.push({
          rule: 'jsx-binding',
          message: `${file}:${dependency.line} imports '${dependency.specifier}'; the automatic JSX runtime is not allowed`,
        })
      }
    }
    const dependencies = parsed.dependencies.map((dependency) => ({
      ...dependency,
      ...resolveDependency(file, dependency.specifier, modulePaths),
    }))
    records.set(file, {
      path: file,
      half: halfOf(file),
      dependencies,
      runtimeTargets: [
        ...new Set(
          dependencies
            .filter((dependency) => dependency.kind === 'runtime' && dependency.target)
            .map((dependency) => dependency.target as string),
        ),
      ],
      executable: parsed.executable,
      hasRuntimeCode:
        parsed.executable.length > 0 ||
        dependencies.some((dependency) => dependency.kind === 'runtime'),
    })
  }

  for (const record of records.values()) {
    violations.push(...checkDependencies(record, records, sharedModules))
  }
  for (const [file, source] of sources) {
    violations.push(...checkHookShape(file, source))
  }
  violations.push(...checkCycles(records))
  violations.push(...checkOrphans(records))

  return {
    violations: dedupe(
      violations.sort((left, right) =>
        left.rule === right.rule
          ? left.message.localeCompare(right.message)
          : left.rule.localeCompare(right.rule),
      ),
    ),
    modules: [...modulePaths].sort(),
  }
}

function normalizePath(file: string): string {
  const unix = file.replaceAll('\\', '/')
  return path.posix.normalize(unix.startsWith('./') ? unix.slice(2) : unix)
}

function halfOf(file: string): Half {
  if (file === HOST_ENTRY || file.startsWith('src/host/')) return 'host'
  if (file === CLIENT_ENTRY || file.startsWith('src/client/')) return 'client'
  if (file.startsWith('src/shared/')) return 'shared'
  return 'other'
}

/**
 * Designated pure client modules. Their runtime imports may only reach another
 * pure module; erased type imports and declarations stay unrestricted.
 */
const PURE_CLIENT_MODULES = new Set([
  'src/client/constants.ts',
  'src/client/panel/async-guard.ts',
  'src/client/panel/change-groups.ts',
  'src/client/panel/scroll.ts',
  'src/client/panel/scm-lists.ts',
  'src/client/panel/surfaces.ts',
  'src/client/panel/split.ts',
])

/** The pure-state module keeps its identity when a future migration renames it. */
function asTypeScriptPath(file: string): string {
  return file.endsWith('.tsx') ? `${file.slice(0, -'.tsx'.length)}.ts` : file
}

function isPureClientModule(file: string): boolean {
  return (
    file.startsWith('src/client/git/') ||
    file.startsWith('src/client/locale/') ||
    file.startsWith('src/client/panel/commands/') ||
    PURE_CLIENT_MODULES.has(asTypeScriptPath(file))
  )
}

function resolveDependency(
  from: string,
  specifier: string,
  modules: ReadonlySet<string>,
): Pick<ModuleDependency, 'resource' | 'target' | 'external'> {
  if (!specifier.startsWith('.')) {
    return { external: true, resource: false }
  }
  if (specifier.endsWith('.css')) {
    return { external: false, resource: true }
  }
  const base = path.posix.join(path.posix.dirname(from), specifier)
  for (const candidate of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}/index.ts`,
    `${base}/index.tsx`,
  ]) {
    if (modules.has(candidate)) return { external: false, resource: false, target: candidate }
  }
  return { external: false, resource: false }
}

function scriptKindOf(file: string): ts.ScriptKind {
  return file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
}

function isAutomaticJsxRuntime(specifier: string): boolean {
  return specifier === 'react/jsx-runtime' || specifier === 'react/jsx-dev-runtime'
}

function parseModule(file: string, source: string): ParsedModule {
  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    scriptKindOf(file),
  )
  const dependencies: ParsedDependency[] = []
  const invalidImports: InvalidDynamicImport[] = []
  const executable: string[] = []
  let jsxLine: number | undefined
  let classicReact = false

  for (const statement of sourceFile.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteralLike(statement.moduleSpecifier)) {
      dependencies.push({
        specifier: statement.moduleSpecifier.text,
        kind: importKind(statement),
        line: lineOf(sourceFile, statement),
      })
      if (statement.moduleSpecifier.text === 'react' && !statement.importClause?.isTypeOnly) {
        const bindings = statement.importClause?.namedBindings
        if (
          bindings !== undefined &&
          ts.isNamespaceImport(bindings) &&
          bindings.name.text === 'React'
        ) {
          classicReact = true
        }
      }
    } else if (
      ts.isExportDeclaration(statement) &&
      statement.moduleSpecifier !== undefined &&
      ts.isStringLiteralLike(statement.moduleSpecifier)
    ) {
      dependencies.push({
        specifier: statement.moduleSpecifier.text,
        kind: exportKind(statement),
        line: lineOf(sourceFile, statement),
      })
    } else if (
      ts.isImportEqualsDeclaration(statement) &&
      ts.isExternalModuleReference(statement.moduleReference) &&
      ts.isStringLiteralLike(statement.moduleReference.expression)
    ) {
      dependencies.push({
        specifier: statement.moduleReference.expression.text,
        kind: statement.isTypeOnly ? 'type' : 'runtime',
        line: lineOf(sourceFile, statement),
      })
    } else if (!isErasedDeclaration(statement)) {
      executable.push(statementName(statement))
    }
  }

  const visit = (node: ts.Node): void => {
    if (
      jsxLine === undefined &&
      (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node))
    ) {
      jsxLine = lineOf(sourceFile, node)
    }
    if (ts.isCallExpression(node)) {
      const imported = node.expression.kind === ts.SyntaxKind.ImportKeyword
      const required = ts.isIdentifier(node.expression) && node.expression.text === 'require'
      if (imported || required) {
        const argument = node.arguments[0]
        if (argument !== undefined && ts.isStringLiteralLike(argument)) {
          dependencies.push({
            specifier: argument.text,
            kind: 'runtime',
            line: lineOf(sourceFile, node),
          })
        } else {
          invalidImports.push({
            expression: imported ? 'dynamic import' : 'require call',
            line: lineOf(sourceFile, node),
          })
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)

  return { classicReact, dependencies, executable, invalidImports, jsxLine }
}

function importKind(node: ts.ImportDeclaration): DependencyKind {
  return node.importClause?.isTypeOnly === true ? 'type' : 'runtime'
}

function exportKind(node: ts.ExportDeclaration): DependencyKind {
  return node.isTypeOnly ? 'type' : 'runtime'
}

function isErasedDeclaration(node: ts.Statement): boolean {
  if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) return true
  if (ts.isEmptyStatement(node)) return true
  if (ts.isImportEqualsDeclaration(node)) return node.isTypeOnly
  if (ts.isExportDeclaration(node)) {
    return node.moduleSpecifier === undefined || exportKind(node) === 'type'
  }
  const modifiers = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined
  return modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.DeclareKeyword) ?? false
}

function statementName(node: ts.Statement): string {
  if (ts.isVariableStatement(node)) {
    const first = node.declarationList.declarations[0]
    if (first !== undefined && ts.isIdentifier(first.name)) return first.name.text
  }
  const name = (node as unknown as { readonly name?: ts.DeclarationName }).name
  if (name !== undefined && ts.isIdentifier(name)) return name.text
  return ts.SyntaxKind[node.kind]
}

function lineOf(file: ts.SourceFile, node: ts.Node): number {
  return file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1
}

/**
 * Check one module against the hook governance rules. A hook module may not
 * grow past its recorded shape, a hook outside the exception list may not read
 * `mounted` itself, and the panel assembly entry may not call more hooks than
 * its recorded count.
 * @param file - virtual module path.
 * @param source - module source.
 * @returns every governance violation of this module.
 */
function checkHookShape(file: string, source: string): ArchitectureViolation[] {
  const shape = measureHookShape(file, source)
  if (shape === undefined) return []
  const violations: ArchitectureViolation[] = []

  if (isHookModule(file)) {
    if (!MOUNTED_EXCEPTIONS.includes(file)) {
      for (const line of shape.mountedLines) {
        violations.push({
          rule: 'hook-guard',
          message: `${file}:${line} reads \`mounted\` directly; take it from ${GUARDS_MODULE}`,
        })
      }
    }

    const moduleLimit = HOOK_MODULE_LINES[file] ?? HOOK_LIMITS.moduleLines
    if (shape.moduleLines > moduleLimit) {
      violations.push({
        rule: 'hook-size',
        message: `${file} is ${shape.moduleLines} lines; the hook module limit is ${moduleLimit}`,
      })
    }

    const longest = shape.longestFunction
    const functionLimit = HOOK_FUNCTION_LINES[file] ?? HOOK_LIMITS.functionLines
    if (longest !== undefined && longest.lines > functionLimit) {
      violations.push({
        rule: 'hook-size',
        message: `${file}:${longest.line} function ${longest.name} is ${longest.lines} lines; the limit is ${functionLimit}`,
      })
    }

    const widest = shape.widestReturn
    const returnLimit = HOOK_RETURN_MEMBERS[file] ?? HOOK_LIMITS.returnMembers
    if (widest !== undefined && widest.members > returnLimit) {
      violations.push({
        rule: 'hook-size',
        message: `${file}:${widest.line} hook ${widest.name} returns ${widest.members} members; the limit is ${returnLimit}`,
      })
    }
  }

  if (isPanelAssembly(file) && shape.hookCalls > PANEL_ASSEMBLY_CALLS) {
    violations.push({
      rule: 'panel-assembly',
      message: `${file} calls ${shape.hookCalls} hooks directly; the assembly limit is ${PANEL_ASSEMBLY_CALLS}`,
    })
  }

  return violations
}

function checkDependencies(
  record: ModuleRecord,
  records: ReadonlyMap<string, ModuleRecord>,
  sharedModules: ReadonlySet<string>,
): ArchitectureViolation[] {
  const violations: ArchitectureViolation[] = []
  for (const dependency of record.dependencies) {
    const source = `${record.path}:${dependency.line}`
    if (dependency.target !== undefined) {
      const target = records.get(dependency.target)
      if (
        target !== undefined &&
        ((record.half === 'host' && target.half === 'client') ||
          (record.half === 'client' && target.half === 'host'))
      ) {
        violations.push({
          rule: 'cross-runtime',
          message: `${source} imports across runtime halves: ${record.path} -> ${target.path} (${dependency.kind} import of '${dependency.specifier}')`,
        })
      }
      if (dependency.kind === 'runtime' && sharedModules.has(dependency.target)) {
        violations.push({
          rule: 'shared-runtime',
          message: `${source} imports type-only shared module ${dependency.target} as a runtime value`,
        })
      }
    }

    if (record.half === 'shared' && dependency.kind === 'runtime') {
      violations.push({
        rule: 'shared-runtime',
        message: `${source} type-only shared module has a runtime dependency on '${dependency.specifier}'`,
      })
    }

    if (dependency.kind !== 'runtime') continue

    if (isPureClientModule(record.path)) {
      const target = dependency.target
      if (target === undefined || !isPureClientModule(target)) {
        violations.push({
          rule: 'pure-dependency',
          message: `${source} pure client module ${record.path} has a runtime dependency on ${target ?? `'${dependency.specifier}'`}`,
        })
      }
    }

    if (dependency.target !== undefined) {
      if (isViewModule(record.path) && isRequestLayerModule(dependency.target)) {
        violations.push({
          rule: 'view-request',
          message: `${source} view module ${record.path} imports the request layer ${dependency.target} at runtime; receive the caller through a hook or props`,
        })
      }
      if (isPanelSubmodule(record.path) && isGitPanelEntry(dependency.target)) {
        violations.push({
          rule: 'panel-entry',
          message: `${source} panel submodule ${record.path} imports the GitPanel entry ${dependency.target} at runtime; invert the dependency or keep it type-only`,
        })
      }
    }

    if (record.half === 'host' || record.half === 'client') {
      const message = externalDiagnostic(record.half, dependency, record.path)
      if (message !== undefined) violations.push({ rule: 'external-runtime', message })
    }
  }

  if (record.half === 'shared') {
    for (const name of record.executable) {
      violations.push({
        rule: 'shared-runtime',
        message: `${record.path} type-only shared module has executable declaration '${name}'`,
      })
    }
  }
  return violations
}

/** Views own presentation; requests belong to the hooks that pass their results in. */
function isViewModule(file: string): boolean {
  return file.startsWith('src/client/panel/views/')
}

/** The single browser request layer (`data/caller.ts`). */
function isRequestLayerModule(file: string): boolean {
  return file.startsWith('src/client/data/')
}

/** The panel assembly entry that imports its submodules, never the other way. */
function isGitPanelEntry(file: string): boolean {
  return file === 'src/client/panel/GitPanel.ts' || file === 'src/client/panel/GitPanel.tsx'
}

function isPanelSubmodule(file: string): boolean {
  return file.startsWith('src/client/panel/') && !isGitPanelEntry(file)
}

function externalDiagnostic(
  half: Half,
  dependency: ModuleDependency,
  source: string,
): string | undefined {
  if (dependency.resource) {
    return half === 'client'
      ? undefined
      : `external runtime import '${dependency.specifier}' is not allowed in the Host half`
  }
  if (!dependency.external) return undefined
  if (half === 'host' && isBuiltin(dependency.specifier)) return undefined
  if (half === 'client' && dependency.specifier === 'react') return undefined
  if (
    half === 'host' &&
    HOST_SCHEMA_MODULES.has(asTypeScriptPath(source)) &&
    dependency.specifier === HOST_SCHEMA_REQUEST
  ) {
    return undefined
  }
  if (
    half === 'client' &&
    HOST_PRIMITIVES_MODULES.has(asTypeScriptPath(source)) &&
    dependency.specifier === HOST_PRIMITIVES_REQUEST
  ) {
    return undefined
  }
  return `external runtime import '${dependency.specifier}' is not allowed in the ${half} half`
}

function checkCycles(records: ReadonlyMap<string, ModuleRecord>): ArchitectureViolation[] {
  const violations: ArchitectureViolation[] = []
  const state = new Map<string, 'active' | 'done'>()
  const stack: string[] = []

  const visit = (file: string): void => {
    state.set(file, 'active')
    stack.push(file)
    for (const target of records.get(file)?.runtimeTargets ?? []) {
      if (state.get(target) === 'active') {
        const cycle = [...stack.slice(stack.indexOf(target)), target]
        violations.push({
          rule: 'runtime-cycle',
          message: `runtime cycle: ${cycle.join(' -> ')}`,
        })
      } else if (state.get(target) !== 'done') {
        visit(target)
      }
    }
    stack.pop()
    state.set(file, 'done')
  }

  for (const file of [...records.keys()].sort()) {
    if (state.get(file) === undefined) visit(file)
  }
  return violations
}

function checkOrphans(records: ReadonlyMap<string, ModuleRecord>): ArchitectureViolation[] {
  const reachable = new Set<string>()
  const queue = [HOST_ENTRY, CLIENT_ENTRY].filter((entry) => records.has(entry))
  while (queue.length > 0) {
    const file = queue.pop() as string
    if (reachable.has(file)) continue
    reachable.add(file)
    for (const target of records.get(file)?.runtimeTargets ?? []) {
      if (!reachable.has(target)) queue.push(target)
    }
  }

  return [...records.values()]
    .filter((record) => record.hasRuntimeCode && !reachable.has(record.path))
    .map((record) => ({
      rule: 'orphan-module' as const,
      message: `executable module ${record.path} is not reachable from ${HOST_ENTRY} or ${CLIENT_ENTRY}`,
    }))
}

function dedupe(violations: ArchitectureViolation[]): ArchitectureViolation[] {
  const seen = new Set<string>()
  return violations.filter((violation) => {
    const key = `${violation.rule}\n${violation.message}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
