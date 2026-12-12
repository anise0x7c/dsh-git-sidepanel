/**
 * Style architecture checks over a virtual `src` file map.
 *
 * The plugin's styles are authored as CSS modules: the build scopes every
 * class to its file and the component imports the class map. This checker makes
 * that contract explicit instead of relying on the `dshgg-` prefix and review:
 *
 * - one class has exactly one owner module;
 * - a rule's subject class lives in that same module, so a component's styles
 *   have one home;
 * - every stylesheet is assembled and imported by a component;
 * - every class a component reads exists, and every owned class is read;
 * - JSX does not bypass the map with a raw class name;
 * - `:global(...)` is reserved for the panel root;
 * - motion names are unique, and raw colors stay in the documented graph
 *   palette.
 *
 * The real tree is checked by `test/style-architecture.test.ts`; the rules are
 * written over a virtual map so intentional violations stay testable.
 */

import path from 'node:path'
import * as ts from 'typescript'

/** Rule a style violation belongs to. */
export type StyleArchitectureRule =
  | 'duplicate-class'
  | 'foreign-context'
  | 'global-escape'
  | 'important'
  | 'key-collision'
  | 'keyframe'
  | 'missing-import'
  | 'orphan-stylesheet'
  | 'raw-class'
  | 'raw-color'
  | 'style-import'
  | 'unassembled'
  | 'unknown-class'
  | 'unscoped-stylesheet'
  | 'unused-class'

/** One rejected stylesheet or component reference. */
export interface StyleViolation {
  /** Rule that rejected the source. */
  readonly rule: StyleArchitectureRule
  /** Human-readable diagnostic naming the offending file. */
  readonly message: string
}

/** Result of checking one virtual source tree. */
export interface StyleReport {
  /** Rejected styles, sorted by rule and message. */
  readonly violations: readonly StyleViolation[]
  /** CSS module paths the checker considered, sorted. */
  readonly modules: readonly string[]
}

/** Classes that are deliberately rendered outside the CSS-module map. */
const GLOBAL_CLASSES = new Set(['dshgg-root', 'dshgg-graphGap', 'dshgg-graphLines'])

/** The one stylesheet allowed to carry the Code OSS graph palette. */
const GRAPH_STYLESHEET = 'src/client/panel/views/graph/graph.module.css'

/** The stylesheet assembly every module must join. */
const ASSEMBLY = 'src/client/styles/index.ts'

/** Characters that start a CSS identifier. */
const IDENT_START = /[A-Za-z_]/

/** Characters inside a CSS identifier. */
const IDENT = /[A-Za-z0-9_-]/

/** Raw color syntax rejected outside the graph palette. */
const RAW_COLOR = /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(/i

interface CssRule {
  readonly selectors: readonly string[]
  readonly declarations: string
}

interface ParsedCss {
  readonly rules: readonly CssRule[]
  readonly keyframes: readonly string[]
}

interface SelectorParts {
  readonly local: readonly string[]
  readonly global: readonly string[]
  readonly subject: string | undefined
}

interface ModuleInfo {
  readonly path: string
  readonly owned: ReadonlySet<string>
  readonly exported: ReadonlySet<string>
  readonly referenced: ReadonlySet<string>
  readonly keys: ReadonlyMap<string, string>
  readonly importers: Set<string>
  readonly used: Set<string>
}

/**
 * Check a virtual source tree against the style ownership rules.
 * @param files - virtual path (`src/...`, forward slashes) to source text.
 * @returns every violation and the stylesheets the checker considered.
 */
export function validateStyleArchitecture(files: ReadonlyMap<string, string>): StyleReport {
  const sources = new Map<string, string>()
  for (const [file, source] of files) {
    sources.set(normalizePath(file), source)
  }
  const violations: StyleViolation[] = []
  for (const file of sources.keys()) {
    if (file.endsWith('.css') && !file.endsWith('.module.css')) {
      violations.push({
        rule: 'unscoped-stylesheet',
        message: `${file} is a plain stylesheet; author it as a CSS module`,
      })
    }
  }
  const modulePaths = [...sources.keys()].filter((file) => file.endsWith('.module.css')).sort()
  const modules = new Map<string, ModuleInfo>()
  const owners = new Map<string, Set<string>>()
  const exported = new Set<string>()
  const keyframes = new Map<string, Set<string>>()
  const globalReferences: Array<{ readonly file: string; readonly name: string }> = []
  const rulesByModule: Array<{
    readonly file: string
    readonly selector: string
    readonly local: readonly string[]
  }> = []

  for (const file of modulePaths) {
    const parsed = parseCss(sources.get(file) ?? '')
    const owned = new Set<string>()
    const exportedClasses = new Set<string>()
    const referenced = new Set<string>()
    for (const rule of parsed.rules) {
      for (const selector of rule.selectors) {
        const parts = analyzeSelector(selector)
        for (const name of parts.global) {
          globalReferences.push({ file, name })
        }
        for (const name of parts.local) {
          referenced.add(name)
          exportedClasses.add(name)
          exported.add(name)
        }
        rulesByModule.push({ file, selector, local: parts.local })
        if (parts.subject !== undefined) {
          owned.add(parts.subject)
          const existing = owners.get(parts.subject) ?? new Set<string>()
          existing.add(file)
          owners.set(parts.subject, existing)
        }
      }
      if (/!important/.test(rule.declarations)) {
        violations.push({
          rule: 'important',
          message: `${file} uses !important; a module owns its cascade position`,
        })
      }
      if (file !== GRAPH_STYLESHEET && RAW_COLOR.test(rule.declarations)) {
        violations.push({
          rule: 'raw-color',
          message: `${file} paints a raw color; use a host theme token`,
        })
      }
    }
    for (const name of parsed.keyframes) {
      if (!name.startsWith('dshgg-')) {
        violations.push({
          rule: 'keyframe',
          message: `${file} declares the unscoped keyframe ${name}`,
        })
      }
      const existing = keyframes.get(name) ?? new Set<string>()
      existing.add(file)
      keyframes.set(name, existing)
    }
    const keys = new Map<string, string>()
    for (const name of exportedClasses) {
      for (const key of [name, camelCase(name)]) {
        const existing = keys.get(key)
        if (existing !== undefined && existing !== name) {
          violations.push({
            rule: 'key-collision',
            message: `${file} exports both .${existing} and .${name} as the map key ${key}; rename one`,
          })
        } else {
          keys.set(key, name)
        }
      }
    }
    modules.set(file, {
      path: file,
      owned,
      exported: exportedClasses,
      referenced,
      keys,
      importers: new Set(),
      used: new Set(),
    })
  }

  for (const [name, filesWithClass] of owners) {
    if (filesWithClass.size > 1) {
      violations.push({
        rule: 'duplicate-class',
        message: `class .${name} is owned by ${[...filesWithClass].sort().join(', ')}`,
      })
    }
  }
  for (const [name, filesWithKeyframe] of keyframes) {
    if (filesWithKeyframe.size > 1) {
      violations.push({
        rule: 'keyframe',
        message: `keyframe ${name} is declared by ${[...filesWithKeyframe].sort().join(', ')}`,
      })
    }
  }

  const exportedBy = new Map<string, Set<string>>()
  for (const module of modules.values()) {
    for (const name of module.exported) {
      const existing = exportedBy.get(name) ?? new Set<string>()
      existing.add(module.path)
      exportedBy.set(name, existing)
    }
  }
  for (const reference of globalReferences) {
    if (reference.name === 'dshgg-root') continue
    const sourceName = reference.name.startsWith('dshgg-')
      ? reference.name.slice('dshgg-'.length)
      : reference.name
    const filesWithAlias = exportedBy.get(sourceName)
    if (filesWithAlias === undefined) {
      violations.push({
        rule: 'global-escape',
        message: `${reference.file} uses :global(.${reference.name}); no stylesheet exports that alias`,
      })
    } else if (filesWithAlias.has(reference.file)) {
      violations.push({
        rule: 'global-escape',
        message: `${reference.file} uses :global(.${reference.name}) for a class it already scopes; use the local class`,
      })
    }
  }

  for (const module of modules.values()) {
    for (const name of module.referenced) {
      if (!exported.has(name)) {
        violations.push({
          rule: 'unknown-class',
          message: `${module.path} references .${name}, which no stylesheet owns`,
        })
      }
    }
  }

  const imports = collectStyleImports(sources)
  const assemblySource = sources.get(ASSEMBLY) ?? ''
  const cssArray = /export const CSS\s*=\s*\[([\s\S]*?)\]/.exec(assemblySource)?.[1] ?? ''
  for (const [file, importers] of imports.importers) {
    const module = modules.get(file)
    if (module === undefined) continue
    for (const importer of importers) module.importers.add(importer)
  }
  for (const [file, module] of modules) {
    if (!imports.assembled.has(file)) {
      violations.push({
        rule: 'unassembled',
        message: `${file} is not imported by ${ASSEMBLY}`,
      })
    }
    if (module.importers.size === 0) {
      violations.push({
        rule: 'orphan-stylesheet',
        message: `${file} is not imported by a component`,
      })
    }
  }
  for (const [imported, alias] of imports.assembled) {
    if (!modules.has(imported)) {
      violations.push({
        rule: 'missing-import',
        message: `${ASSEMBLY} imports ${imported}, which does not exist`,
      })
    } else if (!new RegExp(`\\b${alias}\\b`).test(cssArray)) {
      violations.push({
        rule: 'unassembled',
        message: `${imported} is imported by ${ASSEMBLY} but missing from the CSS array`,
      })
    }
  }
  for (const foreign of imports.foreignCssImports) {
    violations.push({
      rule: 'style-import',
      message: `${foreign.file} imports the css text of ${foreign.module}; only ${ASSEMBLY} may assemble stylesheets`,
    })
  }

  for (const access of imports.accesses) {
    const module = modules.get(access.module)
    if (module === undefined) continue
    const sourceName = module.keys.get(access.key)
    if (sourceName === undefined) {
      violations.push({
        rule: 'unknown-class',
        message: `${access.file} reads ${access.key} from ${access.module}, which exports no such class`,
      })
      continue
    }
    module.used.add(sourceName)
  }
  for (const raw of imports.rawClasses) {
    violations.push({
      rule: 'raw-class',
      message: `${raw.file} renders the raw class "${raw.value}"; use the CSS-module map`,
    })
  }

  for (const rule of rulesByModule) {
    const module = modules.get(rule.file)
    if (module === undefined) continue
    for (const name of rule.local) {
      if (module.owned.has(name) || module.used.has(name)) continue
      violations.push({
        rule: 'foreign-context',
        message: `${rule.file} uses .${name} as local context, but this module neither owns nor renders it; use :global(.dshgg-${name}) for a cross-module context`,
      })
    }
  }

  for (const module of modules.values()) {
    for (const name of module.owned) {
      if (!module.used.has(name)) {
        violations.push({
          rule: 'unused-class',
          message: `${module.path} owns .${name}, but no component reads it`,
        })
      }
    }
  }

  return {
    violations: dedupe(
      violations.sort((left, right) =>
        left.rule === right.rule
          ? left.message.localeCompare(right.message)
          : left.rule.localeCompare(right.rule),
      ),
    ),
    modules: modulePaths,
  }
}

/**
 * Normalize a virtual path to forward-slash POSIX form.
 * @param file - raw path.
 * @returns normalized path.
 */
function normalizePath(file: string): string {
  const unix = file.replaceAll('\\', '/')
  return path.posix.normalize(unix.startsWith('./') ? unix.slice(2) : unix)
}

/**
 * Parse the stylesheet into leaf rules and keyframe names.
 *
 * At-rules with rule bodies (`@media`, `@supports`) are descended into;
 * `@keyframes` bodies are skipped because their selectors are percentages, not
 * elements.
 * @param source - stylesheet text.
 * @returns leaf rules and keyframe names.
 */
function parseCss(source: string): ParsedCss {
  const rules: CssRule[] = []
  const keyframes: string[] = []
  const stripped = stripComments(source)
  walkCss(stripped, rules, keyframes)
  return { rules, keyframes }
}

/**
 * Walk one CSS block level, collecting rules and keyframes.
 * @param text - CSS text.
 * @param rules - destination for leaf rules.
 * @param keyframes - destination for keyframe names.
 */
function walkCss(text: string, rules: CssRule[], keyframes: string[]): void {
  let index = 0
  while (index < text.length) {
    while (index < text.length && /\s/.test(text[index] as string)) index += 1
    if (index >= text.length) break
    if (text.startsWith('/*', index)) {
      const end = text.indexOf('*/', index + 2)
      index = end === -1 ? text.length : end + 2
      continue
    }
    const headStart = index
    while (index < text.length && text[index] !== '{' && text[index] !== ';') {
      if (text[index] === '"' || text[index] === "'") {
        index = skipString(text, index)
        continue
      }
      index += 1
    }
    if (index >= text.length) break
    if (text[index] === ';') {
      index += 1
      continue
    }
    const head = text.slice(headStart, index).trim()
    const blockEnd = matchingBrace(text, index)
    const body = text.slice(index + 1, blockEnd - 1)
    if (head.startsWith('@keyframes')) {
      keyframes.push(
        head
          .replace(/^@keyframes\s+/, '')
          .trim()
          .split(/\s/)[0] ?? '',
      )
    } else if (/^@(?:media|supports|container|layer|scope)\b/.test(head)) {
      walkCss(body, rules, keyframes)
    } else if (!head.startsWith('@')) {
      rules.push({ selectors: splitSelectors(head), declarations: body })
    }
    index = blockEnd
  }
}

/**
 * Find the closing brace for one block.
 * @param text - CSS text.
 * @param open - index of the opening brace.
 * @returns index just after the matching closing brace.
 */
function matchingBrace(text: string, open: number): number {
  let depth = 0
  let index = open
  while (index < text.length) {
    if (text.startsWith('/*', index)) {
      const end = text.indexOf('*/', index + 2)
      index = end === -1 ? text.length : end + 2
      continue
    }
    const character = text[index] as string
    if (character === '"' || character === "'") {
      index = skipString(text, index)
      continue
    }
    if (character === '{') depth += 1
    else if (character === '}') {
      depth -= 1
      if (depth === 0) return index + 1
    }
    index += 1
  }
  return text.length
}

/**
 * Skip one quoted string.
 * @param text - source text.
 * @param start - index of the opening quote.
 * @returns index just after the closing quote.
 */
function skipString(text: string, start: number): number {
  const quote = text[start]
  let index = start + 1
  while (index < text.length) {
    if (text[index] === '\\') {
      index += 2
      continue
    }
    if (text[index] === quote) return index + 1
    index += 1
  }
  return text.length
}

/**
 * Remove CSS comments, preserving strings.
 * @param source - CSS text.
 * @returns text without comments.
 */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '')
}

/**
 * Split a selector list on top-level commas.
 * @param head - selector prelude.
 * @returns one selector per list entry.
 */
function splitSelectors(head: string): string[] {
  const selectors: string[] = []
  let current = ''
  let paren = 0
  let bracket = 0
  for (const character of head) {
    if (character === '(') paren += 1
    else if (character === ')') paren -= 1
    else if (character === '[') bracket += 1
    else if (character === ']') bracket -= 1
    if (character === ',' && paren === 0 && bracket === 0) {
      if (current.trim() !== '') selectors.push(current.trim())
      current = ''
    } else {
      current += character
    }
  }
  if (current.trim() !== '') selectors.push(current.trim())
  return selectors
}

/**
 * Split a selector into the local classes it references, the global classes it
 * escapes to, and the class that owns the final compound.
 * @param selector - one selector.
 * @returns its local/global classes and subject.
 */
function analyzeSelector(selector: string): SelectorParts {
  const local = new Set<string>()
  const global = new Set<string>()
  let index = 0
  while (index < selector.length) {
    if (selector.startsWith(':global(', index)) {
      const open = index + ':global('.length
      const stop = matchingParen(selector, open)
      for (const name of classesIn(selector.slice(open, Math.max(open, stop - 1)))) {
        global.add(name)
      }
      index = stop
      continue
    }
    const character = selector[index] as string
    if (character === '"' || character === "'") {
      index = skipString(selector, index)
      continue
    }
    if (character === '.' && index + 1 < selector.length) {
      const match = /^\.([A-Za-z_][A-Za-z0-9_-]*)/.exec(selector.slice(index))
      if (match?.[1] !== undefined) {
        local.add(match[1])
        index += match[0].length
        continue
      }
    }
    index += 1
  }
  const subject = subjectClass(selector)
  return { local: [...local], global: [...global], subject }
}

/**
 * Read CSS class names from a selector or global fragment.
 * @param selector - selector text.
 * @returns class names in source order without duplicates.
 */
function classesIn(selector: string): string[] {
  const names: string[] = []
  let index = 0
  while (index < selector.length) {
    if (
      selector[index] === '.' &&
      index + 1 < selector.length &&
      IDENT_START.test(selector[index + 1] as string)
    ) {
      let stop = index + 1
      while (stop < selector.length && IDENT.test(selector[stop] as string)) stop += 1
      names.push(selector.slice(index + 1, stop))
      index = stop
      continue
    }
    index += 1
  }
  return names
}

/**
 * Find the class that owns the final compound of a selector.
 * @param selector - one selector.
 * @returns the first local class in the last compound, or undefined.
 */
function subjectClass(selector: string): string | undefined {
  const compounds: string[] = []
  let current = ''
  let paren = 0
  let bracket = 0
  for (const character of selector) {
    if (character === '(') paren += 1
    else if (character === ')') paren -= 1
    else if (character === '[') bracket += 1
    else if (character === ']') bracket -= 1
    if (
      paren === 0 &&
      bracket === 0 &&
      (/\s/.test(character) || character === '>' || character === '+' || character === '~')
    ) {
      if (current.trim() !== '') compounds.push(current.trim())
      current = ''
    } else {
      current += character
    }
  }
  if (current.trim() !== '') compounds.push(current.trim())
  const last = compounds.at(-1)
  if (last === undefined) return undefined
  let index = 0
  while (index < last.length) {
    if (last.startsWith(':global(', index)) {
      index = matchingParen(last, index + ':global('.length)
      continue
    }
    if (
      last[index] === '.' &&
      index + 1 < last.length &&
      IDENT_START.test(last[index + 1] as string)
    ) {
      let stop = index + 1
      while (stop < last.length && IDENT.test(last[stop] as string)) stop += 1
      return last.slice(index + 1, stop)
    }
    index += 1
  }
  return undefined
}

/**
 * Find the closing parenthesis of a balanced group.
 * @param text - source text.
 * @param open - index just after the opening parenthesis.
 * @returns index just after the closing parenthesis.
 */
function matchingParen(text: string, open: number): number {
  let depth = 1
  let index = open
  while (index < text.length) {
    if (text[index] === '(') depth += 1
    else if (text[index] === ')') {
      depth -= 1
      if (depth === 0) return index + 1
    }
    index += 1
  }
  return text.length
}

/**
 * Convert a kebab-case class to the property spelling used from TSX.
 * @param name - source class name.
 * @returns the camelCase spelling.
 */
function camelCase(name: string): string {
  return name.replace(/-([a-z0-9])/g, (_match, character: string) => character.toUpperCase())
}

interface StyleAccess {
  readonly file: string
  readonly module: string
  readonly key: string
}

interface RawClass {
  readonly file: string
  readonly value: string
}

interface StyleImports {
  readonly assembled: ReadonlyMap<string, string>
  readonly foreignCssImports: readonly { readonly file: string; readonly module: string }[]
  readonly importers: ReadonlyMap<string, ReadonlySet<string>>
  readonly accesses: readonly StyleAccess[]
  readonly rawClasses: readonly RawClass[]
}

/**
 * Read CSS-module imports and class accesses from every TypeScript source.
 * @param sources - normalized virtual sources.
 * @returns assembly imports, class accesses and raw class names.
 */
function collectStyleImports(sources: ReadonlyMap<string, string>): StyleImports {
  const assembled = new Map<string, string>()
  const foreignCssImports: Array<{ file: string; module: string }> = []
  const importers = new Map<string, Set<string>>()
  const accesses: StyleAccess[] = []
  const rawClasses: RawClass[] = []
  for (const [file, source] of sources) {
    if (!/\.(?:ts|tsx)$/.test(file) || file.endsWith('.d.ts')) continue
    const sourceFile = ts.createSourceFile(
      file,
      source,
      ts.ScriptTarget.Latest,
      true,
      file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    )
    const bindings = new Map<string, string>()
    for (const statement of sourceFile.statements) {
      if (
        !ts.isImportDeclaration(statement) ||
        !ts.isStringLiteralLike(statement.moduleSpecifier)
      ) {
        continue
      }
      const specifier = statement.moduleSpecifier.text
      if (!specifier.endsWith('.module.css')) continue
      const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier))
      const clause = statement.importClause
      if (clause?.name !== undefined) {
        bindings.set(clause.name.text, resolved)
        const existing = importers.get(resolved) ?? new Set<string>()
        existing.add(file)
        importers.set(resolved, existing)
      }
      if (clause?.namedBindings !== undefined && ts.isNamedImports(clause.namedBindings)) {
        for (const element of clause.namedBindings.elements) {
          if ((element.propertyName ?? element.name).text === 'css') {
            if (file === ASSEMBLY) {
              assembled.set(resolved, element.name.text)
            } else {
              foreignCssImports.push({ file, module: resolved })
            }
          }
        }
      }
    }
    const visit = (node: ts.Node): void => {
      if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
        const target = bindings.get(node.expression.text)
        if (target !== undefined) {
          accesses.push({ file, module: target, key: node.name.text })
        }
      } else if (
        ts.isElementAccessExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.argumentExpression !== undefined &&
        ts.isStringLiteralLike(node.argumentExpression)
      ) {
        const target = bindings.get(node.expression.text)
        if (target !== undefined) {
          accesses.push({ file, module: target, key: node.argumentExpression.text })
        }
      } else if (ts.isJsxAttribute(node) && isClassAttribute(node.name.getText())) {
        recordRawClass(rawClasses, file, stringAttributeValue(node.initializer))
      } else if (
        ts.isPropertyAssignment(node) &&
        isClassAttribute(node.name.getText()) &&
        ts.isStringLiteralLike(node.initializer)
      ) {
        recordRawClass(rawClasses, file, node.initializer.text)
      }
      ts.forEachChild(node, visit)
    }
    visit(sourceFile)
  }
  return { assembled, foreignCssImports, importers, accesses, rawClasses }
}

/**
 * Record every non-root class name in one static class value.
 * @param rawClasses - destination for diagnostics.
 * @param file - source file carrying the value.
 * @param value - static class value, if any.
 */
function recordRawClass(rawClasses: RawClass[], file: string, value: string | undefined): void {
  if (value === undefined || !value.includes('dshgg-')) return
  for (const token of value.split(/\s+/)) {
    if (token.startsWith('dshgg-') && !GLOBAL_CLASSES.has(token)) {
      rawClasses.push({ file, value: token })
    }
  }
}

/**
 * Whether an attribute name carries a class value.
 * @param name - JSX attribute name.
 * @returns true for `className` and component-specific class props.
 */
function isClassAttribute(name: string): boolean {
  return name === 'className' || name.endsWith('ClassName')
}

/**
 * Read a JSX attribute's literal string value, if it is static.
 * @param initializer - attribute initializer.
 * @returns the static value, or undefined for a dynamic expression.
 */
function stringAttributeValue(initializer: ts.JsxAttribute['initializer']): string | undefined {
  if (initializer === undefined) return undefined
  if (ts.isStringLiteral(initializer)) return initializer.text
  if (ts.isJsxExpression(initializer) && initializer.expression !== undefined) {
    const expression = initializer.expression
    if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) {
      return expression.text
    }
    if (ts.isTemplateExpression(expression) && expression.templateSpans.length === 0) {
      return expression.head.text
    }
  }
  return undefined
}

/**
 * Remove duplicate diagnostics while preserving source order.
 * @param violations - sorted violations.
 * @returns violations without identical rule/message pairs.
 */
function dedupe(violations: readonly StyleViolation[]): StyleViolation[] {
  const seen = new Set<string>()
  return violations.filter((violation) => {
    const key = `${violation.rule}\n${violation.message}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
