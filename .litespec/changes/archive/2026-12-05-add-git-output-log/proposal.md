# Add the Git output log

## Why

The panel reports a final repository state or a failure Toast, but it keeps no
trail of the Git work behind either. When a command is slow, a remote is
misconfigured, or Git refuses an operation, users have to guess what the Host
ran. Code OSS solves this with its **Show Git Output** channel; the sidebar
needs the same inspection surface.

## What Changes

- Keep a bounded in-memory output channel on the Host for each Session's Git
  work. Every Git invocation adds one entry with its command line, duration,
  exit code and the first line of Git's error text when it fails; repository
  discovery adds scan start, opened-repository and scan-completed notes.
- Expose the channel through the guarded RPC as `output` (entries after a
  cursor, filtered to the calling Session) and `clear-output` (remove only that
  Session's entries). No browser-supplied repository path is involved.
- Add **Show Log Output** to the toolbar's **More actions...** menu. It opens an
  overlay card shaped like commit details, with a timestamp, level, scope and
  message per line, refresh and clear controls, and live polling while open.
- Keep the output card and the commit details card mutually exclusive. The
  toolbar menu now opens even without a repository so the log stays reachable
  when repository discovery is exactly what failed; **Refresh** stays
  unavailable there.

## Non-goals

- Capturing command stdout, arbitrary Host logs, or other plugins' output.
- Persisting the channel across a Host restart or exporting it to a file.
- A full text editor, search or level filtering inside the card.
