# Pi Mini Vim Engine

`@0xkahi/pi-vim-keys/mini` gives your Pi extension Vim-enabled text controls for custom modals. They use the same Vim engine as the pi-vim-keys main editor, but they never replace Pi's editor or register an extension.

- [Install](#install)
- [Quick start](#quick-start)
- [API](#api)
  - [`PiMiniVim.create()`](#piminivimcreate)
  - [`factory.createEditor()`](#factorycreateeditor)
  - [`factory.createInput()`](#factorycreateinput)
  - [Control options](#control-options)
  - [Control methods](#control-methods)
- [Key handling](#key-handling)
  - [Custom keybinds](#custom-keybinds)
  - [Intercepting Vim sequences](#intercepting-vim-sequences)
- [Configuration](#configuration)
- [Embedding the config schema](#embedding-the-config-schema)
- [Integration notes](#integration-notes)

## Install

```sh
bun add @0xkahi/pi-vim-keys
```

```ts
import { PiMiniVim } from '@0xkahi/pi-vim-keys/mini';
```

The package ships TypeScript source and is loaded by Pi's extension loader. Inside the dependency, `@earendil-works/pi-tui` and `@earendil-works/pi-coding-agent` resolve to the host's copies. A dependency's own `pi.extensions` manifest is not loaded, so depending on pi-vim-keys does not install its main editor.

## Quick start

```ts
import { PiMiniVim } from '@0xkahi/pi-vim-keys/mini';
import { matchesKey } from '@earendil-works/pi-tui';

ctx.ui.custom((tui, theme, _kb, done) => {
  const vim = PiMiniVim.create({ tui, theme, cwd: ctx.cwd });
  const input = vim.createInput({ initialMode: 'insert', placeholder: 'Name', onSubmit: value => done(value) });

  return {
    get focused() { return input.focused; },
    set focused(value) { input.focused = value; },
    render: width => input.render(width),
    invalidate: () => input.invalidate(),
    handleInput(data) {
      if (matchesKey(data, 'escape')) {
        if (!input.handleEscape()) done(null); // Vim didn't use Esc, so back out
        return;
      }
      input.handleInput(data);
    },
    dispose: () => input.dispose(),
  };
});
```

The [README example](../README.md#pi-mini-vim-engine) shows a two-control layer with focus switching and key fall-through.

## API

### Exports

`@0xkahi/pi-vim-keys/mini` exports:

- **Values:** `PiMiniVim`, `MiniVimConfigSchema`, `MiniVimEditor`, `MiniVimInput`, `VimKeybindSchema`
- **Types:** `MiniVimFactory`, `MiniVimConfig`, `ResolvedMiniVimConfig`, `VimMode`, `CommonOptions`, `MiniVimEditorOptions`, `MiniVimInputOptions`, `MiniVimModePrefixLabels`, `VimKeybind`, `MiniVimKeybindHandler`, `MiniVimKeybinds`, `NormalSequenceLeader`, `NormalSequenceMatch`, `PendingKey`

### `PiMiniVim.create()`

```ts
PiMiniVim.create(opts: {
  tui: TUI;              // from ctx.ui.custom
  theme: Theme;          // Pi theme from ctx.ui.custom
  cwd?: string;          // project config lookup; defaults to process.cwd()
  config?: MiniVimConfig; // developer overrides (see Configuration)
}): MiniVimFactory
```

Resolves Vim config once and returns a factory. Call it **once per modal open**. Every control the factory creates shares that config. Config files are re-read on the next `create()`, so edits apply the next time the modal opens.

The call throws if `config` fails `MiniVimConfigSchema`. A broken user config file does not throw (see [`configErrors`](#configuration)).

```ts
type MiniVimFactory = {
  readonly config: ResolvedMiniVimConfig;            // final colors + normalModeRemap + mouse
  readonly configErrors: { path: string; message: string }[];
  createEditor(opts?: MiniVimEditorOptions): MiniVimEditor;
  createInput(opts?: MiniVimInputOptions): MiniVimInput;
};
```

### `factory.createEditor()`

Returns a `MiniVimEditor`, a multi-line Vim editor that replaces pi-tui's `Editor`. It extends pi-tui `Editor`, so `getText`, `setText`, `getCursor`, `getLines`, `setPaddingX` and the paste markers still work.

| Option | Default | Description |
| --- | --- | --- |
| `border` | `true` | Draw the top and bottom border. `false` renders only the text rows. |
| `modeLabel` | `'border'` | `'border'` draws the mode label (`NORMAL`, `INSERT`, …) on the bottom border in the resolved mode color. `'none'` hides it. When `border` is `false`, no border label is drawn; render `control.modeLabel` in your own chrome. |
| `paddingX` | Editor default | Horizontal padding inside the editor. |

Plus every [control option](#control-options).

In insert mode, Pi's `tui.input.newLine` binding (Shift+Enter, or Ctrl+J if bound) inserts a line break. It takes priority over submit, as it does in pi-tui's `Editor`.

### `factory.createInput()`

Returns a `MiniVimInput`, a single-row Vim input that replaces pi-tui's `Input`.

| Option | Default | Description |
| --- | --- | --- |
| `placeholder` | none | Dim text shown when the value is empty. |
| `modePrefix` | `false` | Show a mode letter before the value, colored with the resolved [mode color](#configuration). `true` uses `N` normal, `I` insert, `V` visual, `L` visual-line and `R` replace. Pass an object such as `{ normal: '>', insert: '+' }` to change letters; modes you omit keep the defaults. |

Plus every [control option](#control-options).

| Method | Description |
| --- | --- |
| `getValue(): string` | Current value. |
| `setValue(value: string): void` | Replace the value. Line breaks become spaces. The caret is kept where possible. Does not fire `onChange`. |

Single-row rules:

- `render(width)` always returns exactly one row for any width ≥ 1. It has no border and scrolls horizontally to keep the caret visible.
- With `modePrefix`, the row reads like `V <value>`. Default single-character letters take two columns (`<letter> `); custom labels take `visibleWidth(label) + 1` columns, and passing `''` omits the prefix for that mode. The prefix is dropped when the width can't fit both it and the caret.
- The value never contains a line break. Newline keys (`tui.input.newLine`) are consumed unless matched by a [custom keybind](#custom-keybinds) in normal mode. Pasted line breaks become spaces.
- `o` and `O` do nothing, and `dd` clears the value. Line-wise yanks paste inline.
- In normal mode, `j`, `k`, ↑ and ↓ fall through to your layer. In insert mode, ↑ and ↓ fall through.

### Control options

`MiniVimEditorOptions` and `MiniVimInputOptions` share `CommonOptions`:

| Option | Default | Description |
| --- | --- | --- |
| `initialMode` | `'normal'` | `'normal'` or `'insert'`. Use `'insert'` for fields the user should type into right away. |
| `initialText` | `''` | Prefilled text. Does not fire `onChange`. |
| `cursor` | `'end'` | Initial caret position for `initialText`: `'start'` or `'end'`. |
| `submit.trim` | `false` | Trim the value passed to `onSubmit`. The buffer is not changed. |
| `submit.clear` | `false` | Clear the control after submitting. |
| `onSubmit(text)` | none | Called with the expanded text (paste markers replaced by their content) when the submit key is pressed. |
| `onChange(text)` | none | Called when the user edits the text. |
| `onModeChange(mode)` | none | Called on every mode change after construction, from user keys or `setMode()`. Does not fire for `initialMode`. |
| `keybinds` | none | `MiniVimKeybinds`: developer-defined [normal-mode keybinds](#custom-keybinds) for this control. |
| `interceptNormalSequence` | none | `(seq: NormalSequenceMatch) => boolean`: optionally consume a [built-in normal-mode sequence](#intercepting-vim-sequences) before it runs. |

> pi-tui's `Editor` trims and clears on submit. Set `submit: { trim: true, clear: true }` if you relied on that.

### Control methods

Both controls expose:

| Member | Description |
| --- | --- |
| `handleInput(data): boolean` | Feed a key. Returns `false` when the control didn't use it (see [Key handling](#key-handling)). |
| `handleEscape(): boolean` | Same as `handleInput('\x1b')`. Returns `true` only when Vim used Esc. |
| `getMode(): VimMode` | Runtime values are `'normal' \| 'insert' \| 'visual' \| 'visualLine' \| 'replace'`. The shared `VimMode` TypeScript union also includes `'altScreen'`, though mini controls never enter it. |
| `setMode(mode): boolean` | Switch to `'normal'` or `'insert'`. Returns `false` if already in that mode. |
| `getPendingKey(): PendingKey \| null` | Pending key for the active mode, or `null`. `PendingKey` is `{ leader: VimKeyId; seqKey?: string }`. Use it to show hints like `<leader>` or `g` in your modal footer. |
| `modeLabel: string` | Display label, padded with spaces and including any pending key, such as `' NORMAL d_ '`. |
| `getExpandedText(): string` | Text with paste markers expanded. Doesn't submit or change the buffer. Use it for drafts and confirm buttons. |
| `focused: boolean` | Set it from your layer. Focus applies the mode's cursor shape. Blur restores the terminal default and keeps text, caret and mode. |
| `render(width): string[]` | Render rows. Pi's `CURSOR_MARKER` sits on the caret row while focused. |
| `invalidate(): void` | Clear render caches. |
| `dispose(): void` | Restore the terminal cursor shape. **Call it when the modal closes.** |

## Fullscreen mouse forwarding

Keyboard-only wrappers need no changes. For mouse support, forward Pi’s normalized events in **control-local, zero-based cells** and return the result unchanged so Pi can focus the wrapper and capture drags. For example, with a one-row header above a full-width control:

```ts
import type { TuiMouseEvent } from '@earendil-works/pi-tui';
import type { MiniVimEditor, MiniVimInput } from '@0xkahi/pi-vim-keys/mini';

function forwardMouse(control: MiniVimEditor | MiniVimInput, event: TuiMouseEvent, height: number) {
  return control.handleMouse({ ...event, y: event.y - 1, height });
}
```

Return `forwardMouse(control, event, height)` from the wrapper’s `handleMouse`. Use the control’s last rendered row count for `height`. For inset layouts subtract the left offset from `x` and pass the rendered width too. Keep screen coordinates unchanged. Forward captured drags and releases even outside the control, and route keyboard focus to the same control.

Click moves the cursor, drag selects text, double-click selects a word and triple-click selects the logical line (the whole input, even when scrolled). Use `c` to change the selection. Set `mouse: false` to keep Pi’s screen selection and copy-on-release.

## Key handling

`handleInput` returns `true` when the control handled the key and `false` when it did nothing with it. On `false`, your layer may use that key once, for example to move focus, scroll a list or close the modal. `false` never just means "the caret didn't move". `j` on the editor's last line still returns `true`.

| Mode | Handled (`true`) | Falls through (`false`) |
| --- | --- | --- |
| Normal | Vim commands, including no-ops at a boundary; keys that start or finish a built-in sequence (`d`, `g`, `f`, …); consumed custom keybinds; submit | Custom keybinds whose handlers return `false`; unbound keys (`q`, Space without a leader binding, …). In the input: also `j`, `k`, ↑, ↓ |
| Insert | Every key goes to text editing; the `normalModeRemap` keys | Esc when it isn't the remap. In the input: ↑, ↓ |
| Visual / visual-line | Commands and motions | Keys that are not Vim commands (including ↑, ↓; and in the input: also `j`, `k`) |
| Replace | Everything (submit is ignored) | none |

### Escape protocol

Esc is handled only when Vim uses it:

- it is the `normalModeRemap` key in insert mode (the default remap is `escape`);
- it leaves visual, visual-line or replace mode;
- it cancels a pending normal-mode sequence such as `d` or a pending `<leader>` chord.

Otherwise `handleEscape()` returns `false` and changes nothing. With the default remap, the first Esc leaves insert mode and the second reaches your layer. With a sequence remap such as `kj`, Esc in insert mode goes straight to your layer, the same as in the main editor.

If you want Esc to always leave insert mode first, add it in your layer:

```ts
if (!control.handleEscape() && control.getMode() === 'insert') control.setMode('normal');
```

### Submit

Pi's `tui.input.submit` binding (Enter by default, or the user's remap) submits from normal and insert mode. The value is untrimmed and the control is not cleared unless `submit` says so.

### Custom keybinds

Pass `keybinds` to `createEditor` or `createInput` to register handlers on that control:

```ts
type MiniVimKeybindHandler = () => boolean | void;
type MiniVimKeybinds = Partial<Record<VimKeybind, MiniVimKeybindHandler>>;
```

- **Leader chords:** `<leader>` followed by one or two characters, such as `'<leader>x'` or `'<leader>ab'`. Space starts the chord, with a 1000 ms timeout. Space only acts as a leader if you register at least one `<leader>` binding on the control.
- **Direct modifier bindings:** `<modifier>+<baseKey>`, such as `'ctrl+k'`, `'alt+p'` or `'ctrl+j'`.

The control validates keys with `VimKeybindSchema` at construction. Invalid keys such as `'gg'` or `'<leader>'` throw a Zod validation error. Handlers run only in normal mode, never in insert, visual, visual-line or replace mode.

Return `void` or `true` to consume the key (`handleInput` returns `true`). Return `false` to let the key fall through to your layer (`handleInput` returns `false`). For a leader chord, the initial Space is still consumed; only the completing key falls through when the handler returns `false`. Esc cancels a pending leader chord and returns `true`. A handler can safely call `control.dispose()`.

```ts
const input = vim.createInput({
  keybinds: {
    '<leader>x': (): void => {
      input.dispose();
    },
    'ctrl+j': () => false, // Let the layer handle the key.
  },
});
```

Direct modifier bindings use `matchesKey` for terminal-aware decoding. Legacy terminals can send the same bytes for Ctrl+I and Tab, Ctrl+M and Enter, or Ctrl+J and LF (newline). In normal mode, a matching direct binding takes precedence over `tui.input.submit` and over `MiniVimInput` consuming `tui.input.newLine`. That lets `ctrl+j` run a normal-mode handler without inserting a newline.

### Intercepting Vim sequences

Use `interceptNormalSequence` to handle a built-in sequence before Vim executes it:

```ts
type NormalSequenceLeader = 'g' | 'd' | 'y' | 'f' | 'F' | 'r';
type NormalSequenceMatch = { leader: NormalSequenceLeader; seqKey: string };
```

The callback runs when `gg`, `ge`, `gE`, `dd`, `yy`, `f<char>`, `F<char>` or `r<char>` completes in normal mode. Return `true` to consume the sequence and skip the built-in command, or `false` to let Vim execute it. It does not run for `<leader>` chords or outside normal mode.

For example, in a picker you can use `gg` to select the first item instead of moving the caret:

```ts
const input = vim.createInput({
  interceptNormalSequence: ({ leader, seqKey }) => {
    if (leader !== 'g' || seqKey !== 'g') return false;
    selectFirstItem();
    return true;
  },
});
```

### What mini controls never do

They never run `keybinds` from user or project pi-vim-keys config (Pi app actions, `pi.vimKeys.*`, `pi.vimKeys.event:*`). Only handlers you register on the control can run as custom keybinds. There is also no Rex-mode, alt-screen mode, autocomplete or prompt history.

## Configuration

By default, mini controls follow the user's **pi-vim-keys config**, so colors and the insert-to-normal remap match their main editor with no work on your side.

Only three keys apply:

| Key | Merge rule |
| --- | --- |
| `colors` | Merged per mode. A layer overrides only the modes it sets. |
| `normalModeRemap` | Replaced whole. The last layer that sets it wins. |
| `mouse` | Boolean, default `true`. The last layer that sets it wins. Set `false` to opt out of Vim mouse gestures. |

Config file keys such as `keybinds` and `rexMode` are ignored, even when valid. To add custom keybinds, pass them as a [control option](#control-options), not in `PiMiniVim.create({ config })`.

### Inheritance order

Later layers win:

```
1. pi-vim-keys defaults      colors: built-in palette, normalModeRemap: { type: 'single', key: 'escape' }
2. global user config        <agent dir>/extensions/pi-vim-keys/config.json   (respects PI_CODING_AGENT_DIR)
3. project user config       <cwd>/.pi/extensions/pi-vim-keys/config.json     (cwd from create(), else process.cwd())
4. developer overrides       PiMiniVim.create({ config })
```

To opt out, set `mouse` to `false` in a user config file, or pass it as a developer override (an override of `true` restores it over a user opt-out):

```ts
const vim = PiMiniVim.create({ tui, theme, cwd: ctx.cwd, config: { mouse: false } });
```

Example: the global config sets `kj` and a visual color, and your overrides set an insert color. The result is `kj`, the global visual color, your insert color, and default colors for the other modes.

### Fallback on bad config

| Problem | Behavior |
| --- | --- |
| A config file is missing | Layer skipped silently. |
| A config file has invalid JSON or invalid `colors` / `normalModeRemap` / `mouse` | That layer is skipped and the other layers still apply. The error is listed in `factory.configErrors` as `{ path, message }`. The library never shows a notification, so surface the errors if you want. |
| Developer `config` is invalid | `PiMiniVim.create()` throws a validation error. |

```ts
const vim = PiMiniVim.create({ tui, theme, cwd: ctx.cwd });
for (const { path, message } of vim.configErrors) ctx.ui.notify(`pi-vim-keys config ${path}: ${message}`, 'warning');
```

`factory.config` holds the final resolved values if you want to read them, for example to match your own UI colors.

## Embedding the config schema

To let users configure Vim settings in **your** extension's config, embed `MiniVimConfigSchema` (a Zod v4 schema) and pass the parsed value as overrides. Your users' settings then apply on top of their pi-vim-keys config.

```ts
import { MiniVimConfigSchema, PiMiniVim } from '@0xkahi/pi-vim-keys/mini';
import { z } from 'zod';

const MyExtensionConfigSchema = z.object({
  // ...your settings
  vim: MiniVimConfigSchema.optional(),
});

const myConfig = MyExtensionConfigSchema.parse(rawConfig);
const vim = PiMiniVim.create({ tui, theme, cwd: ctx.cwd, config: myConfig.vim });
```

A user could then write this in your config:

```json
{
  "vim": {
    "colors": { "insert": "#00FF00" },
    "normalModeRemap": { "type": "sequence", "firstKey": "k", "secondKey": "j" },
    "mouse": false
  }
}
```

The schema uses the same rules as pi-vim-keys: `mouse` is an optional boolean, colors are `#RRGGBB` for `normal`, `insert`, `visual`, `visualLine`, `replace` and `altScreen`, and `normalModeRemap` is `{ type: 'single', key }` or `{ type: 'sequence', firstKey, secondKey }`. Parsing keeps colors sparse, so modes you omit still inherit from the user's pi-vim-keys config.

If you don't use Zod, or your Zod version differs, validate the subtree with `MiniVimConfigSchema.safeParse(raw.vim)` and pass `result.data`.

## Integration notes

- **Lifecycle:** create one factory per modal open, forward `focused` to the active control, and call `dispose()` on every control when the modal closes, including cancel and abort paths.
- **Cursor shape:** mini controls restore the terminal default on blur and dispose. The pi-vim-keys main editor re-applies its own shape when it regains focus. This needs the main editor from the same release as the mini controls.
- **Theme:** colors come from the Pi `Theme`: border `borderMuted`, visual selection `selectedBg`, placeholder `dim`. Mode labels use the resolved mode colors.
- **Duck typing:** Pi loads each extension with its own module instances, so don't use `instanceof MiniVimEditor` across packages. Check for the methods instead.
- **Tests:** `create()` reads the real config files. Point `PI_CODING_AGENT_DIR` and `cwd` at empty temp directories to isolate tests. A fake `TUI` needs `requestRender()`, `getShowHardwareCursor()` and `terminal.write()`.

## Examples

### Mini Vim Input

`model_select` from [pi-qol](https://github.com/0xKahi/pi-qol):

![Mini Vim Input example](../assets/example-mini-vim-input.gif)

### Mini Vim Editor

`ask_user` modal from [pi-arsenal](https://github.com/0xKahi/pi-arsenal):

![Mini Vim Editor example](../assets/example-mini-vim-editor.gif)

