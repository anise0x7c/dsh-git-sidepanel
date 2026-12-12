### Requirement: Change sorting

The Source Control menu SHALL offer **Sort by Name**, **Sort by Path** and
**Sort by Status**, marking the active order. Path order SHALL remain the
default and SHALL keep the existing case-insensitive, numeric-aware order.
Name order SHALL compare the file's basename first and then its full path;
status order SHALL compare the row's display letter first and then its path.
The order SHALL apply to all three change groups at once, SHALL persist with
the file view in the plugin's configuration in the active profile, so it
survives panel openings, page reloads and other browsers, and SHALL change no
repository state. In the folder tree, files inside a folder SHALL follow the
chosen order while folders stay ordered by name.

#### Scenario: Name order

- **GIVEN** changes `src/z.ts`, `a/z.ts` and `b.ts`
- **WHEN** the user chooses Sort by Name
- **THEN** `b.ts` precedes the two `z.ts` rows, which compare by full path

#### Scenario: Status order

- **GIVEN** an added file and a modified file
- **WHEN** the user chooses Sort by Status
- **THEN** rows group by their displayed status letter and then by path

#### Scenario: The order is stored in the profile

- **WHEN** the user chooses a sort order, closes the tab and opens it again
- **THEN** the change groups use the chosen order, because the active profile
  records it
