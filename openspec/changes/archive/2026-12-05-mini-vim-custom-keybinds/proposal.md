# Proposal

## Why

Extensions embedding `@0xkahi/pi-vim-keys/mini` (`MiniVimEditor` and `MiniVimInput`) currently cannot bind custom normal-mode shortcuts (such as `<leader>s` or `ctrl+k`) or intercept built-in multi-key normal sequences (such as `gg` to jump to the top of a picker list). While `VimEngine` already supports leader and action hooks for the main editor, mini controls do not expose them, forcing modal authors to work around Vim's sequencer or duplicate key-chord tracking outside the control.

## What Changes

- Add optional `keybinds` on mini control `CommonOptions` (`Partial<Record<VimKeybind, () => boolean | void>>`), validated against `VimKeybindSchema` at construction time (throwing on invalid keys) and active in normal mode only.
- Support both `<leader><1-2 chars>` chords and `<modifier>+<baseKey>` chords (matched via `matchesKey` for terminal compatibility, including legacy `ctrl+j` / LF), with handler return value semantics (`void`/`true` consumes the key; explicit `false` lets `handleInput` return `false`).
- Add optional `interceptNormalSequence` callback on `CommonOptions` (`({ leader, seqKey }) => boolean`) to let controls intercept completed built-in normal-mode sequences (`g`, `d`, `y`, `f`, `F`, `r`) without firing for `<leader>` chords.
- Expose `getPendingKey()` on `MiniVimControl` so modals can render pending chord indicators (such as `<leader>` or `g`) in custom footers/hints.
- Export `VimKeybindSchema` and the new TypeScript types (`VimKeybind`, `MiniVimKeybindHandler`, `MiniVimKeybinds`, `NormalSequenceLeader`, `NormalSequenceMatch`, `PendingKey`) from `@0xkahi/pi-vim-keys/mini`.
- Extract a shared keybind-partitioning helper reused by `ConfigLoader` and `MiniVimControl` to keep `VimEngine` schema-free and minimal.
- Update `docs/pi-mini-vim.md` to document the new options, method, exports, and key-handling behavior.

## Capabilities

### New Capabilities

### Modified Capabilities
- `mini-vim-editor`: Adds per-control custom normal-mode keybinds, built-in normal-mode sequence interception, pending-sequence inspection, and public keybind schema/type exports; clarifies leader-key behavior and normal-mode newline-key precedence in `MiniVimInput`.

## Impact

- `src/engine/types.ts` and `src/engine/vim-engine.ts`: Add `interceptNormalSequence` host hook, expose `getPendingKey()`, pass raw key data for direct `onAction` matching, and respect `false` returned from leader `onAction`.
- `src/utils/partition-keybinds.ts` (new) and `src/config-loader.ts`: Share `<leader>` vs modifier keybind partitioning logic.
- `src/mini/types.ts`, `src/mini/mini-vim-control.ts`, `src/mini/mini-vim-input.ts`, `src/mini/index.ts`: Validate and wire `keybinds`, `interceptNormalSequence`, `getPendingKey()`, normal-mode `tui.input.newLine` precedence, and public exports.
- `src/schemas/key.schema.ts`: Export inferred `VimKeybind` type alongside `VimKeybindSchema`.
- `docs/pi-mini-vim.md` and `test/`: Documentation and unit/integration tests covering `VimEngine`, `MiniVimEditor`, `MiniVimInput`, and `ConfigLoader`.
