### Requirement: Tag-driven release publication

Pushing a `vX.Y.Z` tag SHALL create the matching GitHub Release, after a frozen installation and the maintenance gate pass, using that version's changelog section as the release notes. A `vX.Y.Z-dev.N` tag SHALL be marked a pre-release and SHALL leave the `latest` release alone. A tag that disagrees with the declared version or has no changelog section SHALL stop before any release is created, and re-running the workflow SHALL refresh the existing release body instead of creating a second one. Publishing the package to npm SHALL stay a manual step outside the workflow.

#### Scenario: Stable release tag

- **WHEN** `vX.Y.Z` is pushed and the declared version, its changelog section and the maintenance gate all agree
- **THEN** a GitHub Release titled with the tag carries that changelog section and becomes the latest release

#### Scenario: Mismatched tag

- **WHEN** the pushed tag names a version other than the declared one, or that version has no changelog section
- **THEN** the run stops before creating or editing a release and reports the disagreement

#### Scenario: Re-running the release

- **WHEN** the workflow runs again for a tag that already has a release
- **THEN** the existing release's body and flags are refreshed in place
