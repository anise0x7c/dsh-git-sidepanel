### Requirement: Independent change and graph panes

The panel SHALL present the Workspace section above the Commit Graph section in
two vertically stacked panes that scroll independently, separated by a divider
while both content partitions are shown. When one of the two views is hidden,
the remaining content partition SHALL take all available height and no divider
SHALL be rendered; a hidden partition SHALL keep its DOM, loaded data and
scroll state without taking height. All the folding and divider rules below
apply while both content partitions are shown. The user SHALL be able to move the divider by
dragging it while both panes show expanded content, and both panes SHALL keep a
usable minimum height. Scrolling one pane SHALL NOT move the other or change
its scroll position. The divider SHALL be reachable by keyboard and SHALL
change the split with the arrow keys. Opening a commit's details SHALL overlay
the split with a card without resizing or unmounting either pane, and returning
SHALL reveal the same split with the ratio and scroll positions the user left.

The workspace pane SHALL fold away when the Workspace section is collapsed,
keeping only that section's header. When the Workspace section stays expanded
but every nested change group it renders is collapsed, the workspace pane SHALL
keep the Workspace header followed by those nested group headers instead of its
share of the split. The graph pane SHALL fold to its header when the commit
graph section is collapsed. While a pane is folded, the other pane SHALL take
the remaining height, the folded pane's rows SHALL be clipped by the shrinking
pane instead of vanishing first, and the height change SHALL be animated over
the panel's short motion duration. The divider SHALL remain visible while a
pane is folded and SHALL be inert in that state: it SHALL show no hover
highlight, accept no pointer drag, take no keyboard focus and change no ratio.
Expanding the Workspace section, expanding any nested change group, or
expanding the commit graph SHALL animate the pane back to the split ratio in
effect before the fold and SHALL make the divider operable again. A pane that
renders no section at all SHALL be treated as expanded and keep its share of the
split. With a reduced-motion preference the pane SHALL take its new height at
once.

#### Scenario: One content partition fills the height

- **GIVEN** both Workspace and Commit graph are visible
- **WHEN** the user hides either view
- **THEN** the other partition fills the available height and no split divider
  is rendered, while the hidden partition keeps its loaded content and scroll
  position until it is shown again

#### Scenario: Workspace list scrolls on its own

- **WHEN** the Workspace list is taller than its pane and the user scrolls it
- **THEN** only the Workspace pane moves while the graph keeps its own scroll
  position

#### Scenario: Dragging the divider

- **GIVEN** both panes show expanded content
- **WHEN** the user drags the divider upward
- **THEN** the Workspace pane becomes shorter and the graph pane becomes taller

#### Scenario: Keyboard adjustment

- **WHEN** the divider has keyboard focus and the user presses ArrowDown
- **THEN** the Workspace pane grows and the graph pane shrinks

#### Scenario: Minimum pane heights

- **WHEN** the user drags the divider to either extreme
- **THEN** both panes remain at least a usable minimum height

#### Scenario: Details do not move the split

- **GIVEN** the Workspace and graph are visible at a user-selected ratio
- **WHEN** the user opens a commit's details
- **THEN** the card covers the split, and both panes keep their geometry and
  scroll positions underneath it

#### Scenario: Returning from commit details

- **WHEN** the user opens a commit's details and then returns to the split
- **THEN** the Workspace list and graph are revealed with the ratio and scroll
  positions they had before

#### Scenario: Collapsing the graph folds it to its header

- **GIVEN** the Workspace and the commit graph are visible at a user-selected
  ratio
- **WHEN** the user collapses the Commit Graph section
- **THEN** the graph pane folds down to its section header at the bottom edge of
  the panel instead of jumping there, its rows are clipped by the shrinking
  pane, the Workspace pane takes the rest of the height, and the divider stays
  visible between the panes without responding to input

#### Scenario: Expanding the graph restores the split

- **GIVEN** the user collapsed the Commit Graph section
- **WHEN** the user expands it again
- **THEN** the graph pane grows back to the ratio it had before the collapse,
  and the divider accepts drags and keyboard steps again

#### Scenario: Collapsing the workspace folds it to its header

- **GIVEN** the Workspace section lists change groups at a user-selected ratio
- **WHEN** the user collapses the Workspace section
- **THEN** the Workspace pane folds to the Workspace header at the top of the
  split, the graph pane takes the rest of the height, and the divider stays
  visible without responding to input

#### Scenario: Expanding the workspace restores the split and its groups

- **GIVEN** the user collapsed the Workspace section
- **WHEN** the user expands it again
- **THEN** the Workspace pane grows back to the ratio it had before the collapse,
  its nested groups keep the open states they had, and the divider accepts
  drags and keyboard steps again

#### Scenario: Collapsing every nested group folds the workspace to its headers

- **GIVEN** the Workspace section is expanded and none of its groups is collapsed
- **WHEN** the user collapses every nested group
- **THEN** the Workspace pane folds to the Workspace header followed by the
  nested group headers, the graph pane takes the rest of the height, and the
  divider stays visible without responding to input

#### Scenario: One expanded group restores the pane

- **GIVEN** every nested group in the Workspace pane is collapsed
- **WHEN** the user expands one nested group
- **THEN** the Workspace pane grows back to its share of the split at the ratio
  it had, and the divider accepts drags and keyboard steps again

#### Scenario: One group does not fold the workspace

- **GIVEN** the Workspace section lists several groups at a user-selected ratio
- **WHEN** the user collapses one nested group while another stays expanded
- **THEN** the Workspace pane keeps its ratio, its height and an operable
  divider, and only that group's rows disappear

#### Scenario: A collapsed divider ignores input

- **GIVEN** a pane is folded so the divider is inert
- **WHEN** the user hovers it, drags it or presses an arrow key while it is
  targeted
- **THEN** it shows no hover highlight, takes no focus and the split does not
  move

#### Scenario: Reduced motion skips the fold animation

- **GIVEN** the user prefers reduced motion
- **WHEN** the user collapses the Workspace section or every nested group
- **THEN** the pane takes its header height at once and the divider is inert

#### Scenario: A clean workspace keeps its pane

- **GIVEN** the working tree is clean so the Workspace section renders no group
- **WHEN** the panel shows the clean-workspace text inside the Workspace section
- **THEN** the Workspace pane keeps its share of the split and the divider still
  responds to input
