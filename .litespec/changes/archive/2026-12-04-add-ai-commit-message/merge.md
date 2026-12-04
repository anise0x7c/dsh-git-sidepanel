# Merge Summary: add-ai-commit-message

- Date: 2026-12-04
- Change: add-ai-commit-message

## Notes

Merged after splitting the contributor PR: AI commit generation only (no smart commit, no default tree). Hardened against the review findings: late answers discarded after a commit, undo is dirty-checked, token-limit and abort finishes map to real failures, credential-looking paths stay out of the request, and reachable failure codes are localized.

## Capabilities

| Capability | Added | Modified | Removed | Spec |
| --- | --- | --- | --- | --- |
| git-sidebar | 1 | 0 | 0 | updated |

### git-sidebar

- Added: 1, Modified: 0, Removed: 0
- Spec: updated
- Requirements added: AI commit message generation

