# Proposal

## Why

The Snacks prompt offers reference names in Neovim's native popup, but users cannot see which file, range or diagnostics they will send before confirming. An in-process LSP can supply that preview through an existing completion frontend without requiring one.

## What Changes

- Automatically use a supported, active LSP completion frontend in the Pi prompt, starting with blink.cmp. Keep the existing native menu when support is absent, disabled or fails to start.
- Offer the same standalone references through one completion path at a time. Provide plain-text expansion previews on request.
- Keep acceptance separate from confirmation: insert a literal reference, then resolve the note afresh only on confirmation.

## Capabilities

### New Capabilities
- `neovim-reference-completion`: Prompt-local completion selection, reference insertion and preview behavior. Complements the pending `add-neovim-integration` change's composition requirements.

### Modified Capabilities

None.

## Impact

Affects the Neovim companion's input and context integration, Lua tests and Neovim documentation. No external server, required completion plugin, configuration migration, new tokens, Pi runtime or protocol changes.
