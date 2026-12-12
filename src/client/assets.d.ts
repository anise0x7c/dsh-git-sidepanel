/**
 * CSS module contract for the browser bundle.
 *
 * The build's `dsh-css-modules` plugin turns each `*.module.css` import into a
 * generated module exporting the scoped stylesheet text and a class map. The
 * map carries both the source class name and its camelCase alias, so a
 * hyphenated class can be written `styles.floatingPanel` while the DOM keeps
 * the historical `dshgg-floating-panel` alias for tests and debugging.
 */
declare module '*.module.css' {
  const classes: Readonly<Record<string, string>>
  export const css: string
  export default classes
}
