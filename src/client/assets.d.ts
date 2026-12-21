/**
 * CSS module contract for the browser bundle.
 *
 * The build's Lightning CSS integration turns each `*.module.css` import into
 * a generated module exporting the scoped stylesheet text and a class map.
 * Source classes use camelCase after the standard CSS Modules convention, so a
 * component reads `styles.floatingPanel` and the DOM carries the scoped
 * `dshgg-floatingPanel_<hash>` class.
 */
declare module '*.module.css' {
  const classes: Readonly<Record<string, string>>
  export const css: string
  export default classes
}
