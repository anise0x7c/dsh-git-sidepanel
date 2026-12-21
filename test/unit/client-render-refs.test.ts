/**
 * Regression guard for React render purity in the browser half: a component or
 * custom hook must not write a ref's `current` while its render body executes.
 * React may start a render and abandon it (for example under concurrent
 * rendering), so a render-phase ref write can leak; this syntax check pins the
 * rule directly on the source.
 */
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const root = fileURLToPath(new URL('../..', import.meta.url))

/** One render-phase ref mutation found in a component or hook. */
interface RefWrite {
  readonly file: string
  readonly line: number
}

/** Collect the browser TypeScript sources below one directory. */
async function collectSources(directory: string): Promise<string[]> {
  const files: string[] = []
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name)
    if (entry.isDirectory()) files.push(...(await collectSources(target)))
    else if (target.endsWith('.ts') || target.endsWith('.tsx')) files.push(target)
  }
  return files
}

/** Whether an expression reaches a ref's `current` property. */
function touchesCurrent(expression: ts.Expression): boolean {
  if (ts.isPropertyAccessExpression(expression)) {
    return expression.name.text === 'current' || touchesCurrent(expression.expression)
  }
  if (ts.isElementAccessExpression(expression)) return touchesCurrent(expression.expression)
  if (
    ts.isParenthesizedExpression(expression) ||
    ts.isAsExpression(expression) ||
    ts.isNonNullExpression(expression) ||
    ts.isTypeAssertionExpression(expression)
  ) {
    return touchesCurrent(expression.expression)
  }
  return false
}

/** Whether a binary operator assigns its left operand. */
function isAssignmentOperator(kind: ts.SyntaxKind): boolean {
  return kind >= ts.SyntaxKind.FirstAssignment && kind <= ts.SyntaxKind.LastAssignment
}

/** Whether a function name belongs to a component or a custom hook. */
function isRenderFunction(name: string): boolean {
  return /^use[A-Z]/.test(name) || /^[A-Z]/.test(name)
}

/**
 * Find ref writes executed by one component or hook's render body, skipping
 * every nested function (event handlers, effects and async callbacks).
 */
function findRefWrites(file: string, source: string): RefWrite[] {
  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )
  const found: RefWrite[] = []
  const inspectBody = (body: ts.Node): void => {
    const visit = (node: ts.Node): void => {
      if (
        node !== body &&
        (ts.isFunctionDeclaration(node) ||
          ts.isFunctionExpression(node) ||
          ts.isArrowFunction(node) ||
          ts.isMethodDeclaration(node))
      ) {
        return
      }
      if (
        ts.isBinaryExpression(node) &&
        isAssignmentOperator(node.operatorToken.kind) &&
        touchesCurrent(node.left)
      ) {
        found.push({
          file,
          line: sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1,
        })
      }
      if (
        (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
        (node.operator === ts.SyntaxKind.PlusPlusToken ||
          node.operator === ts.SyntaxKind.MinusMinusToken) &&
        touchesCurrent(node.operand)
      ) {
        found.push({
          file,
          line: sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1,
        })
      }
      ts.forEachChild(node, visit)
    }
    visit(body)
  }
  const walk = (node: ts.Node): void => {
    if (
      ts.isFunctionDeclaration(node) &&
      node.name !== undefined &&
      isRenderFunction(node.name.text)
    ) {
      if (node.body !== undefined) inspectBody(node.body)
    } else if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      isRenderFunction(node.name.text) &&
      node.initializer !== undefined &&
      (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer)) &&
      ts.isBlock(node.initializer.body)
    ) {
      inspectBody(node.initializer.body)
    }
    ts.forEachChild(node, walk)
  }
  walk(sourceFile)
  return found
}

test('components and hooks write no ref during render', async () => {
  const sources = await collectSources(path.join(root, 'src/client'))
  const writes: RefWrite[] = []
  for (const file of sources) {
    const relative = path.relative(root, file).split(path.sep).join('/')
    writes.push(...findRefWrites(relative, await readFile(file, 'utf8')))
  }
  assert.deepEqual(writes, [], 'ref mutations belong in effects or event callbacks, not render')
})
