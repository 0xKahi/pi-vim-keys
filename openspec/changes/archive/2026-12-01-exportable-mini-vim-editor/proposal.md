# Proposal

## Why

pi-vim-keys has a complete Vim modal editor, but it only works as Pi's main input editor. Other Pi packages build custom modals (for example pi-arsenal's ask_user, Multiverse transcript search, and P2P Council name fields) that use pi-tui's plain `Editor` and `Input`, so users lose their Vim editing habits inside those modals. Pi packages should be able to depend on pi-vim-keys and drop in a Vim-enabled replacement for those text controls. It should respect the user's existing pi-vim-keys colors and normal-mode remap, and it must never trigger app-level actions from inside a modal.

## What Changes

- Extract the mode-dispatch core of `VimModalEditor` (modes, key sequencers, movement/edit/visual controllers) into a reusable Vim engine that has no dependency on Pi app actions, Rex-mode, or alt-screen.
- Rebuild the main `VimModalEditor` on that engine. App keybinds, Rex-mode, and alt-screen stay main-editor features, wired in through an action hook. Existing user-visible behavior is preserved.
- Add a public subpath export `@0xkahi/pi-vim-keys/mini` with a `PiMiniVim` factory:
  - `PiMiniVim.create({ tui, theme, cwd, config? })` resolves Vim config once per modal.
  - `.createEditor({...})` returns a multi-line Vim editor, a drop-in replacement for pi-tui `Editor`.
  - `.createInput({...})` returns a single-row, borderless Vim input, a drop-in replacement for pi-tui `Input`.
- Mini editors open in normal mode by default (`initialMode: 'insert'` is opt-in) and expose `setMode()`, `getMode()`, a mode label, and `onModeChange`.
- Key-consumption protocol: `handleInput(data)` returns `true` when Vim handled the key and `false` when the owning modal layer may handle it. `handleEscape()` lets the first Esc return to normal mode and an idle-normal Esc fall through to the host. In the single-row input, normal-mode `j`/`k` and keys Vim does not use fall through.
- Mini editors never execute configured `keybinds` (Pi app actions, `pi.vimKeys.*` editor actions, or external events), never read `rexMode`, and do not offer alt-screen mode.
- Config resolution: pi-vim-keys defaults, then the global user config, then the project user config, then developer overrides. Only `colors` and `normalModeRemap` apply. Export `MiniVimConfigSchema` so other extensions can embed the same settings in their own config.
- Submit options `submit: { trim, clear }` operate on expanded paste text (both default `false`), and `getExpandedText()` is exposed for drafts.
- Terminal cursor-shape handoff: mini editors restore the cursor shape on blur and dispose, and the main editor re-applies its mode shape when it regains focus.
- Normal-mode submit honors the `tui.input.submit` keybinding instead of a hard-coded Enter (main editor and mini editors).

## Capabilities

### New Capabilities

- `mini-vim-editor`: Embeddable Vim text controls for other Pi packages. Covers the `PiMiniVim` factory, the multi-line editor and single-row input shapes, initial mode, the key-consumption and Escape protocol, submit semantics, rendering contract (cursor marker, borderless one-row input), exclusion of app actions, and cursor-shape handoff.
- `mini-vim-config`: How embeddable Vim controls resolve configuration. Covers the layering of pi-vim-keys defaults, global and project user config, and developer overrides, which keys apply, merge rules, error reporting, and the exported config schema.

### Modified Capabilities

None. Existing `replace-mode`, `paste-aware-undo-redo`, `alt-screen-mode`, and `rex-mode` requirements are unchanged. The main editor keeps that behavior after the engine extraction.

## Impact

- **Code**: `src/vim-modal-editor.ts` is split into a shared engine plus the main-editor shell. New `src/mini/` (factory, `MiniVimEditor`, `MiniVimInput`, config resolution). `src/config-loader.ts` and `src/utils/path.util.ts` become reusable for mini config resolution. `src/editor/text-edit-controller.ts` needs single-line paste/newline handling. `src/editor/hardware-cursor-controller.ts` gains focus-aware apply/restore.
- **Public API**: new `exports` map in `package.json` with `"."` and `"./mini"` subpaths. The package keeps shipping TypeScript source, loaded through Pi's jiti loader.
- **Dependencies**: no new runtime dependencies (`zod` already present). Peer dependencies on `@earendil-works/pi-tui` and `@earendil-works/pi-coding-agent` are unchanged and resolve to the host's copies through Pi's loader aliases.
- **Consumers**: pi-arsenal (ask_user editors, council name inputs, transcript search) is the first consumer and will verify the subpath import before release.
- **Risks**: whether jiti honors the `exports` subpath when the package is a dependency, and whether Pi ignores the `pi.extensions` manifest of a package that is only a dependency. Both are verified by a spike task.
