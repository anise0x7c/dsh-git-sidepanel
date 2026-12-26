### Requirement: Prompts, confirmations and notifications

Discard, stage-all-and-commit, abort-merge, naming, deletion and the toolbar
repository/branch picker prompts SHALL appear in one bottom-anchored floating
surface within the Git panel, overlaying the content without resizing or
scrolling the panes. The toolbar picker SHALL use this same surface for its
repository and branch lists in two independently scrolling side-by-side columns
at every panel width, truncating overflowing picker text with an ellipsis, with
a filter field and Close but no confirm action:
switching a repository or checking out a branch SHALL apply at once while the
surface stays open, and Close or Escape SHALL only close it. The surface SHALL
follow host theme, motion and reduced-motion preferences, keep a readable solid
fallback when backdrop filtering is unavailable, accept no input while leaving,
and show only one prompt at a time; a newer idle prompt SHALL replace an older
one without running its command and a leaving prompt SHALL run no Git.

The floating surface SHALL separate its copy and fields from its action
footer. Long text and labels SHALL wrap, excess content SHALL scroll while the
actions stay reachable, and a failed reference operation SHALL keep its
entered values and failure visible. It SHALL expose a named dialog and, when it
carries explanatory copy, associate that copy as its description for assistive
technology; the toolbar picker has no body copy. Plain confirmations SHALL focus Cancel,
while creation and reference forms focus their first field, and the toolbar
picker SHALL focus its filter field. While a prompt is active it SHALL be a
modal dialog that makes the rest of the panel inert and hidden from assistive
technology without changing the panel's layout, keeps Tab and Shift+Tab within
its available controls (skipping disabled, hidden and hidden-from-assistive-
technology controls), and no longer traps focus or answers Escape while it is
leaving. Escape SHALL be handled from anywhere in the document while a prompt
is active: it SHALL cancel an idle prompt without running Git, a busy prompt
SHALL consume it without cancelling and reject duplicate submission, and an
IME composition SHALL neither cancel nor have its default prevented. Escape
SHALL be consumed so a menu or card underneath does not also act on it. A tag
annotation SHALL accept ordinary Enter as a newline and submit only through
its button or Ctrl/Cmd+Enter.

Cancelling, closing or successfully completing a prompt SHALL restore focus to
the control or row that opened it, including the menu trigger when a command
came from an auto-focused menu item; focus SHALL not move to a detached
control or override a newer prompt that owns focus.

Every success and failure SHALL use DSH's native Toast when available, in the
user's language and with the host's placement, replacement and dismissal
behavior. Successes SHALL use the success presentation; failures and refusals
SHALL use the warning presentation. A retryable read failure SHALL offer one
retry action on the Toast and keep a compact retry state in the pane after the
Toast fades. Notifications SHALL not insert layout into the panel or move its
lists or split; missing or failing host notifications SHALL not block
operations or masquerade as Git failures.

Failure notices and panes whose Host failure code has no localized copy SHALL
display bounded text that omits remote credentials, sensitive query parameters
and absolute filesystem paths; mapped failure codes SHALL keep their localized
copy.

A newer remote prompt request, another operation prompt, opening the output
card, hiding the panel or changing its repository SHALL supersede a pending
Remove Remote or Publish Branch request. A superseded request SHALL not show a
prompt, report its late failure or start publishing, while a Git operation
already started continues.

Why: prompts guard destructive work, and notifications must be visible without
making the repository state or the panel geometry jump around.

Boundary: confirmations before discard, branch deletion, stash/tag drop and
remote removal are product safety rules; only one prompt or operation may own
the panel at a time. Host notification absence is a presentation fallback,
not a Git failure.

#### Scenario: Cancel and focus

- **WHEN** the user opens a discard confirmation or a branch/tag naming form
  and presses Escape while idle
- **THEN** the prompt closes without running Git, focus returns to where it
  came from, and a busy operation refuses duplicate submission

#### Scenario: Modal prompt

- **WHEN** the user opens a discard confirmation or a menu-command form
- **THEN** the dialog is modal, the panel background is inert and hidden from
  assistive technology, Tab cycles within the dialog, and Escape from anywhere
  in the document cancels it when idle and returns focus to the opener

#### Scenario: Notification without layout shift

- **WHEN** an operation succeeds or fails
- **THEN** one native Toast reports it without adding a notice row to the
  panel, and a retryable read failure can be retried from the Toast

#### Scenario: Superseded remote prompt

- **GIVEN** Remove Remote or Publish Branch is waiting for a remote list
- **WHEN** the user opens another prompt, the output card, or switches
  repository
- **THEN** the old request does not later open a prompt, report its failure or
  start publishing
