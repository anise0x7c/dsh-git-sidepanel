### Requirement: Non-interactive remote execution

The Host MUST execute remote operations in the Session's repository without a
shell, MUST NOT accept a repository path from the browser, MUST validate every
remote name and URL before using it as a Git argument, and MUST NOT wait
indefinitely for an interactive credential prompt. It MUST disable the
terminal prompts Git controls and MUST bound every remote command. A remote
operation that exceeds the Host's time bound MUST fail with a reported timeout
instead of remaining pending. Adding a remote URL SHALL be treated as
user-authorized repository configuration; Git's configured transports,
credential helpers and hooks remain part of the local trust boundary.

#### Scenario: Option-like input is rejected

- **WHEN** a request supplies a remote name or URL that begins with a dash or
  is otherwise not a valid remote name or URL
- **THEN** the Host rejects the request before running Git and the repository
  is unchanged

#### Scenario: Credentials are unavailable

- **GIVEN** a remote requires an interactive credential that the Host cannot obtain
- **WHEN** the user fetches, pulls, or pushes
- **THEN** the operation ends with Git's message or the Host's timeout error
  instead of waiting indefinitely for input

#### Scenario: A remote operation times out

- **GIVEN** a remote operation runs longer than the Host allows
- **WHEN** the bound is reached
- **THEN** the Host stops the Git process and reports a timeout failure
