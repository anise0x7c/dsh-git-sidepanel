# Merge Summary: add-git-output-log

- Date: 2026-12-05
- Change: add-git-output-log

## Notes

Host keeps a bounded per-Session output channel (Git runs plus discovery notes); `output`/`clear-output` expose it over the guarded RPC. The toolbar More actions menu adds Show Git Output, opening a details-shaped card with live polling, Refresh/Clear, and mutual exclusion with commit details. The toolbar menu now opens without a repository so discovery failures stay inspectable. Full `pnpm check` (666 tests), build freshness, and the installed-DSH contract check pass. Live browser click-through was not run in this sandbox; rendered-UI tests cover the card and menu behavior against the built bundle.

## Capabilities

| Capability | Added | Modified | Removed | Spec |
| --- | --- | --- | --- | --- |
| git-sidebar | 1 | 1 | 0 | updated |

### git-sidebar

- Added: 1, Modified: 1, Removed: 0
- Spec: updated
- Requirements added: Git output log
- Requirements modified: Toolbar overflow menu

