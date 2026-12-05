# Merge Summary: add-host-route-admission

- Date: 2026-12-05
- Change: add-host-route-admission

## Notes

Both routes now run Host Connection admission when a 0.2.2 WebServer dispatches without a Peer; 0.2.3+ keeps its own admission and is never asked twice.

## Capabilities

| Capability | Added | Modified | Removed | Spec |
| --- | --- | --- | --- | --- |
| git-sidebar | 1 | 0 | 0 | updated |

### git-sidebar

- Added: 1, Modified: 0, Removed: 0
- Spec: updated
- Requirements added: Host route admission

