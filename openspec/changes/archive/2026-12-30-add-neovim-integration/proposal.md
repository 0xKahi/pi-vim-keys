# Proposal

## Why

Neovim users need to gather notes across files without switching panes or starting an agent turn. Pi's editable draft already gives them a place to review those notes, so a separate stack and paste step are unnecessary.

## What Changes

- Pair Neovim and Pi on demand in adjacent Rex panes. Explicit open actions focus an existing partner; opening input can launch Pi without taking focus from Neovim.
- Compose prompts in a cursor-relative Snacks input with optional initial text, completion and highlighting for `@this`, `@buffer`, `@buffers` and `@diagnostics`. Send locations and diagnostic messages, not buffer contents.
- Append each confirmed prompt directly to the paired Pi draft on a new line as an independently undoable edit. Preserve the user's editing position and leave submission manual.
- **BREAKING** for users of the development version: replace the stack protocol, border count and `nvim.paste` event. Update both sides together. Only `nvim.open` needs a Pi binding.

## Capabilities

### New Capabilities

- `neovim-prompt-stack`: Pair one Neovim instance with one Pi session to compose prompts directly in the editable Pi draft.

### Modified Capabilities

None. Rex clipboard mode and paste-aware history retain their existing behavior.

## Impact

- Pi: session lifecycle, local delivery and main editor transactions. No new border UI, default mappings or changes to mini controls.
- Neovim: Lua companion, Snacks input, headless tests and root StyLua configuration. Keep Lua outside the npm publish whitelist.
- Both sides require Rex and a shared local Unix socket environment for integration. Standalone Pi use is unaffected.
