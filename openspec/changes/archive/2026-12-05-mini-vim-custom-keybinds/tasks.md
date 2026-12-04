# Tasks

## 1. Schema & Shared Keybind Partitioning

- [x] 1.1 Export `VimKeybind` (`z.infer<typeof VimKeybindSchema>`) from `src/schemas/key.schema.ts` and verify `bun run type-check` succeeds.
- [x] 1.2 Create `src/utils/partition-keybinds.ts` implementing `partitionVimKeybinds<T>` (validating keys with `VimKeybindSchema` when requested, splitting `<leader>` sequences and direct modifier keybinds, and building `TimeBasedSequenceOpts` with `DEFAULT_LEADER_KEY`/`DEFAULT_KEY_TIMEOUT`) and refactor `ConfigLoader.initializeAppKeybindingMaps` in `src/config-loader.ts` to reuse it; verify `bun test test/config-loader.test.ts` passes.

## 2. VimEngine Hooks & Pending State

- [x] 2.1 Add `NormalSequenceLeader`, `NormalSequenceMatch`, `interceptNormalSequence`, and `raw?: string` on `onAction` opts in `src/engine/types.ts`, and update `VimEngine` in `src/engine/vim-engine.ts` to: return `onAction`'s boolean on completed leader chords, invoke `interceptNormalSequence` for completed built-in normal sequences (`g`, `d`, `y`, `f`, `F`, `r`) without firing for `<leader>`, pass `raw: data` on direct `onAction`, and expose `getPendingKey()`. Verify with unit tests in `test/vim-engine.test.ts` covering interception (`true`/`false`), `<leader>` exclusion, `f`/`F`/`r` character payloads, `onAction` returning `false`, and `getPendingKey()` lifecycle.

## 3. PiMiniVim Integration, Exports & Docs

- [x] 3.1 Add `MiniVimKeybindHandler`, `MiniVimKeybinds`, `keybinds`, and `interceptNormalSequence` to `CommonOptions` in `src/mini/types.ts`, and export `VimKeybindSchema`, `VimKeybind`, `MiniVimKeybindHandler`, `MiniVimKeybinds`, `NormalSequenceLeader`, `NormalSequenceMatch`, and `PendingKey` from `src/mini/index.ts`; verify `bun test test/mini-factory.test.ts` covers runtime `VimKeybindSchema` validation from the mini entry point.
- [x] 3.2 Wire `keybinds` validation (throwing on invalid keys), `partitionVimKeybinds`, `matchesKey`-based direct keybind dispatch, `interceptNormalSequence`, `getPendingKey()`, and normal-mode direct-keybind precedence over `tui.input.submit` / `MiniVimInput` `tui.input.newLine` in `src/mini/mini-vim-control.ts` and `src/mini/mini-vim-input.ts`. Verify with tests in `test/mini-vim-editor.test.ts` and `test/mini-vim-input.test.ts` covering `<leader>` (1- and 2-char), modifier chords (including `ctrl+j` / LF in `MiniVimInput`), insert-mode isolation, invalid keybind throws, `boolean | void` return semantics, Escape cancelling pending `<leader>`, handler-triggered `dispose()`, `interceptNormalSequence`, and `getPendingKey()`.
- [x] 3.3 Update `docs/pi-mini-vim.md` to document `keybinds`, `interceptNormalSequence`, `getPendingKey()`, exported `VimKeybindSchema`/types, normal-mode-only semantics, and terminal key collision notes (`ctrl+i`/`ctrl+m`/`ctrl+j`); verify examples match the final API signatures.

## 4. Verification

- [x] 4.1 Run `bun run type-check`, `bun run lint`, and `bun test` across the full suite and confirm all checks pass with zero regressions.
