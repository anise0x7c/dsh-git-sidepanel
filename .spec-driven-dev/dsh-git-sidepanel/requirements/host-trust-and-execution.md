### Requirement: Host trust and execution boundaries

Git commands SHALL run on the Host for the repository resolved from a
Host-assigned identity for the Session. The browser SHALL exchange structured
status and operation payloads and SHALL never supply a trusted repository
root; Host discovery SHALL read only the filesystem and never run Git.
Repository identities SHALL be scoped to their Session and bounded, and every
use SHALL recheck that the target still exists and remains within the allowed
scope: the repository containing the Session directory or one below it.
Unknown, foreign or removed identities SHALL fail with a dedicated
repository-not-found result without a path fallback or revealing another
directory.

The Host MUST run Git without a shell and with argument vectors. Accepted
repository-relative file paths for staging, unstaging, discarding and diff
reads MUST be treated literally rather than as patterns, accepted ordinary
names beginning with two dots, and rejected when absolute or escaping the
repository. Untracked preview and deletion MUST verify that the target is
actually untracked and not ignored, refuse symbolic links, non-regular files
and symbolic-link parent directories, and delete an untracked symbolic link
without following or changing its target. Ignore writes MUST refuse a linked
or non-regular `.gitignore`.

Remote operations MUST validate every remote name and URL, reject empty,
malformed, duplicate or option-like input before Git runs, disable terminal
credential prompts, and bound each command so a timeout is reported and the
process is stopped. A timed-out command SHALL stop the process and any
descendants it started even when a descendant keeps the command's output open,
and SHALL still answer within a bounded time; on POSIX this covers the
command's whole process group, while on Windows it guarantees the direct child
and the bounded answer. An output-limit failure SHALL be reported as such and
SHALL not be reported as a timeout. A user-added remote URL counts as
authorized repository configuration; Git's configured transports, credential
helpers and hooks remain part of the local trust boundary.

Clone destinations SHALL be checked before Git runs: a destination whose
existing path passes through a symbolic link, including the destination
itself, or resolves outside the real Session directory SHALL be refused as an
outside-path failure without writing outside the Session. An ordinary existing
destination SHALL remain an existing-target failure.

Both local routes MUST require an owner credential. A Host that enforces that
admission itself SHALL do so before the handler; on an older Host the plugin
SHALL enforce the same admission before any method check, body read or Git
work. A refused request MUST receive the plugin's JSON failure envelope
without running Git or reading more than the bounded body. Without a
Connection service, the local trust fence — loopback, bundle header, Host
header and same-origin markers — remains the gate and SHALL not be widened.

AI requests and logs SHALL stay within the same privacy boundary: only the
configured model provider receives selected change excerpts, credential-looking
paths are omitted with a count, and logs omit diff text, prompts, generated
messages, command stdout and absolute repository paths; a known repository
path in failure text is redacted.

Why: the plugin handles untrusted paths, filenames, diffs and model input, and
its browser half must never gain the ability to point Git at an arbitrary
directory or leak repository contents.

Boundary: internal identity formats, admission implementation, watch
registries and trust-token details are architecture contracts in
`docs/ARCHITECTURE.md`; this requirement states only the observable safety
guarantees.

#### Scenario: Path and symlink safety

- **WHEN** a request names a pattern-shaped filename, a double-dot-prefixed
  filename, an escaping path or an untracked symbolic link
- **THEN** literal paths affect only the named file, escaping or linked
  targets are refused, and deleting an untracked link removes only the link

#### Scenario: Clone destination safety

- **WHEN** a clone names a destination whose existing path passes through a
  symbolic link or resolves outside the Session directory
- **THEN** the Host refuses it as an outside-path failure before running Git and
  writes nothing outside the Session, while an ordinary existing destination
  is still refused as an existing target

#### Scenario: Unknown or stale repository

- **WHEN** a request names an unknown, foreign or removed repository identity
- **THEN** the Host answers repository-not-found without falling back to a
  path or writing to the old directory

#### Scenario: Non-interactive remote operation

- **WHEN** a remote operation needs credentials, receives invalid input or
  exceeds its time bound
- **THEN** it rejects option-like input before Git, never waits indefinitely
  for input, and reports a failure or timeout

#### Scenario: Timed-out command with hook descendants

- **WHEN** a Git command with a hook exceeds its time bound while a hook
  descendant keeps the command's output open
- **THEN** the Host reports a timeout, stops the process as far as the platform
  allows and answers within a bounded time
