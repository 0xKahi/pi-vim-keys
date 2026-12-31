# Configuration

`pi-vim-keys` reads JSON configuration from two locations:

| Scope | Path |
| --- | --- |
| Global | `~/.pi/agent/extensions/pi-vim-keys/config.json` (respects `PI_CODING_AGENT_DIR`) |
| Project | `<cwd>/.pi/extensions/pi-vim-keys/config.json` |

Both files are optional. The extension starts with the defaults below, then merges the global config, then merges the project config. Project settings win over global settings.

Nested `colors`, `keybinds`, `neovim`, and `rexMode` objects are merged key-by-key. If `normalModeRemap` is set, it replaces the previous value.

## Example configuration

```json
{
  "$schema": "https://raw.githubusercontent.com/0xKahi/pi-vim-keys/main/assets/config.schema.json",
  "colors": {
    "normal": "#55BBF9",
    "insert": "#72F6B2",
    "visual": "#D498F8",
    "visualLine": "#D498F8",
    "replace": "#FDF980",
    "altScreen": "#ED7892"
  },
  "normalModeRemap": {
    "type": "single",
    "key": "escape"
  },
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

## Colors

Controls the color of the mode label shown in the editor bottom border. `colors.altScreen` sets the `ALT-S` label color and defaults to `#ED7892`. Like other mode colors, it can be overridden in global or project configuration.

Each value must be a hex color in `#RRGGBB` format.

```json
{
  "colors": {
    "normal": "#55BBF9",
    "insert": "#72F6B2",
    "visual": "#D498F8",
    "visualLine": "#D498F8",
    "replace": "#FDF980",
    "altScreen": "#ED7892"
  }
}
```

## `normalModeRemap`

Controls how insert mode exits back to normal mode.

Single key example:

```json
{
  "normalModeRemap": {
    "type": "single",
    "key": "escape"
  }
}
```

Two-key sequence example:

```json
{
  "normalModeRemap": {
    "type": "sequence",
    "firstKey": "k",
    "secondKey": "j"
  }
}
```

Sequences use a 1000ms timeout. For example, with `k` then `j`, pressing `k` inserts `k` normally unless `j` is pressed within the timeout.

## Neovim

The [Neovim companion](neovim.md) has one optional normal-mode binding:

```json
{
  "neovim": { "pane": "left" },
  "keybinds": {
    "<leader>o": "pi.vimKeys.nvimOpen"
  }
}
```

If you previously bound the `nvim.open` event, replace its target with `pi.vimKeys.nvimOpen`. The old event no longer opens Neovim.

By default, Pi opens Neovim on the right. Set `neovim.pane` to `"left"` as above
to keep the previous layout, or `"right"` for the default. Existing panes are focused, not moved.

`pi.vimKeys.nvimOpen` launches or focuses Neovim independently of Rex clipboard mode. Confirmed notes
append directly to the draft, one undo step each. Submission stays manual.
Before upgrading from the development stack version, paste pending notes, remove the
`nvim.paste` mapping and restart both peers on matching releases.

## Keybinds 

> [!INFO]
> LEADER_KEY = `space`

The leader key is always `space`, so `<leader>n` means press `space`, then `n` in normal mode.

Allowed keybind keys:

- `<leader><key>` such as `<leader>n`, `<leader>N`, `<leader>enter`, `<leader>/`
- Modifier keys in the form `ctrl+<key>`, `shift+<key>`, `alt+<key>`, or `super+<key>`

Allowed base keys include lowercase letters, uppercase letters for leader bindings, digits, common symbols, and special keys such as `escape`, `enter`, `tab`, `space`, `backspace`, `delete`, arrow keys, and `f1` through `f12`.

Keybindings are dispatched only from normal mode. `keybinds` defaults to `{}`: no actions have default bindings. Targets can be built-in vim-keys editor actions, Pi app actions, external extension events, or extension-registered slash commands.

### Built-in Editor Keybindings

| Action | Description |
| --- | --- |
| `pi.vimKeys.altScreenMode` | Enter [alt-screen mode](alt-screen-mode.md) in Pi fullscreen; consume as a no-op outside fullscreen |
| `pi.vimKeys.toggleRexMode` | Toggle [rex-mode](#rex-mode) inside a Rex terminal with a usable `rex` command and show `rex-mode on` or `rex-mode off` as an info notification; warn and do nothing otherwise |
| `pi.vimKeys.rexPaste` | Request a Rex pane paste when rex-mode is on; otherwise use Pi’s native clipboard paste |
| `pi.vimKeys.nvimOpen` | Open [Neovim](#neovim) in an adjacent Rex pane or focus the paired instance |

Alt-screen mode has no default key. Bind it explicitly, using a modifier key or leader sequence:

```json
{
  "keybinds": {
    "ctrl+w": "pi.vimKeys.altScreenMode",
    "<leader>s": "pi.vimKeys.altScreenMode"
  }
}
```

Both bindings above enter the same mode from normal mode only. Other editor modes keep their existing behavior. Pi consumes keys bound under `tui.altScreen.*` before the editor, so avoid those keys for entry.

### Rex-mode

Use rex-mode to paste from your Rex app’s clipboard when Pi is running inside a Rex terminal, including on a remote host. Rex-mode starts off each session. Neither action has a default binding; bind both explicitly to trigger them from normal mode:

```json
{
  "keybinds": {
    "<leader>r": "pi.vimKeys.toggleRexMode",
    "<leader>p": "pi.vimKeys.rexPaste"
  },
  "rexMode": {
    "alwaysShowStatus": true
  }
}
```

Pi shows `Rex paste started (esc to cancel)` as an info notification and locks normal-mode input while waiting. The next bracketed paste inserts at the cursor and unlocks input without switching modes. Press `esc` to cancel and unlock input; Pi shows `Rex paste cancelled` as an info notification. All other keys are ignored while waiting. If no paste arrives within 30 seconds, Pi warns and unlocks input. A late paste after cancellation or timeout is discarded in normal mode. Outside the lock, `app.clipboard.pasteImage` and insert-mode `ctrl+v` still use Pi’s native paste.

The footer shows `<icon> 🦖 rex-mode`: accent `●` when on, dim `○` when off, and error-colored U+EAD0 when unavailable. In Pi’s footer, Rex follows other extension statuses. A dim `•` separates it from the preceding status when one is visible and detectable. The dinosaur is uncolored and `rex-mode` uses the accent color. Only the unavailable icon needs a Nerd Font. An animated spinner and `pasting (esc to cancel)` appear while a Rex paste is pending, with the cancel hint dimmed. The boolean `rexMode.alwaysShowStatus` defaults to `false`, which hides the footer status when rex-mode is off or unavailable. Set it to `true` to show the status in those states too.

For each paste, Pi runs `rex block inspect "$REX_BLOCK" --json` to find the Rex app that owns its terminal pane, so the target follows you between machines. Set `REX_CLIENT` to a client label or ID to skip the lookup and use that client. If the owner lookup fails, Pi uses Rex’s default selection and shows any Rex error, such as an ambiguous client.

### Mouse

Vim mouse gestures in fullscreen editors are on by default. The boolean `mouse` follows normal merge order, so a project can override the global value. Set it to `false` to keep native mouse handling and screen selection.

```json
{
  "mouse": false
}
```

### App Keybinds

Maps normal-mode keys to Pi app keybindings. This supports all Pi app keybindings.

```json
{
  "keybinds": {
    "<leader>n": "app.session.new",
    "<leader>t": "app.session.tree",
    "ctrl+c": "app.interrupt"
  }
}
```

### Slash Command Keybinds

Use `pi.vimKeys.command:<name>` to run an extension-registered slash command, such as `/mcp` or a command from a user extension, from normal mode without changing the editor draft. Omit the leading `/` and put any arguments after the command name, separated by a space:

```json
{
  "keybinds": {
    "<leader>m": "pi.vimKeys.command:mcp",
    "<leader>l": "pi.vimKeys.command:mcp login"
  }
}
```

Command names must not be empty. The extension checks whether the command is registered each time you press the keybind, not when it loads the config. If no extension command matches, it shows an error notification naming the command, with no fallback, no extension event, and no model turn. Built-in TUI commands (such as `/tree`), prompt templates, and skills are not supported.

### Extension Keybindings

Extension keybindings let `pi-vim-keys` trigger other extensions through Pi's event bus.

Any keybind value that starts with the event prefix `pi.vimKeys.event:` is treated as an extension event instead of a built-in editor action or Pi app keybinding. This external event prefix is unchanged. When the keybind is pressed in normal mode, `pi-vim-keys` emits that event channel:

```ts
pi.events.emit('pi.vimKeys.event:your-extension-id', '');
```

Use your own extension id after the prefix so the event channel is unique:

```ts
const EXTENSION_ID = 'my-extension';
const PI_VIM_KEYS_EVENT_PREFIX = 'pi.vimKeys.event:';
const PI_VIM_KEYS_EVENT_ID = `${PI_VIM_KEYS_EVENT_PREFIX}${EXTENSION_ID}`;
```

Users can then bind a normal-mode key to that event in their `pi-vim-keys` config:

```json
{
  "keybinds": {
    "<leader>m": "pi.vimKeys.event:my-extension"
  }
}
```

In your extension, register an event listener for the same event id. Keep a session context if your handler needs UI/session APIs:

```ts
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';

const EXTENSION_ID = 'my-extension';
const PI_VIM_KEYS_EVENT_PREFIX = 'pi.vimKeys.event:';
const PI_VIM_KEYS_EVENT_ID = `${PI_VIM_KEYS_EVENT_PREFIX}${EXTENSION_ID}`;

export default function (pi: ExtensionAPI) {
  let latestCtx: ExtensionContext | undefined;

  pi.on('session_start', (_event, ctx) => {
    latestCtx = ctx;
  });

  pi.events.on(PI_VIM_KEYS_EVENT_ID, () => {
    if (!latestCtx) return;

    // Run the same behavior your extension would normally expose through a command,
    // modal, UI action, etc.
    latestCtx.ui.notify('Triggered by pi-vim-keys', 'info');
  });
}
```

The important pieces are:

- Use the exact prefix `pi.vimKeys.event:`.
- Append your extension id, for example `pi.vimKeys.event:my-extension`.
- Document that event id so users can place it in `keybinds`.
- Listen with `pi.events.on(...)` inside your extension.

