/**
 * Type contract for the `require` function the DSH client module loader
 * injects into every package factory.
 *
 * A browser bundle is evaluated as a CJS factory with one `require` argument
 * whose `async` member loads a package-local `client.<name>.js` chunk on
 * demand. The identifier itself comes from the loader at runtime; the lazy
 * wrappers declare it locally so the chunk specifiers stay literal calls in
 * the built artifact.
 */

/** Options accepted by the loader's asynchronous package-local chunk request. */
export interface AsyncRequireOptions {
  /** Sibling chunks the loader should download in parallel. */
  readonly deps?: readonly string[]
}

/** The package factory's injected `require` face. */
export interface ChunkRequire {
  /** Resolve a synchronous module from the host's module table. */
  (specifier: string): unknown
  /**
   * Load one package-local chunk by its `./client.<name>.js` specifier.
   * @param specifier - literal package-local chunk file.
   * @param options - optional parallel-download hints.
   * @returns the chunk module's exports.
   */
  readonly async: (specifier: string, options?: AsyncRequireOptions) => Promise<unknown>
}
