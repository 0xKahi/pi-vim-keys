---
"@0xkahi/pi-vim-keys": patch
---

Open or focus Neovim with the built-in `pi.vimKeys.nvimOpen` action. If you use `pi.vimKeys.event:nvim.open`, replace that target in `keybinds` with `pi.vimKeys.nvimOpen`. The old event no longer opens Neovim. No key is bound by default.
