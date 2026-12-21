/**
 * Thin esbuild integration for Lightning CSS's standard CSS Modules
 * implementation.
 *
 * Lightning CSS parses, scopes and validates each `*.module.css` file; this
 * adapter only turns its `code` and `exports` result into a small JavaScript
 * module so the browser bundle can inline the stylesheet and keep importing a
 * class map. The scope hash comes from Lightning CSS and is derived from the
 * project-relative module path, so it stays stable across content edits and
 * watch rebuilds on every platform.
 */

import { readFile } from 'node:fs/promises'
import path from 'node:path'
import type { OnLoadArgs, OnLoadResult, Plugin, PluginBuild } from 'esbuild'
import { type CSSModuleExports, transform } from 'lightningcss'

/** Stable scoped class pattern: `dshgg-<local>_<path-hash>`. */
export const CLASS_PATTERN = 'dshgg-[local]_[hash]'

/** Options for {@link lightningCssModulesPlugin}. */
export interface LightningCssModulesPluginOptions {
  /** Absolute project root used to make scope paths stable and portable. */
  readonly root: string
}

/**
 * Convert Lightning CSS CSS Modules exports into the class map contract.
 * @param exports - CSS module exports reported by Lightning CSS.
 * @returns source class name to resolved class list.
 */
function classMap(exports: CSSModuleExports | undefined): Readonly<Record<string, string>> {
  const classes: Record<string, string> = {}
  // Lightning CSS's export map is unordered; sort keys so repeated builds emit
  // byte-identical class-map modules and source maps.
  const entries = Object.entries(exports ?? {}).sort(([left], [right]) => left.localeCompare(right))
  for (const [name, entry] of entries) {
    const names = [entry.name]
    for (const composed of entry.composes) {
      if (composed.type === 'local' || composed.type === 'global') names.push(composed.name)
    }
    classes[name] = names.join(' ')
  }
  return classes
}

/**
 * esbuild plugin that turns `*.module.css` imports into JavaScript modules.
 *
 * Each module exports `css` (the scoped stylesheet text) and a default class
 * map. Lightning CSS performs all parsing, scoping, validation and keyframe
 * handling; a syntax error surfaces as an esbuild build error.
 * @param options - plugin options.
 * @returns the plugin.
 */
export function lightningCssModulesPlugin(options: LightningCssModulesPluginOptions): Plugin {
  return {
    name: 'dsh-lightningcss-modules',
    setup(build: PluginBuild): void {
      build.onLoad(
        { filter: /\.module\.css$/ },
        async (args: OnLoadArgs): Promise<OnLoadResult> => {
          const source = await readFile(args.path)
          const file = path.relative(options.root, args.path).replaceAll('\\', '/')
          const result = transform({
            filename: file,
            code: source,
            cssModules: {
              pattern: CLASS_PATTERN,
              // Motion names stay global and prefixed, shared across modules.
              animation: false,
            },
          })
          const css = Buffer.from(result.code).toString('utf8')
          const classes = classMap(result.exports as CSSModuleExports | undefined)
          const contents = [
            `const css = ${JSON.stringify(css)}`,
            `const classes = ${JSON.stringify(classes)}`,
            'export { css, classes }',
            'export default classes',
            '',
          ].join('\n')
          return {
            contents,
            loader: 'js',
            resolveDir: path.dirname(args.path),
            watchFiles: [args.path],
            warnings: result.warnings.map((warning) => ({
              text: `${warning.message} (${warning.type})`,
              location: {
                file: args.path,
                line: warning.loc.line,
                column: warning.loc.column,
              },
            })),
          }
        },
      )
    },
  }
}
