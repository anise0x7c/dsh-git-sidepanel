/**
 * Join resolved CSS module classes.
 *
 * CSS module maps expose every class as a string that already carries its
 * scoped selector and its readable alias. A value may be absent when a
 * conditional modifier is off, so this helper drops the absent entries and
 * joins the rest with one space.
 * @param values - resolved class strings and false/null/undefined conditions.
 * @returns the class attribute value.
 */
export function cx(...values: readonly (string | false | null | undefined)[]): string {
  const classes: string[] = []
  for (const value of values) {
    if (typeof value === 'string' && value !== '') classes.push(value)
  }
  return classes.join(' ')
}
