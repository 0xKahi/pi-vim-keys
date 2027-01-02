# Proposal

## Why

Starting or resuming a Pi session closes the Neovim connection even though both panes remain open. The next open binding launches a duplicate Neovim instead of focusing the user's editor.

## What Changes

- Keep the verified pair through new, resume, fork and reload in the same Pi process, including changes of project directory and either launch direction.
- Route new prompts only to the active main editor. Reject requests from an earlier session or during handoff without replay.
- Keep independent Pi processes isolated. Release the pair on quit or peer loss and use current project settings for a subsequent launch.
- **BREAKING**: Update Pi and the Neovim companion together and restart both once. Older protocol versions cannot identify delayed requests across sessions.
- Replace the existing session-end disconnect scenario with separate handoff and exit guarantees.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `neovim-prompt-stack`: Separate process-wide pairing from session-specific draft delivery.

## Impact

Affects Pi lifecycle wiring, Neovim pairing and message handling on both sides, protocol fixtures, host and companion tests, and integration documentation. No new keybinding, configuration or service is needed.
