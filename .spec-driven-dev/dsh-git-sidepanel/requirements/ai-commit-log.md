### Requirement: AI commit log

The Host SHALL keep a second bounded in-memory output channel per Session for
commit-message generation, separate from the Git output channel, so Git traffic
cannot evict a generation trace. Every generation SHALL add entries for its
request start, the model route, the repository's branch and changed-file count,
the prompt shape (file-excerpt and recent-subject counts, character count,
truncation and skipped credential paths), the model call start, the first text
latency, the stream finish reason, the generated message length and the total
duration. A failed generation SHALL add an error entry naming its stable failure
code and a bounded failure message. The channel SHALL keep at most 1,000 entries,
SHALL NOT record diff text, prompt text or the generated message, and SHALL be
read and cleared independently from the Git channel through the guarded RPC for
the calling Session.

The **AI Commit** tab of the output card SHALL show one row per commit entry
with its timestamp, level, scope and message, without running a Git command or a
generation. The tab SHALL poll the commit channel while it is visible, SHALL
scroll to the newest entry as entries arrive, and SHALL offer Refresh and Clear
controls that affect only the commit channel. It SHALL show loading, a
generation-specific empty state and failure states, and a note when the channel
dropped entries the card had not read. Switching away from the tab SHALL stop
its polling without closing the card or losing its rows and cursor.

#### Scenario: Inspecting a successful generation

- **GIVEN** the user generated a commit message for the working tree
- **WHEN** the user chooses Show Output and activates the AI Commit tab
- **THEN** the card lists timestamped `suggest` rows for the model route, prompt
  shape, first text, finish reason and generated message length

#### Scenario: Inspecting a failed generation

- **GIVEN** a generation failed because no model route is available
- **WHEN** the user opens the AI Commit tab
- **THEN** the newest row is an error naming `model-unavailable` and the failure
  message, and the box still holds its text

#### Scenario: Repository data stays out of the log

- **GIVEN** a generation describes a changed file with a distinctive diff line
- **WHEN** the user opens the AI Commit tab
- **THEN** no row contains that diff line, the prompt text or the generated
  message, and the rows carry counts and durations instead

#### Scenario: Clearing only the AI commit log

- **GIVEN** both channels hold entries
- **WHEN** the user activates Clear on the AI Commit tab
- **THEN** the Host removes only the commit-channel entries, the tab shows its
  empty state, and switching back to Git still lists the Git entries

#### Scenario: The commit channel fills up

- **GIVEN** the commit channel filled and discarded entries the card had not read
- **WHEN** the card next polls the AI Commit tab
- **THEN** it keeps the entries it already shows and notes that earlier output
  was dropped

#### Scenario: No repository still exposes the AI log

- **GIVEN** the Session's directory is not a Git repository
- **WHEN** the user chooses Show Output and activates the AI Commit tab
- **THEN** the tab opens with its empty state instead of being unavailable
