/**
 * Shape metrics the hook governance gate reads from one module.
 *
 * The checker measures the real source with the project's own TypeScript
 * compiler, so a hook's size, its widest returned object and its direct
 * `mounted` reads are counted from the syntax tree instead of from text. Only
 * the browser half's panel hooks and the panel assembly entry are measured;
 * every other module reports `undefined`.
 */

import * as ts from 'typescript'

/** Virtual directory the panel hooks live in. */
export const HOOK_DIRECTORY = 'src/client/panel/hooks/'

/** Virtual path of the panel assembly entry. */
export const PANEL_ASSEMBLY = 'src/client/panel/GitPanel.tsx'

/** One function's name, start line and length. */
export interface FunctionSpan {
  /** Declared name, or `<anonymous>` for an unnamed function expression. */
  readonly name: string
  /** One-based line the function starts on. */
  readonly line: number
  /** Lines the function spans, inclusive. */
  readonly lines: number
}

/** One hook's widest returned object literal. */
export interface ReturnSpan {
  /** Hook the return belongs to. */
  readonly name: string
  /** One-based line of the return statement. */
  readonly line: number
  /** Top-level members of the returned object literal. */
  readonly members: number
}

/** Everything the hook gates need from one module. */
export interface HookShape {
  /** Authored lines, ignoring one trailing newline. */
  readonly moduleLines: number
  /** Longest function-like declaration, or undefined when there is none. */
  readonly longestFunction: FunctionSpan | undefined
  /** Widest object a `use*` function returns directly, or undefined. */
  readonly widestReturn: ReturnSpan | undefined
  /** Lines that read the `mounted` ref's value (`….mounted.current`), sorted. */
  readonly mountedLines: readonly number[]
  /** Calls of a `use*` function this module makes directly. */
  readonly hookCalls: number
}

/** Whether one virtual path is a panel hook module. */
export function isHookModule(file: string): boolean {
  return file.startsWith(HOOK_DIRECTORY)
}

/** Whether one virtual path is the panel assembly entry. */
export function isPanelAssembly(file: string): boolean {
  return file === PANEL_ASSEMBLY || file === `${PANEL_ASSEMBLY.slice(0, -'.tsx'.length)}.ts`
}

/**
 * Measure one module's hook shape.
 * @param file - virtual path, used to pick the parser's script kind.
 * @param source - module source.
 * @returns the metrics, or undefined when the module is neither a hook nor the
 *   panel assembly.
 */
export function measureHookShape(file: string, source: string): HookShape | undefined {
  if (!isHookModule(file) && !isPanelAssembly(file)) return undefined
  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )
  const mountedLines: number[] = []
  let longestFunction: FunctionSpan | undefined
  let widestReturn: ReturnSpan | undefined
  let hookCalls = 0

  const visit = (node: ts.Node): void => {
    if (isMountedRefRead(node)) {
      mountedLines.push(lineOf(sourceFile, node))
    }
    if (ts.isCallExpression(node) && isHookCallee(node.expression)) hookCalls += 1
    const span = functionSpan(sourceFile, node)
    if (
      span !== undefined &&
      (longestFunction === undefined || span.lines > longestFunction.lines)
    ) {
      longestFunction = span
    }
    const returned = hookReturnSpan(sourceFile, node)
    if (
      returned !== undefined &&
      (widestReturn === undefined || returned.members > widestReturn.members)
    ) {
      widestReturn = returned
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)

  return {
    moduleLines: countLines(source),
    longestFunction,
    widestReturn,
    mountedLines: mountedLines.sort((left, right) => left - right),
    hookCalls,
  }
}

/**
 * Whether one node reads the panel's `mounted` ref value. The shared guards
 * expose `mounted()` as a call, so only a `….mounted.current` chain counts.
 */
function isMountedRefRead(node: ts.Node): boolean {
  if (!ts.isPropertyAccessExpression(node) || node.name.text !== 'mounted') return false
  const parent = node.parent
  return (
    parent !== undefined && ts.isPropertyAccessExpression(parent) && parent.name.text === 'current'
  )
}

/** Count authored lines, ignoring one trailing newline. */
function countLines(source: string): number {
  const lines = source.split('\n')
  return lines.length > 0 && lines[lines.length - 1] === '' ? lines.length - 1 : lines.length
}

function lineOf(file: ts.SourceFile, node: ts.Node): number {
  return file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1
}

function isHookCallee(expression: ts.Expression): boolean {
  if (ts.isIdentifier(expression)) return /^use[A-Z]/.test(expression.text)
  if (ts.isPropertyAccessExpression(expression)) return /^use[A-Z]/.test(expression.name.text)
  return false
}

/** Measure one function-like declaration, or undefined for any other node. */
function functionSpan(file: ts.SourceFile, node: ts.Node): FunctionSpan | undefined {
  if (
    !ts.isFunctionDeclaration(node) &&
    !ts.isFunctionExpression(node) &&
    !ts.isArrowFunction(node) &&
    !ts.isMethodDeclaration(node)
  ) {
    return undefined
  }
  const start = lineOf(file, node)
  const end = file.getLineAndCharacterOfPosition(node.getEnd()).line + 1
  return { name: functionName(node), line: start, lines: end - start + 1 }
}

function functionName(node: ts.Node): string {
  const named = node as unknown as { readonly name?: ts.PropertyName }
  if (named.name !== undefined && ts.isIdentifier(named.name)) return named.name.text
  const parent = node.parent
  if (parent !== undefined && ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) {
    return parent.name.text
  }
  return '<anonymous>'
}

/**
 * Measure the widest object literal a `use*` function declaration returns from
 * its own body. Returns inside a nested function belong to that function.
 */
function hookReturnSpan(file: ts.SourceFile, node: ts.Node): ReturnSpan | undefined {
  if (!ts.isFunctionDeclaration(node) || node.body === undefined) return undefined
  const name = node.name?.text ?? '<anonymous>'
  if (!/^use[A-Z]/.test(name)) return undefined
  let widest: ReturnSpan | undefined
  const visit = (current: ts.Node): void => {
    if (
      current !== node &&
      (ts.isFunctionDeclaration(current) ||
        ts.isFunctionExpression(current) ||
        ts.isArrowFunction(current) ||
        ts.isMethodDeclaration(current))
    ) {
      return
    }
    if (ts.isReturnStatement(current) && current.expression !== undefined) {
      const expression = unwrap(current.expression)
      if (ts.isObjectLiteralExpression(expression)) {
        const members = expression.properties.length
        if (widest === undefined || members > widest.members) {
          widest = { name, line: lineOf(file, current), members }
        }
      }
    }
    ts.forEachChild(current, visit)
  }
  visit(node.body)
  return widest
}

/** Unwrap the parentheses and assertions an expression may carry. */
function unwrap(expression: ts.Expression): ts.Expression {
  let current = expression
  for (;;) {
    if (ts.isParenthesizedExpression(current) || ts.isAsExpression(current)) {
      current = current.expression
      continue
    }
    return current
  }
}
