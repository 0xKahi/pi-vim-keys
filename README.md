# @0xkahi/pi-vim-keys

A Vim modal input editor for [Pi](https://github.com/earendil-works/pi). Replaces Pi's default input editor with full normal, insert, visual, and visual-line modes, plus configurable leader keybindings and per-mode cursor shapes.

**Supports: Insert, Normal, Visual and Visual-line modes**

![Demo](assets/example.gif)

**Custom LeaderKey Keybinds -> AppKeybinds**

![KeybindDemo](assets/example-keybind.gif)

## Install

Install globally (writes to `~/.pi/agent/settings.json`):

```bash
pi install npm:@0xkahi/pi-vim-keys
```

Or install into the current project only (writes to `.pi/settings.json`, shareable with your team):

```bash
pi install npm:@0xkahi/pi-vim-keys -l
```

## ✨ Features

- **Vim modes**: insert, normal, visual, visual-line, and replace modes.
- **[Alt-screen mode](docs/alt-screen-mode.md)**: bind `pi.vimKeys.altScreenMode` in `keybinds` to scroll and search Pi's fullscreen transcript with Vim-style keys, entered only from normal mode. There is no default binding. Its bottom-border label is `ALT-S`, colored by `colors.altScreen` (default `#ED7892`).
- **[Rex-mode paste](#rex-mode-paste)**: paste from your Rex app’s clipboard when running Pi inside a Rex terminal, even on a remote host.
- **Replace in place**: single-character replace with `r<char>` and a persistent REPLACE mode (`R`) that overtypes until `escape`, recorded as a single undo step.
- **Mode-aware cursor and colors**: configurable mode label colors, plus block cursor in normal/visual/alt-screen modes, bar cursor in insert mode, and underline cursor in replace mode when terminal hardware cursor is enabled.
- **Configurable insert-to-normal mapping**: use `escape` by default, or configure sequences like `jj` or `kj`.
- **Normal-mode leader keybindings**: bind leader mappings to built-in editor actions, Pi app actions, or external extension commands.
- **supports both single char and multichar sequence**: keybinds can be `<leader>e` or `<leader>oe`
- **Surround in visual modes**: wrap a selection with brackets or quotes via `s` (e.g. `sab`, `siq`).

For custom extension keybind registration, see [Extension Keybindings](docs/configuration.md#extension-keybindings).

Example:

```json
{
  "keybinds": {
    "ctrl+w": "pi.vimKeys.altScreenMode",
    "<leader>oe": "app.editor.external",
    "<leader>p": "app.clipboard.pasteImage",
    "<leader>l": "app.session.resume",
    "<leader>g": "app.session.tree",
    "ctrl+t": "app.thinking.cycle"
  }
}
```


## Rex-mode paste

Rex-mode starts off each session. Neither action has a default binding; bind them in `keybinds` and trigger them from normal mode:

- `pi.vimKeys.toggleRexMode` toggles rex-mode inside a Rex terminal with a usable `rex` command and shows `rex-mode on` or `rex-mode off` as an info notification. Otherwise it warns and leaves rex-mode off.
- `pi.vimKeys.rexPaste` requests a Rex pane paste when rex-mode is on and falls back to Pi’s native clipboard paste otherwise.

Pi shows an info notification when a Rex paste starts and locks normal-mode input while waiting. The arriving paste inserts at the cursor without switching modes. Press `esc` to cancel and unlock input; Pi confirms cancellation with an info notification. If no paste arrives within 30 seconds, Pi warns and unlocks input.

The footer shows `<icon> 🦖 rex-mode`: accent `●` when on, dim `○` when off, and error-colored U+EAD0 when unavailable. Only the unavailable icon needs a Nerd Font. The footer shows an animated spinner with `pasting (esc to cancel)` while a paste is pending. Set `rexMode.alwaysShowStatus` to `true` to keep the status visible when rex-mode is off or unavailable (default: `false`).

Pi uses `rex block inspect "$REX_BLOCK" --json` on each paste to target the Rex app that owns Pi’s terminal pane, so it follows you between machines. Set `REX_CLIENT` to a client label or ID to override this. If the lookup fails, Pi uses Rex’s default selection and shows any Rex error, such as an ambiguous client. See the [configuration example](docs/configuration.md#rex-mode) for suggested bindings.

## 📚 Documentation

| Doc | What it covers |
|-----|----------------|
| **[Configuration](docs/configuration.md)** | Config file locations, merge order, colors, insert-to-normal remaps, leader keybinds, extension keybinding registration, and schema usage |
| **[Normal Mode](docs/normal-mode.md)** | Insert/visual mode entry, movement, word motions, find character, editing, and configured keybindings |
| **[Alt-Screen Mode](docs/alt-screen-mode.md)** | Fullscreen transcript navigation, search, entry and exit keys, and Pi keybinding limitations |
| **[Visual Mode](docs/visual-mode.md)** | Character-range selections, mode switching, movement, word motions, find character, selection editing, and surround |
| **[Visual Line Mode](docs/visual-line-mode.md)** | Whole-line selections, mode switching, movement, word motions, find character, line editing, and surround |

