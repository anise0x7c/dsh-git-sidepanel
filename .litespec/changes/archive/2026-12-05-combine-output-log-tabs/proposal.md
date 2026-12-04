# Combine the Git and AI logs in one card

## Why
The Git output and AI commit log were separate cards and menu entries, so users had to leave one log to inspect the other and the toolbar carried two overlapping commands.

## What Changes
Show one output card with Git and AI Commit channel tabs. One Show Output command opens the card on the last tab; Refresh and Clear act on the visible tab, and each tab keeps its rows and cursor.

## Non-goals
- Merging the two Host channels into one buffer; they stay separately capped and filtered.
- Persisting the selected tab across panel remounts or Web reloads.
- Adding search, filtering or export to either tab.
