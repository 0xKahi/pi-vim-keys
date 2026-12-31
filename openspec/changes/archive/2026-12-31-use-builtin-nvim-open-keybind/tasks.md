# Tasks

## 1. Schema and Built-in Keybind Registration

- [x] 1.1 Add `'pi.vimKeys.nvimOpen': true` to `VIM_KEYS_EDITOR_KEYBINDINGS` in `src/schemas/keybind.schema.ts`, run `bun run buildSchema` to regenerate `assets/config.schema.json`, and update `test/config-schema.test.ts` to assert `pi.vimKeys.nvimOpen` validates across runtime and published schemas; verify with `bun test test/config-schema.test.ts`

## 2. Editor Dispatch and Extension Wiring

- [x] 2.1 Add optional `openNvim?: () => void` to `VimModalEditorOpts` in `src/vim-modal-editor.ts` and handle `bind.target === 'pi.vimKeys.nvimOpen'` inside `handleActionCommands` without emitting an event; update `test/vim-modal-editor-host.test.ts` to verify `pi.vimKeys.nvimOpen` invokes `openNvim` only when configured in normal mode and does not call `emitEvent`, and verify with `bun test test/vim-modal-editor-host.test.ts`
- [x] 2.2 In `src/index.ts`, remove the `pi.events.on('pi.vimKeys.event:nvim.open', ...)` listener, pass `openNvim: pair.open` when constructing `VimModalEditor`, and simplify `session` to `{ dispose }`; update the host lifecycle test in `test/vim-modal-editor-host.test.ts` to trigger `pi.vimKeys.nvimOpen` through the editor (with no `pi.vimKeys.event:nvim.open` listener registered) and verify pairing, live-editor routing, and post-shutdown no-op behavior with `bun test test/vim-modal-editor-host.test.ts`

## 3. Documentation and Codemaps

- [x] 3.1 Update `docs/configuration.md` (add `pi.vimKeys.nvimOpen` to the Built-in Editor Keybindings table and replace `pi.vimKeys.event:nvim.open` in the Neovim section) and `docs/neovim.md`, plus `codemap.md`, `src/codemap.md`, and `src/schemas/codemap.md`; verify documented JSON examples pass `bun test test/config-schema.test.ts`

## 4. Verification

- [x] 4.1 Run `bun run check && bun test` to verify linting, type checking, and the full test suite pass with zero references to `pi.vimKeys.event:nvim.open` in `src/`, `test/`, or `docs/`
