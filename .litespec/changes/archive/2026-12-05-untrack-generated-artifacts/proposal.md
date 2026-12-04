# Keep generated distribution artifacts out of Git

## Why
Generated bundles do not belong in the source repository: they bloat history and diffs, and the release package already carries freshly built copies.

## What Changes
Distribution entries and maps are built into the checkout and shipped in the npm package, but no longer tracked by Git. A source checkout must run the documented build before DSH loads it; CI builds before the gate.

## Non-goals
- (optional) What this change deliberately leaves out.
