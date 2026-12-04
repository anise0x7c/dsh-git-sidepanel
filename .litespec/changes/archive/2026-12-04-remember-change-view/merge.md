# Merge Summary: remember-change-view

- Date: 2026-12-04
- Change: remember-change-view

## Notes

Reworked the contributor PR's default-tree change into the memory bug fix it was meant to address: the chosen list/tree view is stored in browser storage per GUI, read on mount, and falls back to the flat list when storage is unavailable or holds an unknown value. Folder expansion state stays per panel.

## Capabilities

| Capability | Added | Modified | Removed | Spec |
| --- | --- | --- | --- | --- |
| git-sidebar | 0 | 1 | 0 | updated |

### git-sidebar

- Added: 0, Modified: 1, Removed: 0
- Spec: updated
- Requirements modified: Change list view mode

