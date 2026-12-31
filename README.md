# @0xkahi/pi-vim-keys

A Vim modal input editor for [Pi](https://github.com/earendil-works/pi). Replaces Pi's default input editor with full normal, insert, visual, and visual-line modes, plus configurable leader keybindings and per-mode cursor shapes.

**Supports: Insert, Normal, Visual and Visual-line modes**

![Demo](assets/example.gif)

**Custom LeaderKey Keybinds -> AppKeybinds**

![KeybindDemo](assets/example-keybind.gif)

**Append notes from Neovim to Pi’s draft in Rex**

[✨ neovim setup docs](#-documentation)

![Appending notes from Neovim to a Pi draft in Rex](assets/nvim-plugin-demo.gif)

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
- **[Rex-mode paste](docs/rex-mode.md)**: paste from your Rex app’s clipboard when running Pi inside a Rex terminal, even on a remote host.
- **Replace in place**: single-character replace with `r<char>` and a persistent REPLACE mode (`R`) that overtypes until `escape`, recorded as a single undo step.
- **Mode-aware cursor and colors**: configurable mode label colors, plus block cursor in normal/visual/alt-screen modes, bar cursor in insert mode, and underline cursor in replace mode when terminal hardware cursor is enabled.
- **Configurable insert-to-normal mapping**: use `escape` by default, or configure sequences like `jj` or `kj`.
- **Normal-mode leader keybindings**: bind leader mappings to built-in editor actions, Pi app actions, extension events, or [extension-registered slash commands](docs/configuration.md#slash-command-keybinds).
- **supports both single char and multichar sequence**: keybinds can be `<leader>e` or `<leader>oe`
- **Bracket and quote text objects**: select inside or around the nearest pair with `vib`, `vab`, `viq` and `vaq`.
- **Surround in visual modes**: wrap a selection with brackets or quotes via `s` (e.g. `sab`, `siq`).

For custom extension keybind registration, see [Extension Keybindings](docs/configuration.md#extension-keybindings).

Example:

```json
{
  "keybinds": {
    "ctrl+w": "pi.vimKeys.altScreenMode",
    "<leader>m": "pi.vimKeys.command:mcp",
    "<leader>oe": "app.editor.external",
    "<leader>p": "app.clipboard.pasteImage",
    "<leader>l": "app.session.resume",
    "<leader>g": "app.session.tree",
    "ctrl+t": "app.thinking.cycle"
  }
}
```

## Fullscreen mouse gestures

**Left-drag in editable text now selects for Vim instead of Pi’s screen selection and copy-on-release.** Regular terminal selection is unchanged outside fullscreen.

- Click to move the cursor without changing mode. In visual modes the anchor stays put.
- Drag to start a new character selection in either direction.
- Double-click to select a word.
- Triple-click to select the entire logical line, including wrapped rows.

Continue with keyboard motions, `y` to yank, `d` to delete, or `c` to change the selection. To restore native fullscreen mouse handling, set:

```json
{
  "mouse": false
}
```

## Pi Mini Vim Engine

Use pi-vim-keys' Vim engine in your own Pi extensions' custom modal inputs and editors.

```sh
bun add @0xkahi/pi-vim-keys
```

### Example

Embed a multiline editor and a single-row input without replacing Pi's main editor.
In this example, Tab changes focus, Enter in the editor submits, and Escape closes only when Vim doesn't use it.

```ts
import { PiMiniVim } from '@0xkahi/pi-vim-keys/mini';
import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
import { type Component, type Focusable, matchesKey, type TuiMouseEvent } from '@earendil-works/pi-tui';

export function editNote(ctx: ExtensionContext) {
  return ctx.ui.custom<{ name: string; body: string } | null>((tui, theme, _kb, done) => {
    const vim = PiMiniVim.create({ tui, theme, cwd: ctx.cwd });
    const name = vim.createInput({ placeholder: 'Note name' });
    const body = vim.createEditor({
      initialMode: 'insert',
      onSubmit: text => done({ name: name.getExpandedText(), body: text }),
    });

    let active: typeof name | typeof body = body;
    let focused = false;
    let bodyHeight = 0;
    let mouseTarget: typeof name | typeof body | undefined;
    function focus(next: typeof active) {
      active.focused = false;
      active = next;
      active.focused = focused;
      tui.requestRender();
    }

    const layer: Component & Focusable & { dispose(): void } = {
      get focused() {
        return focused;
      },
      set focused(value) {
        focused = value;
        active.focused = value;
      },
      render(width) {
        const bodyRows = body.render(width);
        bodyHeight = bodyRows.length;
        return [...name.render(width), ...bodyRows]; // name is always one row
      },
      handleMouse(event: TuiMouseEvent) {
        const hit = event.y < 1 ? name : body;
        if (event.type === 'press') mouseTarget = hit;
        // Drags and releases stay with the control that was pressed.
        const captured = event.type === 'drag' || event.type === 'release';
        const target = captured ? (mouseTarget ?? hit) : hit;
        if (event.type === 'release') mouseTarget = undefined;
        const result = target.handleMouse(target === name ? { ...event, height: 1 } : { ...event, y: event.y - 1, height: bodyHeight });
        if (result?.focus && target !== active) focus(target);
        return result;
      },
      invalidate() {
        name.invalidate();
        body.invalidate();
      },
      handleInput(data) {
        if (matchesKey(data, 'escape')) {
          if (!active.handleEscape()) done(null);
          return;
        }
        if (matchesKey(data, 'tab')) {
          focus(active === name ? body : name);
          return;
        }
        if (active === name) {
          if (!name.handleInput(data)) {
            // The layer can use j/k in normal mode to move to the editor.
            if (data === 'j' || data === 'k') focus(body);
          }
        } else {
          body.handleInput(data);
        }
      },
      dispose() {
        name.dispose();
        body.dispose();
      },
    };
    return layer;
  });
}
```

## 📚 Documentation

| Doc | What it covers |
|-----|----------------|
| **[Configuration](docs/configuration.md)** | Config file locations, merge order, colors, insert-to-normal remaps, leader keybinds, extension keybinding registration, and schema usage |
| **[Normal Mode](docs/normal-mode.md)** | Insert/visual mode entry, movement, word motions, find character, editing, and configured keybindings |
| **[Alt-Screen Mode](docs/alt-screen-mode.md)** | Fullscreen transcript navigation, search, entry and exit keys, and Pi keybinding limitations |
| **[Rex-mode paste](docs/rex-mode.md)** | Paste from the Rex client’s clipboard, configure toggle and paste keybindings, and keep the footer status visible |
| **[Visual Mode](docs/visual-mode.md)** | Character-range selections, mode switching, movement, word motions, find character, text objects, selection editing, and surround |
| **[Visual Line Mode](docs/visual-line-mode.md)** | Whole-line selections, mode switching, movement, word motions, find character, line editing, and surround |
| **[Pi Mini Vim Engine](docs/pi-mini-vim.md)** | Developer guide for `@0xkahi/pi-vim-keys/mini`: `PiMiniVim.create()`, `createEditor`, `createInput`, options, methods, key handling, config inheritance, and embedding `MiniVimConfigSchema` |
| **[Neovim companion](docs/neovim.md)** | Set up the Neovim plugin, map keys, and use `@` completions to add file references and diagnostics to a Pi draft |

