### Requirement: Tag operations

The Source Control menu's **Tags** submenu SHALL offer **Create Tag...**,
**Delete Tag...**, **Delete Remote Tag...** and **Push Tags**. Create Tag
SHALL ask for a name and optional message at HEAD, making a lightweight tag
when the message is empty and an annotated tag otherwise. Delete Tag SHALL list
the local tags and ask for confirmation before deleting one locally. Delete
Remote Tag SHALL list the configured remotes, ask which remote to use, then ask
for a tag name and delete that tag from the remote without deleting the local
tag. Push Tags SHALL push every local tag to the default remote.

Empty names and cancellations SHALL run no Git. These actions SHALL require a
configured remote where Git does, SHALL report Git's failure, and SHALL refresh
the tag list, summary and graph after success.

#### Scenario: Create an annotated tag

- **WHEN** the user enters a name and a message under Create Tag...
- **THEN** an annotated tag is created at HEAD and appears in the tag list

#### Scenario: Delete a local tag

- **WHEN** the user picks a tag under Delete Tag... and confirms
- **THEN** the tag no longer exists locally and no remote tag changes

#### Scenario: Delete a remote tag

- **GIVEN** a remote `origin` and a tag `v1`
- **WHEN** the user chooses origin and enters `v1` under Delete Remote Tag...
- **THEN** `v1` is deleted from origin while the local tag stays

#### Scenario: Push every tag

- **WHEN** the user chooses Push Tags
- **THEN** every local tag reaches the default remote
