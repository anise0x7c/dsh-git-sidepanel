### Requirement: Installation and distribution

The published plugin package SHALL ship the Host and browser JavaScript entry
points, the browser lazy chunk files those entries load on demand, its bundle
patch and manifest metadata so DSH can load it without development dependencies
or a compilation step. The build SHALL generate the entries, their lazy chunks
and their source maps; the browser entry SHALL carry a revision derived from the
current chunk contents so changing a chunk changes the entry DSH must reload. The
read-only build check SHALL compare every entry and chunk artifact without
repairing stale output, and the watch build SHALL regenerate the complete set
before publishing a new revision. Git SHALL not track the generated entries,
chunks or maps, a source checkout SHALL be built before DSH loads it, and the
published package SHALL carry the entries and chunks without source maps or a
source-map link. The package SHALL include the user-facing READMEs, screenshots,
localized plugin detail documents and their preview images, icon, locale
metadata, license and third-party notices, and SHALL not include source, tests,
source maps or internal contributor guides such as `docs/ARCHITECTURE.md`,
`docs/STYLE.md` and `.spec-driven-dev/`.

The Host entry SHALL take its configuration schema library from the running
DSH host as a peer dependency rather than shipping or installing its own copy.

The plugin SHALL ship its own license and a third-party notices document that
names every contained or derived component, its license and copyright holder,
with full license text where the license requires it. Source files derived
from another project SHALL keep that project's copyright line and point at
the notices; new distributed material SHALL update the notices in the same
change, and the notices SHALL state which runtime externals and build
dependencies are not distributed.

Why: users install the plugin from npm or a prepared directory without a
toolchain, while contributor-only documentation and development files belong
to the repository and should not bloat or confuse the installed plugin.

Boundary: packaging and publication details such as frozen installation,
maintenance gates, CI and tag-driven release steps are contributor workflows
documented in README, CONTRIBUTING and AGENTS, not user-visible requirements;
only the package contract and attribution obligations belong here.

#### Scenario: Install a prepared package

- **WHEN** DSH loads the prepared plugin directory without development
  dependencies
- **THEN** the Host and browser entries load, each browser surface can load its
  lazy chunk on demand, and the package carries its license and third-party
  notices

#### Scenario: Publish from a built checkout

- **WHEN** the package is packed from a built checkout
- **THEN** it contains the generated entries and chunks but no source maps,
  source tree, tests or internal docs, and the entries and chunks do not
  reference an absent map

#### Scenario: Change a lazy chunk after building

- **WHEN** a chunk source changes and the read-only build check runs before a
  rebuild
- **THEN** the check reports the stale artifacts without rewriting them, and a
  subsequent build produces a new entry revision that refers to the new chunks
