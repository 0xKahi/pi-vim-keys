# Rex-mode paste

`pi.vimKeys.rexPaste` uses Pi’s native image paste (`app.clipboard.pasteImage`) when Rex-mode is **off** .With Rex-mode **on**, it pastes text or images from your Rex client’s clipboard.
This lets you copy on your local machine and paste into Pi running on a remote host in a Rex terminal.

![Pasting into Pi with Rex-mode](../assets/example-rexmode.gif)

Add these normal-mode bindings to your [pi-vim-keys configuration](configuration.md). Use `<leader>or` to toggle Rex-mode and `<leader>p` to paste:

```json
{
  "keybinds": {
    "<leader>p": "pi.vimKeys.rexPaste",
    "<leader>or": "pi.vimKeys.toggleRexMode"
  }
}
```

To keep the Rex-mode status visible in the footer even when the mode is off or unavailable, add:

```json
{
  "rexMode": {
    "alwaysShowStatus": true
  }
}
```
