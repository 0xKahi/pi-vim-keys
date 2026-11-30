---
"@0xkahi/pi-vim-keys": major
---

Add the `@0xkahi/pi-vim-keys/mini` entry point for embedding Vim controls in Pi extensions without replacing the main editor. `PiMiniVim` creates multiline `MiniVimEditor` and single-row `MiniVimInput` controls from shared config, with `MiniVimConfigSchema` available for validating overrides. Inputs can show an optional mode-letter prefix (`modePrefix`).

The main editor now honors Pi's `tui.input.submit` binding in normal mode and reapplies its mode-specific terminal cursor shape when it regains focus.
