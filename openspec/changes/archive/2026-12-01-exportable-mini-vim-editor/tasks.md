# Tasks

> **Testing note for the implementer:** before shipping, the user will add a dedicated p2p council member that consumes the local pi-vim-keys checkout. Use `p2p_ls` to find it, and `p2p_ask` / `p2p_send` to have it run the spike checks (group 1) and the end-to-end modal checks (group 7). Ask it to report concrete results: what loaded, what rendered, and which keys were handled or fell through. Do not mark those tasks done on local tests alone.

## 1. Packaging spike (with the test council member)

- [x] 1.1 Add `"exports": { ".": "./src/index.ts", "./mini": "./src/mini/index.ts", "./package.json": "./package.json" }` to `package.json` and create a stub `src/mini/index.ts` exporting a `MINI_VIM_SPIKE` marker. Verify that `bun run type-check` passes and that `bun -e "import('@0xkahi/pi-vim-keys/mini')"` resolves from a scratch consumer.
- [x] 1.2 With the test council member depending on the local checkout (`file:` or `bun link`), confirm that Pi's jiti loader resolves `@0xkahi/pi-vim-keys/mini` from inside that member's extension and that `@earendil-works/pi-tui` imports resolve to the host copy. Verify with the member's reported output.
- [x] 1.3 With the same member, confirm whether Pi loads the dependency's `pi.extensions` manifest (pi-vim-keys registered twice or not). Verify with the member's report, and record the outcome and any fallback (deep import path) in design.md Risks.

## 2. Engine extraction (main editor behavior unchanged)

- [x] 2.1 Create `src/engine/types.ts` (`VimEngineHost`, `LineMode`) and `src/engine/vim-engine.ts`, then move mode state, the per-mode `KeySequencer`s, controllers, and the normal/insert/visual/visual-line/replace dispatch out of `src/vim-modal-editor.ts`. `handleInput` returns `boolean`. Verify that `bun run type-check` passes.
- [x] 2.2 Rebuild `VimModalEditor` as a shell: `CustomEditor` plus the engine, with `onAction` wired to the existing `handleActionCommands`, plus the Rex pending-paste lock and alt-screen mode kept in the shell. Leader sequences are registered only when `onAction` is provided. Verify that the full existing suite passes unchanged (`bun test`), especially `vim-modal-editor-render`, `paste-undo-redo`, `replace-mode`, `alt-screen-mode`, and `rex-mode`.
- [x] 2.3 Switch normal-mode submit from `matchesKey(data, 'enter')` to the `tui.input.submit` keybinding. Add a test that a remapped submit key submits from normal mode and Enter still submits by default. Verify with `bun test`.
- [x] 2.4 Add `invalidate()` to `HardwareCursorController`, and make `VimModalEditor.focused` an accessor that invalidates and re-applies on focus and restores on blur. Extend `test/hardware-cursor-controller.test.ts` and add an editor test for "main editor reclaims its cursor shape". Verify with `bun test`.
- [x] 2.5 Update `src/codemap.md` and add `src/engine/codemap.md` describing the engine/shell split. Verify that both files reference the new paths.

## 3. Config resolver

- [x] 3.1 Add `src/config/resolve-vim-config.ts`: a pure resolver over defaults, global, project, and overrides. It applies only `colors` (merged per mode) and `normalModeRemap` (replaced whole), skips invalid file layers into `errors: { path, message }[]`, and does no notifying. Verify with a new `test/resolve-vim-config.test.ts` covering every scenario in `specs/mini-vim-config/spec.md`, using temp dirs for the agent dir and cwd.
- [x] 3.2 Define and export `MiniVimConfigSchema` (`PartialPiVimKeysConfigSchema.pick({ colors, normalModeRemap })`). Developer overrides that fail it throw. Verify with tests for the "Exported config schema" and "Invalid developer overrides are rejected" scenarios.
- [x] 3.3 Keep `ConfigLoader`'s observable behavior for the main extension (abort on invalid layer, notify) while optionally sharing file-reading code. Verify that `test/config-loader.test.ts` passes unchanged.

## 4. Engine policies for mini controls

- [x] 4.1 Add key-handling results across the engine: handled for commands, pending or completed sequences, and remap keys; unhandled for non-Vim keys in idle normal mode. The multi-line editor always handles `j`/`k`. Verify with engine tests for the "Key handling result", "Pending sequences are handled", and "Editor normal-mode fall-through" scenarios.
- [x] 4.2 Add the Escape protocol (Esc handled only when Vim uses it): the remap key in insert mode, leaving visual, visual-line, or replace mode, or cancelling a pending normal-mode sequence → handled. Everything else, including idle normal mode and insert mode with a sequence remap such as `kj` → unhandled, with no state change. Verify with tests for all "Escape protocol" scenarios, and confirm that the main editor's insert-mode Esc behavior is unchanged.
- [x] 4.3 Add the `lineMode: 'single'` policy: `o`/`O` no-op, `dd` clears, `j`/`k`/up/down unhandled in normal mode, up/down unhandled in insert mode, and line-wise register pastes become character-wise in `TextEditController`. Verify with tests for the "Input normal-mode fall-through", "Insert-mode keys are handled", and "Single-row input stays one line" scenarios.

## 5. MiniVimEditor

- [x] 5.1 Add `src/mini/mini-theme.ts` (Pi `Theme` → pi-tui `EditorTheme`, plus the `selectedBg` selection style). Verify with a unit test that the border color and selection style come from the theme.
- [x] 5.2 Add `src/mini/mini-vim-editor.ts`, extending pi-tui `Editor` with the engine (no `onAction`, `lineMode: 'multi'`): `initialMode` (default normal), `initialText` and `cursor` without firing `onChange`, `getMode`/`setMode`/`modeLabel`/`onModeChange`, `getText`/`setText`/`getExpandedText`, and the `border` and `modeLabel: 'border' | 'none'` render options using resolved mode colors. Verify with `test/mini-vim-editor.test.ts` covering the editor scenarios in `specs/mini-vim-editor/spec.md` (initial mode, mode control, shared command set samples, rendering options, mode colors, visual highlight, blur preserves state).
- [x] 5.3 Implement shell-owned submit: intercept `tui.input.submit` in normal and insert mode (not replace), use `getExpandedText()`, and apply `submit.trim`/`submit.clear` (default false). Pass the newline keybinding through in insert mode. Verify with tests for "Submit key", "Newline in the editor", "Submit value options", and "Expanded text without submitting".
- [x] 5.4 Make `focused` an accessor (apply the shape on focus, restore on blur), add `dispose()` (restore), and keep `CURSOR_MARKER` on the caret row in every mode. Verify with tests for "Cursor marker on the caret row" and "Terminal cursor shape handoff".
- [x] 5.5 Add a test that configured `keybinds` (an app action, `pi.vimKeys.*`, `pi.vimKeys.event:*`) never fire from a mini editor and that Space has no leader behavior. Verify with `bun test`.

## 6. MiniVimInput and factory

- [x] 6.1 Add `src/mini/mini-vim-input.ts`, extending pi-tui `Editor` with the engine (`lineMode: 'single'`): `getValue`/`setValue`, newline filtering (block the newline keybinding, turn pasted `\r`/`\n` into spaces), and the same submit, focus, dispose, and mode API as the editor. Verify with `test/mini-vim-input.test.ts` covering the input scenarios.
- [x] 6.2 Implement the single-row `render(width)`: exactly one row for width ≥ 1, no border, horizontal scroll keeping the caret visible, placeholder when empty, and `CURSOR_MARKER` only when focused. Verify with render tests at widths 1, 2, and 40, with long values and the cursor at start, middle, and end.
- [x] 6.3 Implement `PiMiniVim.create({ tui, theme, cwd?, config? })` in `src/mini/index.ts`: resolve config once, expose `config` and `configErrors`, provide `createEditor` and `createInput`, and export `MiniVimConfigSchema`, types, and classes. Remove the spike marker. Verify with tests for "Factory creates controls from a shared context" and "Config resolved per factory", and confirm that importing the entry point has no session side effects.
- [x] 6.4 Document the `mini` entry point (a README section with a `ctx.ui.custom` example, the Esc and fall-through protocol, options, and config layering) and add `src/mini/codemap.md`. Verify that the README example compiles when copied into a scratch `.ts` file with `bun run type-check` settings.
- [x] 6.5 Add the opt-in `modePrefix` option to `MiniVimInput`: a mode letter (`N`/`I`/`V`/`L`/`R`, or custom letters) before the value, in the resolved mode color, dropped when the width is too small. Verify with input tests for the "Input mode prefix" scenarios, and document it in `docs/pi-mini-vim.md`.

## 7. End-to-end verification (with the test council member)

- [x] 7.1 Run `bun run check` and `bun test`, and verify both pass.
- [x] 7.2 Through the test council member, exercise a real `ctx.ui.custom` modal using `createEditor({ initialMode: 'insert' })` and `createInput({})`: double-Esc back-out, `j`/`k` fall-through in the input, Enter submit in both modes with default untrimmed values, Shift+Enter newline in the editor, one-row input rendering in a narrow layout, and the cursor marker staying visible when height is tight. Verify with the member's reported results, and fix any discrepancies before continuing.
- [x] 7.3 Through the test council member, confirm that the user's real pi-vim-keys config (colors and a `kj` remap) is honored inside the modal, that configured keybinds do not fire, and that after closing the modal the main editor shows its own mode cursor shape. Verify with the member's report.
- [x] 7.4 Add a changeset (minor bump) describing the new `@0xkahi/pi-vim-keys/mini` entry point. Verify that `bun run changeset status` lists it.

## Workflow follow-up

- After release, migrate pi-arsenal's ask_user editors, council name inputs, and transcript search to `PiMiniVim` (in the pi-arsenal repo).
- Archive this change once review requirements are satisfied.
