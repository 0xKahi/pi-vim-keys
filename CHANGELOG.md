# @0xkahi/pi-vim-keys

## 2.2.2

### Patch Changes

- 7f5b42d: Keep the same Neovim pane when starting, resuming, or forking a Pi session or reloading extensions. Notes confirmed before a switch cannot land in the new draft. Update the Pi extension and Neovim plugin together and restart both once; mixed protocol versions cannot pair.

## 2.2.1

### Patch Changes

- 41c27a3: Open or focus Neovim with the built-in `pi.vimKeys.nvimOpen` action. If you use `pi.vimKeys.event:nvim.open`, replace that target in `keybinds` with `pi.vimKeys.nvimOpen`. The old event no longer opens Neovim. No key is bound by default.

## 2.2.0

### Minor Changes

- 5db9e29: Pair Pi with the optional Neovim companion in Rex. Open or focus either pane from the other and append notes to Pi’s draft without submitting. Each note can be undone separately.
  
  Use `@this`, `@buffer`, `@buffers`, and `@diagnostics` in the Neovim prompt to reference locations, files, and diagnostics. Completion works with Neovim’s native menu or with optional blink.cmp previews.

## 2.1.4

### Patch Changes

- bf03a83: Add bracket and quote text objects to visual mode in the main editor and both mini controls. `vib` and `vab` select inside or around the nearest `( )`, `[ ]` or `{ }`; `viq` and `vaq` do the same for `" "`, `' '` and `` ` ` ``. If the cursor is outside a pair, the next one opening on the line is used.

## 2.1.3

### Patch Changes

- 6d1e1e9: Use fullscreen mouse gestures in the main editor and both mini controls. Click to move, drag to select, double-click a word, or triple-click a logical line. Press `c` to change a keyboard or mouse selection.
  
  Dragging in editable text now selects for Vim instead of copying on release. Set `"mouse": false` to restore Pi's native mouse handling.

## 2.1.2

### Patch Changes

- 876af34: Place the Rex-mode indicator after other extension statuses in Pi’s footer and add a dim separator only when another visible status precedes it.

## 2.1.1

### Patch Changes

- d8131d5: Improve hot-path performance and reliability across visual highlight rendering, word motion, grapheme segmentation, key sequencing, config layering, mini Vim controls, and Rex paste subprocess cancellation.

## 2.1.0

### Minor Changes

- f5cccd7: Add `pi.vimKeys.command:<name>` keybind targets to run extension-registered slash commands (with optional arguments) from normal mode without changing the editor draft. Unknown commands show an error without starting a model turn.

## 2.0.1

### Patch Changes

- 8c8955a: Add custom normal-mode `keybinds`, `interceptNormalSequence`, `getPendingKey()`, and `VimKeybindSchema`/keybind type exports to `@0xkahi/pi-vim-keys/mini`.

## 2.0.0

### Major Changes

- 9a9899d: Add the `@0xkahi/pi-vim-keys/mini` entry point for embedding Vim controls in Pi extensions without replacing the main editor. `PiMiniVim` creates multiline `MiniVimEditor` and single-row `MiniVimInput` controls from shared config, with `MiniVimConfigSchema` available for validating overrides. Inputs can show an optional mode-letter prefix (`modePrefix`).
  
  The main editor now honors Pi's `tui.input.submit` binding in normal mode and reapplies its mode-specific terminal cursor shape when it regains focus.

## 1.3.0

### Minor Changes

- 3d57dc0: Add rex-mode for pasting from your local Rex app's clipboard when Pi runs on a remote host. New `pi.vimKeys.toggleRexMode` and `pi.vimKeys.rexPaste` keybind actions (no default bindings) trigger Rex's `pane.paste`, accept the paste in normal mode, lock input while pending (`esc` cancels), target the Rex app that owns Pi's pane (`REX_CLIENT` overrides), and show a footer status with an optional `rexMode.alwaysShowStatus` config.

## 1.2.2

### Patch Changes

- 6e21bec: ci: publish via npm trusted publishing (OIDC)

## 1.2.1

### Patch Changes

- e4c5946: Alt-screen mode half-page scrolling now uses `ctrl-d` / `ctrl-u` to match vim. **Breaking:** plain `d` / `u` no longer scroll in alt-screen mode and are ignored like other unmapped keys.

## 1.2.0

### Minor Changes

- e05af85: Add an ALT-S (alt-screen) mode for navigating Pi's fullscreen transcript from normal mode. Bind the new `pi.vimKeys.altScreenMode` editor action in `keybinds` (e.g. `"ctrl+w": "pi.vimKeys.altScreenMode"`); there is no default binding. In the mode, `j`/`k` scroll by line, `u`/`d` by half page, `gg`/`G` jump to top/bottom, and `<leader>/` opens transcript search; `esc` returns to normal mode and `i` to insert mode. The label color is configurable via `colors.altScreen` (default `#ED7892`). The entry key does nothing outside Pi fullscreen mode.

## 1.1.2

### Patch Changes

- 6fbb699: added vim `;` repeat char search keybind

## 1.1.1

### Patch Changes

- 750d8ca: upgrade pi deps to v0.87.0

## 1.1.0

### Minor Changes

- 9086b66: Add a Vim-style single-character replace operator (`r<char>`) and a persistent REPLACE mode (`R`) that overtypes text in place until `escape`. A replace session is recorded as a single undo step, restores overwritten characters on backspace, and ignores `enter` so it never spans more than one line.

## 1.0.7

### Patch Changes

- 032b9fe: increase pi deps -> v0.85.1

## 1.0.6

### Patch Changes

- 872a045: fix undo statelines, update pi dependencied to 0.81.1

## 1.0.5

### Patch Changes

- 8d991d5: fix missing symbol `"` in find char commands

## 1.0.4

### Patch Changes

- 1838bb0: fix app keybindings disallow pis not allowed keybindings add special handling for `app.exit`, `app.interrupt`, `app.clipboard.pasteImage`

## 1.0.3

### Patch Changes

- d5cc855: added better pending key + sequence display
- d5cc855: added surround functionality in viusal modes `sab` `saq` `sib` `saq`

## 1.0.2

### Patch Changes

- 5ac6ab9: allow normal mode keybindings to have multichar sequences `<leader>e`or `<leader>oe`

## 1.0.1

### Patch Changes

- de8a76c: - added `enter` key in normal mode input to submit prompt
  - fixed backToNormalMode movement when at start of line

## 1.0.0

### Major Changes

- 7023471: Initial release of the Pi Vim modal input editor extension.
