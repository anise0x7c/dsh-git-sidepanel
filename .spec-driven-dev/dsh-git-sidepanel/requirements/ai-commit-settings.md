### Requirement: AI commit settings

The plugin SHALL offer a settings form on the page of its component on DSH's
Plugins page — the page the component's name in the bundle's "Components"
section opens — that configures AI commit-message generation: the answer's
language (the recent commits' language, Simplified Chinese or English), the
model route (the Session's model, the profile default, or a chosen provider and
model), the changes described (all uncommitted changes or staged changes only)
and extra instructions appended to the model's instructions. The form SHALL
preview the prompt its current values produce — the system instructions and the
user message with placeholders — one block at a time, chosen from the keyboard
as well as the pointer — and that preview SHALL carry no repository content.
Every field SHALL show all the members of a short choice at once, SHALL mark an
edit that is not saved yet, and SHALL offer to put its own default back into the
draft; that control SHALL name its field and leave the keyboard focus on the
field it changed. For a chosen route the form SHALL offer the providers and models the
Host advertises, and SHALL accept typed ids when the Host lists none. Only an
explicit save SHALL write, to the plugin's configuration in the active profile;
a saved change SHALL reach the next generation without restarting the plugin,
and SHALL NOT run Git or call a model. The form SHALL refuse to save an
incomplete chosen route or a value over the Host's limit, SHALL keep the user's
edits and report the refusal when the Host refuses a save, SHALL drop the user's
edits on request, and SHALL restore the defaults only after a second request
confirms it; a pending restore SHALL also be dropped on request or by pressing
Escape or by leaving the form. The save controls SHALL stay reachable while the
page scrolls, Ctrl/Cmd+S SHALL save from anywhere in the form, and the action
bar SHALL say why a save is unavailable. A provider or model the Host no
longer lists SHALL stay visible as the saved choice. With nothing saved,
generation SHALL behave as if no setting existed. A Host that offers no plugin
settings form SHALL leave the panel fully usable.

#### Scenario: Saving a setting

- **GIVEN** the settings form shows the saved values
- **WHEN** the user changes the language, saves, and generates a message
- **THEN** the profile stores the chosen language, the plugin keeps running
  without restarting, and the next request instructs the model to write in that
  language

#### Scenario: The preview follows unsaved values

- **GIVEN** the settings form is open
- **WHEN** the user edits a value without saving
- **THEN** the preview shows the prompt those values produce, with no
  repository content, and the profile is unchanged

#### Scenario: A refused save keeps the draft

- **GIVEN** the user changed a value
- **WHEN** the Host refuses the save
- **THEN** the form reports the refusal, keeps the edited value, and reloads
  the saved values without discarding the edit

#### Scenario: Restoring the defaults

- **GIVEN** the profile stores AI commit settings
- **WHEN** the user activates the restore-defaults control
- **THEN** nothing is written until the user confirms
- **AND** after the confirmation the stored section is dropped and every field
  shows its default again

#### Scenario: A saved model the Host no longer lists

- **GIVEN** the saved route names a provider or model the Host does not
  advertise
- **WHEN** the user opens the settings form
- **THEN** the form still shows that saved choice, and a generation uses it
  until the user picks another

#### Scenario: A chosen route needs a provider and a model

- **GIVEN** the user selected the chosen model route
- **WHEN** no provider or no model is selected
- **THEN** the form offers the advertised providers and their models, and
  saving stays unavailable until both are chosen

#### Scenario: Putting one field's default back

- **GIVEN** a field holds a value other than its default
- **WHEN** the user activates that field's restore control
- **THEN** the field shows its default in the draft, the form reports unsaved
  changes, and nothing is written until the user saves

#### Scenario: A Host without a settings form

- **GIVEN** the running Host exposes no plugin configuration form
- **WHEN** the user opens the component's page and the Git panel
- **THEN** no settings form is shown and generation keeps its default behavior
