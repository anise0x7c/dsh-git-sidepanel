# Bounce the AI commit sparkle while it waits

## Why
The AI commit control swaps its sparkle for a spinning refresh glyph while the model writes, so the control changes identity and reads like a generic spinner instead of a playful waiting sparkle.

## What Changes
While a generation runs, the control keeps its sparkle and bounces it vertically in place, with a gentle squash on landing; reduced motion holds the icon still while aria-busy keeps reporting progress.

## Non-goals
- (optional) What this change deliberately leaves out.
