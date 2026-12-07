### Requirement: Section headers stay pinned while scrolling

Each collapsible section header SHALL remain visible at its resting offset for
as long as any part of its own section still reaches below that offset. The
Workspace header SHALL rest and pin at the top edge of its scrolling pane, and a
nested change-group header SHALL rest and pin directly below the Workspace
header. A header SHALL already rest in that position before its pane is
scrolled, so beginning to scroll the pane SHALL NOT shift either the Workspace
header or a nested group header; only the rows SHALL move beneath them. A pinned
header SHALL paint the host's opaque surface from its resting position down, so
the rows scrolling beneath it are hidden and no part of a row is visible above
or through it. A header SHALL show the host's hover highlight while the pointer
is over any part of it, and the highlight SHALL stay inside the header's
rounded corners. The commit graph header SHALL follow the same rule as every
other top-level header, and a header's action control SHALL add its own hover
highlight above the header's highlight while its toggle keeps only the header
highlight. At most one nested change-group header SHALL be pinned while the
Workspace header stays pinned above it: while a group header is pinned, the
next group's header SHALL keep its normal position until the pinned group's
section has left, and SHALL then take that place. A pinned header SHALL keep
its toggle, its count where it shows one, and its context menu usable. A pane
whose content fits without scrolling SHALL show every header in its normal
position.

#### Scenario: A group header stays while its rows scroll

- **GIVEN** the unstaged group is taller than the Workspace pane
- **WHEN** the user scrolls the Workspace list down
- **THEN** the Workspace header stays at the top edge of the pane and the
  unstaged group header stays directly below it while the group's rows pass
  beneath them

#### Scenario: Scrolling does not shift the headers

- **GIVEN** a change group is taller than its pane and the pane is at its top
- **WHEN** the user begins to scroll the pane
- **THEN** the Workspace header stays flush at the pane's top edge, the group
  header stays directly below it, and only the rows move beneath them

#### Scenario: Rows do not show through a pinned header

- **WHEN** rows scroll under a pinned group header
- **THEN** the header's opaque surface hides them

#### Scenario: Nothing shows above a pinned header

- **GIVEN** a group is taller than its pane
- **WHEN** the user scrolls so that a row crosses the top edge of the pane
- **THEN** the Workspace header's surface begins at the pane's top edge, the
  pinned group header's surface begins directly below it, and no sliver of a row
  appears above either header or between them

#### Scenario: Hovering a header highlights it

- **WHEN** the pointer moves over the Workspace header, a nested group header
  or the commit graph header, whether it is pinned or in its normal position
- **THEN** that header shows the host hover highlight over its surface and the
  rows beneath a pinned header stay hidden

#### Scenario: The graph header keeps the whole-header highlight

- **WHEN** the pointer moves over the commit graph header, including the space
  between its controls
- **THEN** the header shows the hover highlight over its whole surface, and its
  controls add their own highlight only while the pointer rests on them

#### Scenario: Only one nested header is pinned

- **GIVEN** a nested group header is pinned below the Workspace header
- **WHEN** the user scrolls past that group's last row and the next group
  reaches the pinned position
- **THEN** the previous header leaves with its group and only the next group's
  header is pinned below the Workspace header

#### Scenario: The Workspace header stays while its groups scroll

- **GIVEN** the Workspace section contains several groups taller than the pane
- **WHEN** the user scrolls through every group
- **THEN** the Workspace header stays at the pane's top edge and each group
  header pins beneath it only while its own group is in view

#### Scenario: The pinned header keeps its controls

- **WHEN** the user activates a pinned group header's toggle or opens its
  context menu
- **THEN** the section collapses or expands as usual and the menu opens with
  that group's actions

#### Scenario: The graph pane pins its own header

- **WHEN** the user scrolls the graph pane
- **THEN** the graph header stays at that pane's top edge while the Workspace
  pane keeps its own scroll position

#### Scenario: Short panes keep their headers in place

- **GIVEN** the Workspace list fits in its pane without scrolling
- **WHEN** the panel is shown
- **THEN** the Workspace header and every group header stay in their normal
  positions
