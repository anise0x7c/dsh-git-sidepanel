# Add the AI commit log

## Why
AI commit-message generation can fail or stall after the Toast disappeared, and the Git output channel does not record model routes, prompt shape or stream timing, so users cannot diagnose why a generation went wrong.

## What Changes
Keep a second bounded per-Session output channel for commit-message generation and open it from the toolbar menu as an AI commit log card, with the same rows, polling and controls as the Git output log. The channel records route, repository and prompt shape, stream timing, answer length and bounded failures, never diff text, prompt text or the generated message.

## Non-goals
- Capturing raw model prompts, completions or provider request bodies.
- Persisting either output channel across a Host restart or exporting it to a file.
- A text editor, search or filtering control in either output card.
- Changing what the commit box does with a successful answer.
