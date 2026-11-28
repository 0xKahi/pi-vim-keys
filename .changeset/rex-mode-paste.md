---
"@0xkahi/pi-vim-keys": minor
---

Add rex-mode for pasting from your local Rex app's clipboard when Pi runs on a remote host. New `pi.vimKeys.toggleRexMode` and `pi.vimKeys.rexPaste` keybind actions (no default bindings) trigger Rex's `pane.paste`, accept the paste in normal mode, lock input while pending (`esc` cancels), target the Rex app that owns Pi's pane (`REX_CLIENT` overrides), and show a footer status with an optional `rexMode.alwaysShowStatus` config.
