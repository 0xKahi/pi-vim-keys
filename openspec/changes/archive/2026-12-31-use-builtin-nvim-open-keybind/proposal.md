# Proposal

## Why

Built-in `pi-vim-keys` actions (`pi.vimKeys.altScreenMode`, `pi.vimKeys.toggleRexMode`, `pi.vimKeys.rexPaste`) are declared in `VIM_KEYS_EDITOR_KEYBINDINGS` and dispatched directly by `VimModalEditor`. Opening Neovim is currently the lone exception: it routes through the external extension event bus (`pi.vimKeys.event:nvim.open`), which bypasses config schema validation and IDE autocomplete and bounces through `pi.events` just to call a closure inside `src/index.ts`.

## What Changes

- Add `pi.vimKeys.nvimOpen` to `VIM_KEYS_EDITOR_KEYBINDINGS` (`VimKeysEditorKeybindSchema`) and regenerate `assets/config.schema.json`.
- Pass an `openNvim` callback into `VimModalEditor` from `src/index.ts` and dispatch `pi.vimKeys.nvimOpen` directly in `VimModalEditor.handleActionCommands`.
- **BREAKING**: Remove the `pi.vimKeys.event:nvim.open` event listener in `src/index.ts`. Existing configs binding `pi.vimKeys.event:nvim.open` must update to `pi.vimKeys.nvimOpen`.
- Update schema and host tests, configuration and Neovim docs, and codemaps.

## Capabilities

### New Capabilities
<!-- None -->

### Modified Capabilities
- `neovim-prompt-stack`: Replace the opt-in `pi.vimKeys.event:nvim.open` event binding with the built-in editor keybind `pi.vimKeys.nvimOpen` and remove the `pi.events` listener.

## Impact

- **Config schema & artifact**: `src/schemas/keybind.schema.ts`, `assets/config.schema.json`
- **Runtime**: `src/index.ts`, `src/vim-modal-editor.ts`
- **Tests**: `test/config-schema.test.ts`, `test/vim-modal-editor-host.test.ts`
- **Docs & codemaps**: `docs/configuration.md`, `docs/neovim.md`, `codemap.md`, `src/codemap.md`, `src/schemas/codemap.md`
