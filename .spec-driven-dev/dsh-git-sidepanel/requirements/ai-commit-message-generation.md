### Requirement: AI commit message generation

The commit box SHALL offer an AI commit message control that asks the model
route the plugin's AI commit settings select — by default the Session's route,
the selection the conversation projects, otherwise the profile's default route
— for a message describing the changes those settings select, all uncommitted
changes unless staged changes only is saved, and SHALL fill the message box
with the answer. With no setting saved the answer SHALL use the main language
of the repository's recent commit subjects and English when the repository has
no history. The control SHALL run no Git mutation, so a generation SHALL NOT
commit, stage, discard or lock any Git operation, and the box SHALL stay
editable while it runs. A generation SHALL fill the box only
while the box still holds the text it held when the generation started, and
SHALL offer an undo Toast that restores that earlier text only while the box
still shows the generated answer. A late answer that arrives after the user
typed, or after a commit cleared the box, SHALL be discarded without changing
the box. The control SHALL be unavailable while another Git operation runs or
while the working tree has nothing to describe, SHALL report its running state
to assistive technology, and SHALL leave the request free of credential-looking
paths. While a generation runs, the control SHALL keep the sparkle icon it
shows at rest and drift that icon up and down around its resting place in a
smooth wave, so it rises above and sinks below that place instead of only
lifting from it; the control SHALL NOT replace the icon with a progress glyph,
and SHALL hold the icon still when the user prefers reduced motion.

#### Scenario: Generating a message for the changes

- **GIVEN** the working tree has uncommitted changes, the Session has a model
  route and no AI commit setting is saved
- **WHEN** the user activates the AI commit message control
- **THEN** the box eventually holds a commit message describing those changes
  in the main language of the recent commit subjects, and the control stopped
  reporting progress

#### Scenario: A chosen language replaces the repository's habit

- **GIVEN** the recent commit subjects are Chinese and the saved language is
  English
- **WHEN** the user generates a message
- **THEN** the request instructs the model to write in English and no longer
  to follow the recent subjects' language

#### Scenario: A typed message wins over a late answer

- **GIVEN** a generation is running and the box was empty when it started
- **WHEN** the user types a message before the answer arrives
- **THEN** the box keeps the typed message

#### Scenario: An answer that arrives after a commit is discarded

- **GIVEN** a generation is running and the box was empty when it started
- **WHEN** the user commits and the box clears before the answer arrives
- **THEN** the box stays empty and no undo Toast is offered

#### Scenario: Undo restores only the text it replaced

- **GIVEN** a generated message replaced the box's earlier text and still fills
  the box
- **WHEN** the user activates the undo Toast
- **THEN** the box holds the earlier text again
- **AND** when the user edited the generated message first, activating undo
  leaves the edited text in place

#### Scenario: Credential-looking paths stay out of the request

- **GIVEN** the working tree changes include an untracked `.env`, an untracked
  `id_rsa` and one ordinary file
- **WHEN** the user generates a message
- **THEN** the request carries the ordinary file's change and neither credential
  file's content, and the request says how many files were skipped

#### Scenario: Nothing to describe

- **GIVEN** the working tree is clean, every change is a credential-looking
  path, or the saved scope is staged changes only and nothing is staged
- **WHEN** the user activates the control
- **THEN** the panel reports that nothing can be described and the box is
  unchanged

#### Scenario: A failed or timed-out generation changes nothing

- **WHEN** the model fails, answers empty, stops at its token limit, or does not
  answer within the deadline
- **THEN** the box keeps its text, the control stops reporting progress, and the
  failure Toast names the reason

#### Scenario: No model route

- **GIVEN** the profile has no model backend, or the saved route names a custom
  model without both its provider and its model
- **WHEN** the user activates the control
- **THEN** the panel reports that no model route is available and every other Git
  operation keeps working

#### Scenario: The waiting control bounces its own icon

- **GIVEN** the working tree has uncommitted changes and the Session has a model
  route
- **WHEN** a generation has started and has not finished
- **THEN** the control still shows its sparkle icon, drifts that icon above and
  below its resting place in a smooth wave, and keeps reporting that it is
  generating

#### Scenario: Reduced motion keeps the waiting icon still

- **GIVEN** the user prefers reduced motion
- **WHEN** a generation runs
- **THEN** the control still reports that it is generating, but its sparkle does
  not move
