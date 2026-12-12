### Requirement: Tag-driven release publication

Pushing a `vX.Y.Z` tag SHALL publish that version to the package registry and create the matching GitHub Release, after a frozen installation and the maintenance gate pass, using that version's changelog section as the release notes. A `vX.Y.Z-dev.N` tag SHALL publish under the `dev` dist-tag and be marked a pre-release. A tag that disagrees with the declared version or has no changelog section SHALL stop the release before anything is published, and a version already on the registry SHALL be kept rather than rewritten.

#### Scenario: Stable release tag

- **WHEN** `vX.Y.Z` is pushed and the declared version, its changelog section and the maintenance gate all agree
- **THEN** the registry's `latest` moves to `X.Y.Z` and a published GitHub Release carries that changelog section

#### Scenario: Mismatched tag

- **WHEN** the pushed tag names a version other than the declared one, or that version has no changelog section
- **THEN** the release stops before publishing and reports the disagreement

#### Scenario: Version already published

- **WHEN** the release runs again for a version the registry already has
- **THEN** the registry copy is left unchanged and the GitHub Release body is refreshed in place
