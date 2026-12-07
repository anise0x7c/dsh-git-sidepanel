### Requirement: Commit graph colors

Graph lines SHALL use a restyled palette that is clearly distinct from Code OSS's
Source Control Graph while keeping the same hue families and readable contrast: a
new line SHALL take the next color of the five-color rotation `#D6A700` (gold),
`#E0065B` (crimson), `#A66200` (copper), `#3EAD76` (emerald), `#9362F4`
(violet), in the order lines are created from the top of the graph and
restarting after the fifth. A first parent SHALL continue its child's line
color. A commit that carries the checked-out branch SHALL color the line it
continues blue, a commit that carries that branch's upstream SHALL color it
purple, and a commit that carries the branch's base branch SHALL color it
orange, in that priority; a new line toward such a commit SHALL take that color
instead of a rotation color. The blue SHALL be `#0088CD` in the light theme and
`#00A8FB` in the dark theme, the purple `#81359C` in the light theme and
`#C27FDD` in the dark theme, and the orange `#F66140` in both. The blue and
purple SHALL switch between their light and dark variants with the host theme.
Every color SHALL keep at least a 2:1 contrast ratio against the panel
background in both themes. The base branch SHALL be the remote branch configured
as the branch's Code OSS merge base, otherwise the default branch of the default
remote, and SHALL only apply when it differs from the upstream. A node SHALL
take the color of the line its first parent continues, or of its incoming line
when it has no parents, and a joining line SHALL keep its own color until it
reaches the node.

#### Scenario: Colors rotate per new line

- **WHEN** six branch lines are opened one after another without special
  references
- **THEN** they take the five rotation colors in order and the sixth line
  repeats the first color

#### Scenario: Checked-out branch is blue

- **WHEN** the checked-out branch points at a listed commit
- **THEN** that commit's node and the line toward its first parent are blue and
  the line keeps that color down to the next commit that changes it

#### Scenario: Upstream and base branches

- **WHEN** the checked-out branch's upstream and its base branch point at other
  listed commits
- **THEN** the upstream commit's line is purple and the base branch commit's
  line is orange

#### Scenario: Theme follows the application

- **WHEN** the application switches between light and dark themes
- **THEN** the checked-out and upstream colors switch to their matching variant
  without reloading the tab, while the rotation colors and the base color stay
  the same

#### Scenario: Colors stay legible in both themes

- **WHEN** the panel renders in the light theme or in the dark theme
- **THEN** every line, node and badge color keeps at least a 2:1 contrast ratio
  against the panel background
