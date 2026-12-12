/**
 * Minimal, deterministic CSS Modules for the browser stylesheet.
 *
 * The browser bundle has no runtime stylesheet dependency and the build inlines
 * every rule into one `<style>` tag, so the project cannot use a CSS pipeline
 * that emits a separate file. This transform owns the one thing the plugin
 * needs: a local class name per source class plus a stable alias, exported from
 * a generated JavaScript module. `styles/index.ts` imports each module's `css`
 * text and concatenates it in cascade order; components import the class map.
 *
 * Names are stable because the scope suffix hashes the module path, not its
 * contents. A component can therefore keep rendering the same scoped class
 * while its declarations change during a watch rebuild. Every exported value
 * also carries the historical `dshgg-<name>` alias, which keeps DOM tests,
 * debugging and the host's visual contract readable while the actual selector
 * only matches the scoped class.
 */

import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import type { OnLoadArgs, OnLoadResult, Plugin, PluginBuild } from 'esbuild'
import { transform } from 'esbuild'

/** Number of hexadecimal characters in a module's scope suffix. */
export const SCOPE_HASH_LENGTH = 6

/** One transformed stylesheet. */
export interface CssModuleResult {
  /** CSS with every local class selector replaced by its scoped name. */
  readonly css: string
  /**
   * Source class name and camelCase alias to the rendered class list. Each
   * value is `"<scoped> <dshgg-alias>"`, so a component can assign it directly.
   */
  readonly classes: Readonly<Record<string, string>>
}

/** Options accepted by {@link transformCssModule}. */
export interface CssModuleOptions {
  /** Project-relative module path; only this path decides the scope suffix. */
  readonly file: string
}

/**
 * Convert a kebab-case class name to the property spelling used from TSX.
 * @param name - source class name.
 * @returns the camelCase spelling, or the original name when it has no hyphen.
 */
export function camelCaseClass(name: string): string {
  return name.replace(/-([a-z0-9])/g, (_match, character: string) => character.toUpperCase())
}

/**
 * Stable scope suffix for one stylesheet.
 * @param file - project-relative stylesheet path.
 * @returns six hexadecimal characters derived from the normalized path.
 */
export function scopeSuffix(file: string): string {
  const normalized = file.replaceAll('\\', '/')
  return createHash('sha256').update(normalized).digest('hex').slice(0, SCOPE_HASH_LENGTH)
}

/**
 * Scoped selector class for one source class.
 * @param name - source class name.
 * @param file - project-relative stylesheet path.
 * @returns `dshgg-<name>_<suffix>`.
 */
export function scopedClass(name: string, file: string): string {
  return `dshgg-${name}_${scopeSuffix(file)}`
}

/**
 * Alias that keeps the historic, unscoped class name in the DOM.
 * @param name - source class name.
 * @returns `dshgg-<name>`.
 */
export function classAlias(name: string): string {
  return `dshgg-${name}`
}

const IDENT_START = /[A-Za-z_]/
const IDENT = /[A-Za-z0-9_-]/

/**
 * Transform one CSS module into scoped CSS and its class map.
 *
 * The scanner understands comments, quoted strings, `:global(...)` and
 * `url(...)`, so a `.` inside any of them is never mistaken for a class
 * selector. Keyframes and at-rule names stay global on purpose: motion is
 * shared by surfaces and the names already carry the plugin prefix.
 * @param source - CSS module source.
 * @param options - module identity used for the stable scope suffix.
 * @returns scoped CSS and the exported class map.
 */
export function transformCssModule(source: string, options: CssModuleOptions): CssModuleResult {
  const file = options.file.replaceAll('\\', '/')
  const classes = new Map<string, string>()
  const scoped = new Map<string, string>()
  let css = ''
  let index = 0

  const ensure = (name: string): string => {
    const existing = scoped.get(name)
    if (existing !== undefined) return existing
    const value = scopedClass(name, file)
    scoped.set(name, value)
    const alias = `${value} ${classAlias(name)}`
    classes.set(name, alias)
    const property = camelCaseClass(name)
    if (property !== name) classes.set(property, alias)
    return value
  }

  while (index < source.length) {
    if (source.startsWith('/*', index)) {
      const end = source.indexOf('*/', index + 2)
      const stop = end === -1 ? source.length : end + 2
      css += source.slice(index, stop)
      index = stop
      continue
    }
    const character = source[index] as string
    if (character === '"' || character === "'") {
      const quote = character
      let stop = index + 1
      while (stop < source.length) {
        if (source[stop] === '\\') {
          stop += 2
          continue
        }
        if (source[stop] === quote) {
          stop += 1
          break
        }
        stop += 1
      }
      css += source.slice(index, stop)
      index = stop
      continue
    }
    if (source.startsWith(':global(', index)) {
      const open = index + ':global('.length
      const stop = matchingParen(source, open)
      // `:global(...)` is a compile-time escape: emit its content, not the
      // wrapper, so the injected sheet contains plain CSS selectors.
      css += source.slice(open, Math.max(open, stop - 1))
      index = stop
      continue
    }
    if (source.startsWith('url(', index) || source.startsWith('URL(', index)) {
      const stop = matchingParen(source, index + 4)
      css += source.slice(index, stop)
      index = stop
      continue
    }
    if (
      character === '.' &&
      index + 1 < source.length &&
      IDENT_START.test(source[index + 1] as string)
    ) {
      let stop = index + 1
      while (stop < source.length && IDENT.test(source[stop] as string)) stop += 1
      const name = source.slice(index + 1, stop)
      css += `.${ensure(name)}`
      index = stop
      continue
    }
    css += character
    index += 1
  }

  return { classes: Object.fromEntries(classes), css }
}

/**
 * Find the closing parenthesis of a balanced parenthesized group.
 * @param source - source text.
 * @param start - index just after the opening `(`.
 * @returns the index just after the matching `)`.
 */
function matchingParen(source: string, start: number): number {
  let depth = 1
  let index = start
  while (index < source.length) {
    if (source.startsWith('/*', index)) {
      const end = source.indexOf('*/', index + 2)
      index = end === -1 ? source.length : end + 2
      continue
    }
    const character = source[index] as string
    if (character === '"' || character === "'") {
      const quote = character
      index += 1
      while (index < source.length) {
        if (source[index] === '\\') {
          index += 2
          continue
        }
        if (source[index] === quote) {
          index += 1
          break
        }
        index += 1
      }
      continue
    }
    if (character === '(') depth += 1
    else if (character === ')') {
      depth -= 1
      if (depth === 0) return index + 1
    }
    index += 1
  }
  return source.length
}

/** Options for {@link cssModulesPlugin}. */
export interface CssModulesPluginOptions {
  /** Absolute project root used to make scope paths stable. */
  readonly root: string
}

/**
 * esbuild plugin that turns `*.module.css` imports into JavaScript modules.
 *
 * Each module exports `css` (scoped text) and a default class map. The build
 * validates the emitted CSS with esbuild's own CSS parser, so a syntax error is
 * reported as a build error instead of a broken injected sheet.
 * @param options - plugin options.
 * @returns the plugin.
 */
export function cssModulesPlugin(options: CssModulesPluginOptions): Plugin {
  return {
    name: 'dsh-css-modules',
    setup(build: PluginBuild): void {
      build.onLoad(
        { filter: /\.module\.css$/ },
        async (args: OnLoadArgs): Promise<OnLoadResult> => {
          const source = await readFile(args.path, 'utf8')
          const file = path.relative(options.root, args.path).replaceAll('\\', '/')
          const result = transformCssModule(source, { file })
          await transform(result.css, { loader: 'css', target: 'es2022' })
          const contents = [
            `const css = ${JSON.stringify(result.css)}`,
            `const classes = ${JSON.stringify(result.classes)}`,
            'export { css, classes }',
            'export default classes',
            '',
          ].join('\n')
          return {
            contents,
            loader: 'js',
            resolveDir: path.dirname(args.path),
            watchFiles: [args.path],
          }
        },
      )
    },
  }
}
