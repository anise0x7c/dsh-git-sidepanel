# Add one-click AI commit message generation

## Why
Writing the commit message is the manual step left in the commit box; the Session already has a model route, so one click can summarize the uncommitted changes.

## What Changes
The commit box gains an AI commit message control that asks the Session's model for a Simplified Chinese message, fills the box only while it still holds the text from when generation started, offers an undo Toast, filters credential-looking paths out of the request, and reports stable failures.

## Non-goals
- (optional) What this change deliberately leaves out.
