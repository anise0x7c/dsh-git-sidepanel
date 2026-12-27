### Requirement: Host trust and execution boundaries

Git commands SHALL run on the Host for the repository resolved from a
Host-assigned identity for the Session. The browser SHALL exchange structured
status and operation payloads and SHALL never supply a trusted repository
root; Host discovery SHALL enumerate its candidates from the filesystem and
resolve repository roots and kinds only through the same controlled Host Git
execution.
Repository identities SHALL be scoped to their Session, opaque and unforgeable,
and SHALL NOT be usable from another Session or another plugin instance. Every
use SHALL recheck that the target still exists, is still a repository root and
remains within the allowed scope: the repository containing the Session
directory or one below it. Unknown, foreign, tampered, malformed, removed or
out-of-scope identities SHALL fail with a dedicated repository-not-found result
without a path fallback or revealing another directory. An identity issued by
an earlier plugin instance SHALL remain unknown after the plugin instance
reloads, rather than resolving to any repository. A repository removed and
recreated at the same canonical path SHALL keep resolving under the identity
the current plugin instance assigned to it.

The local routes SHALL use the Host's owner-Peer (or equivalent Connection)
admission and the local trust fence as their caller boundary. Session and
repository identities are addressing and directory namespaces, not caller
authentication: a trusted local Peer that can reach the routes MAY address any
Session whose identity it knows, and the plugin SHALL NOT be presented as
multi-user or cross-connection isolation on a shared Host. A malformed or
oversized Session identity SHALL be rejected as a bad request before resolving
a directory, and a well-formed unknown Session SHALL fail as not found without
running Git.

Watch subscriptions SHALL be keyed by a Session label and an unguessable panel
identity. Releasing a subscription SHALL name its Session and current
subscription target, and unknown, foreign or stale releases SHALL not remove
another Session label's or a newer subscription, even after the Session's
directory is gone. The Session label scopes releases and watcher errors; it
SHALL NOT be presented as caller authentication.

The Host MUST run Git without a shell and with argument vectors, in a
controlled non-interactive environment that ignores inherited Git-specific
environment variables. Repository-configured fsmonitor commands MUST NOT run
when the plugin reads status or runs another Git command. Accepted
repository-relative file paths for staging, unstaging, discarding and diff
reads MUST be treated literally rather than as patterns, accepted ordinary
names beginning with two dots, and rejected when absolute or escaping the
repository. A staging, unstaging, discarding or diff request MAY name the
file's rename source, which MUST pass the same literal repository-relative
checks, and a diff path or rename source MUST NOT pass through a symbolic
link; a discard
MUST name whether it acts on the working copy or the index, and its untracked
flag remains only a request that Git's index verifies. Untracked preview and
deletion MUST verify that the target is
actually untracked and not ignored, refuse symbolic links, non-regular files
and symbolic-link parent directories, and delete an untracked symbolic link
without following or changing its target. Ignore writes MUST refuse a linked
or non-regular `.gitignore`. Conflict block resolution MUST act only on an
ordinary working-tree file, refuse a symbolic link, non-regular file or
symbolic-link parent before changing anything, and leave the target and index
untouched when refused.

Remote operations MUST validate every remote name and URL, reject empty,
malformed, duplicate or option-like input before Git runs, disable terminal
credential prompts, and bound each command so a timeout is reported and the
process is stopped. A timed-out command SHALL stop the process and any
descendants it started even when a descendant keeps the command's output open,
and SHALL still answer within a bounded time; on POSIX this covers the
command's whole process group, while on Windows it guarantees the direct child
and the bounded answer. A browser cancellation or disconnect SHALL stop the
Git process group started for that request and classify it as cancelled,
distinct from a timeout, output limit or ordinary failure; a completed
response SHALL never cancel later work. An output-limit failure SHALL be
reported as such and SHALL not be reported as a timeout. Git that cannot start
SHALL be reported as unavailable Git, a timeout SHALL report its timeout
reason, and an ordinary non-zero exit SHALL be reported as a command failure;
these states SHALL remain distinct and SHALL not collapse an output limit,
timeout or cancellation into unavailable Git or a generic command failure. A
status read whose complete untracked listing exceeds the output bound SHALL
retry as a bounded collapsed listing and report explicitly that the list is
collapsed, rather than failing the whole status; if the collapsed listing also
exceeds the bound, it SHALL report the output-limit failure. A
user-added remote URL counts as
authorized repository configuration, and normal local Git configuration
remains active; Git's configured transports, credential helpers and hooks
remain part of the local trust boundary and may execute commands or use
stored credentials.

Clone destinations SHALL be checked before Git runs: a destination whose
existing path passes through a symbolic link, including the destination
itself, or resolves outside the real Session directory SHALL be refused as an
outside-path failure without writing outside the Session. An ordinary existing
destination SHALL remain an existing-target failure.

Both local routes MUST require owner admission, which the Host SHALL enforce
before the handler runs; a request refused by that admission SHALL NOT reach
the handler, run Git or read the request body. The plugin SHALL enforce the
local trust fence — loopback, bundle header, Host header and same-origin
markers — before any method check, body read or Git work, answer an untrusted
request with its JSON failure envelope, and keep the fence no wider than that.

AI requests and logs SHALL stay within the same local data-minimization
boundary: only the configured model provider receives selected change excerpts,
credential-looking paths are omitted with a count, and logs are keyed by
Session label and omit diff text, prompts, generated messages, command stdout
and absolute repository paths; a known repository path in failure text is
redacted. Stored log entries are separated by Session label, which SHALL NOT be
presented as caller authentication.

Failure text SHALL be bounded and redacted before it reaches the browser or a
log: remote URL userinfo and credential-like query parameters are removed or
replaced with placeholders, paths under a known repository root become
repository-relative or placeholders, and other absolute filesystem paths
become placeholders. Unexpected Host exceptions SHALL return and log a
sanitized, bounded message rather than the raw exception text, stack trace or
oversized output. Remote lists returned to the browser SHALL use the same
redaction without changing stored remote configuration or the URLs Git uses
for network operations.

Why: the plugin handles untrusted paths, filenames, diffs and model input, and
its browser half must never gain the ability to point Git at an arbitrary
directory or leak repository contents.

Boundary: internal identity formats, admission implementation, watch
registries and trust-token details are architecture contracts in
`docs/ARCHITECTURE.md`; this requirement states only the observable safety
guarantees.

#### Scenario: Path and symlink safety

- **WHEN** a request names a pattern-shaped filename, a double-dot-prefixed
  filename, an escaping path, an untracked symbolic link or a linked conflict
  working file
- **THEN** literal paths affect only the named file, escaping or linked
  targets are refused, deleting an untracked link removes only the link, and
  conflict block resolution leaves the link and its target unchanged

#### Scenario: Rename-aware file actions

- **WHEN** a staging, unstaging, discarding or diff request names a file and
  its rename source
- **THEN** both paths are validated as literal repository-relative paths and
  an option-shaped, malformed, escaping or linked source is refused before Git
  runs

#### Scenario: Clone destination safety

- **WHEN** a clone names a destination whose existing path passes through a
  symbolic link or resolves outside the Session directory
- **THEN** the Host refuses it as an outside-path failure before running Git and
  writes nothing outside the Session, while an ordinary existing destination
  is still refused as an existing target

#### Scenario: Unknown or stale repository

- **WHEN** a request names an unknown, foreign, tampered, malformed or removed
  repository identity, or one whose target left the allowed scope
- **THEN** the Host answers repository-not-found without falling back to a
  path or writing to the old directory

#### Scenario: Identity from an earlier plugin instance

- **WHEN** a request names a repository identity issued before the plugin
  instance was reloaded
- **THEN** the Host answers repository-not-found for the old identity without
  resolving the repository's directory, while the current plugin instance
  serves the repository under its current identity

#### Scenario: Valid, unknown and malformed Session identities

- **WHEN** a request names a valid Session, a well-formed Session that does not
  exist, or a malformed or oversized Session identity
- **THEN** the valid Session is served, the unknown Session fails as not found
  without running Git, and the malformed identity fails as a bad request before
  any directory lookup or Git work

#### Scenario: Trusted local Peer addresses a known Session

- **WHEN** a trusted local Peer behind the route admission and trust fence names
  another existing Session
- **THEN** the Host serves that Session's working directory and repository
  identities, because Session identity is addressing rather than per-Session
  authentication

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

#### Scenario: Distinct Git failure states

- **WHEN** Git cannot start, exceeds its output bound, times out or exits
  non-zero
- **THEN** the Host reports unavailable Git, an output-limit failure, a timeout
  or a command failure respectively, and the panel localizes the unavailable
  Git, timeout and output-limit failures without presenting the last two as
  unavailable Git

#### Scenario: Cancelled request stops its Git process group

- **WHEN** the browser aborts a request or disconnects while its Git command is
  running
- **THEN** the Host stops that command's process group, records it as cancelled
  rather than timed out, never cancels later work after a normal response, and
  keeps serving other requests

#### Scenario: Inherited environment and repository fsmonitor

- **WHEN** the Host inherits Git-specific environment variables or a repository
  configures a fsmonitor command
- **THEN** Git operations act on the resolved repository and do not run that
  fsmonitor command, while configured hooks, credential helpers and transports
  remain trusted local behavior

#### Scenario: Redacted and bounded failure text

- **WHEN** a Git, remote or unexpected Host failure carries a URL with
  credentials, a sensitive query parameter, an absolute path or very long
  output
- **THEN** the browser response and Host log contain bounded, redacted text
  without credentials, sensitive query values or absolute paths, and a
  remote list shows redacted URLs while the stored remote configuration still
  carries the real URL
