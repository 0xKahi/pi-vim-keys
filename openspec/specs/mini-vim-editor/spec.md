# mini-vim-editor Specification

## Purpose

Lets other Pi packages embed Vim-enabled text controls in their own modals: a multi-line editor and a single-row input that replace pi-tui's `Editor` and `Input` without triggering app-level actions.

## Requirements

### Requirement: Public mini Vim entry point

The package SHALL expose a public `@0xkahi/pi-vim-keys/mini` entry point providing a `PiMiniVim` factory. Importing it SHALL NOT register the pi-vim-keys extension, replace Pi's main editor, or subscribe to Pi session events.

#### Scenario: Import from another Pi package

- **WHEN** another Pi package imports `PiMiniVim` from `@0xkahi/pi-vim-keys/mini`
- **THEN** it can create mini Vim controls, and Pi's main editor and session lifecycle are unaffected by the import

### Requirement: Factory creates controls from a shared context

`PiMiniVim.create` SHALL accept the TUI, the Pi theme, an optional working directory, and optional config overrides. It SHALL return a factory whose `createEditor` and `createInput` methods create controls that share that resolved config.

#### Scenario: Two controls in one modal

- **WHEN** a modal calls `PiMiniVim.create` once, then `createEditor` and `createInput`
- **THEN** both controls use the same resolved mode colors and normal-mode remap

### Requirement: Multi-line editor control

`createEditor` SHALL return a focusable component usable wherever a pi-tui `Editor` is used. It SHALL support multi-line text, `getText`, `setText`, `getExpandedText`, `onChange`, `onSubmit`, `render`, `invalidate`, and the `focused` flag.

#### Scenario: Replacing a native editor

- **WHEN** a modal layer replaces `new Editor(tui, theme)` with `createEditor({})` and forwards `focused`, `render`, and `handleInput` as before
- **THEN** the user can enter, edit, and submit multi-line text through the same layer code

### Requirement: Single-row input control

`createInput` SHALL return a focusable component usable wherever a pi-tui `Input` is used. It SHALL support `getValue`, `setValue`, `getExpandedText`, `onChange`, `onSubmit`, `render`, `invalidate`, and the `focused` flag.

#### Scenario: Replacing a native input

- **WHEN** a modal layer replaces `new Input()` with `createInput({})` and reads `getValue()` on confirmation
- **THEN** it receives the single-line text the user entered

### Requirement: Controls open in normal mode by default

A mini control SHALL start in normal mode unless the developer passes `initialMode: 'insert'`, in which case it SHALL start in insert mode.

#### Scenario: Default initial mode

- **WHEN** a control is created without `initialMode`
- **THEN** its mode is normal and printable keys run normal-mode commands instead of inserting text

#### Scenario: Insert initial mode

- **WHEN** a control is created with `initialMode: 'insert'`
- **THEN** its mode is insert and typing `abc` inserts `abc`

### Requirement: Programmatic mode control

A mini control SHALL expose its current mode and a mode label (including any pending key sequence), allow the host to set the mode to normal or insert, and notify an optional `onModeChange` callback whenever the mode changes.

#### Scenario: Host re-enters insert mode

- **WHEN** a reused input is in normal mode and the host sets its mode to insert
- **THEN** the control is in insert mode and `onModeChange` is called with the new mode

#### Scenario: Host reads the label

- **WHEN** the user has typed the first key of a pending normal-mode sequence
- **THEN** the exposed mode label includes the pending key

### Requirement: Shared Vim command set

Mini controls SHALL provide the same normal, insert, visual, visual-line, and replace mode commands as pi-vim-keys' main editor, including movement, word jumps, `f`/`F`/`;`, `gg`/`G`, `dd`, `yy`, `x`, `p`/`P`, `u`/`U`, `r`, `R`, and visual surround. Alt-screen mode SHALL NOT be available.

#### Scenario: Word motion in a mini editor

- **WHEN** the editor contains `hello world`, the cursor is on `h` in normal mode, and the user presses `w`
- **THEN** the cursor moves to `w`

#### Scenario: Visual surround

- **WHEN** the user selects `word` in visual mode and presses `s` then `(`
- **THEN** the text becomes `(word)` and the mode returns to normal

### Requirement: Configured keybinds never execute

Mini controls SHALL NOT execute any entry from the pi-vim-keys `keybinds` config: Pi app actions, `pi.vimKeys.*` editor actions, or `pi.vimKeys.event:*` external events. The leader key SHALL have no special meaning unless the developer registers `<leader>` custom keybinds on the control.

#### Scenario: Bound key in a modal

- **WHEN** the user config binds `<leader>m` to a Pi app action and the user presses the leader key then `m` in a mini control's normal mode without developer-registered `<leader>` keybinds
- **THEN** no app action runs, no extension event is emitted, and Space falls through (`handleInput` returns `false`)

### Requirement: Key handling result

A mini control's `handleInput` SHALL return `true` when the key was handled by the control and `false` when it was not, so the owning layer may handle that key once.

#### Scenario: Handled key

- **WHEN** a normal-mode control receives `x` over a character
- **THEN** the character is deleted and `handleInput` returns `true`

#### Scenario: Unused key

- **WHEN** a normal-mode control receives a key that is not a Vim command, such as `q`
- **THEN** the buffer, cursor, and mode are unchanged and `handleInput` returns `false`

### Requirement: Pending sequences are handled

A key that starts, continues, or completes a key sequence, including the configured normal-mode remap, SHALL be reported as handled.

#### Scenario: Remap sequence

- **WHEN** the normal-mode remap is the sequence `kj`, the control is in insert mode, and the user types `k` then `j`
- **THEN** both keys return `true`, no `k` remains in the buffer, and the mode is normal

### Requirement: Editor normal-mode fall-through

In the multi-line editor's normal mode, keys that are not Vim commands SHALL fall through. `j` and `k` SHALL always be handled, including on the first or last line.

#### Scenario: j on the last line

- **WHEN** the editor is in normal mode with the cursor on its last line and the user presses `j`
- **THEN** `handleInput` returns `true` and the cursor stays on the last line

### Requirement: Input normal-mode fall-through

In the single-row input's normal mode, `j`, `k`, the up and down arrow keys, and keys that are not Vim commands SHALL fall through.

#### Scenario: j in an input

- **WHEN** the input is in normal mode and the user presses `j`
- **THEN** the value and cursor are unchanged and `handleInput` returns `false`

### Requirement: Insert-mode keys are handled

In insert mode, keys SHALL go to text editing and be reported as handled, except Escape when it is not the configured normal-mode remap (see Escape protocol). The single-row input SHALL also let the up and down arrow keys fall through.

#### Scenario: Typing j in insert mode

- **WHEN** an input is in insert mode and the user types `j`
- **THEN** `j` is inserted and `handleInput` returns `true`

### Requirement: Escape protocol

A mini control SHALL expose `handleEscape()`, which reports handled only when Vim uses Escape. That is when Escape is the normal-mode remap in insert mode, leaves visual, visual-line, or replace mode, or cancels a pending normal-mode sequence. Otherwise it SHALL change nothing and report not handled, leaving Escape to the owning layer. Escape through `handleInput` SHALL behave the same.

#### Scenario: Escape is the remap

- **WHEN** the normal-mode remap is the single key `escape`, a control is in insert mode, and the host calls `handleEscape()`
- **THEN** the control is in normal mode and the call returns `true`

#### Scenario: Escape with a sequence remap

- **WHEN** the normal-mode remap is the sequence `kj`, a control is in insert mode, and the host calls `handleEscape()`
- **THEN** the call returns `false`, and the text, cursor, and insert mode are unchanged

#### Scenario: Escape leaves visual mode

- **WHEN** a control is in visual mode and the host calls `handleEscape()`
- **THEN** the selection is cleared, the control is in normal mode, and the call returns `true`

#### Scenario: Escape cancels a pending sequence

- **WHEN** a control in normal mode has a pending `d` and the host calls `handleEscape()`
- **THEN** the pending sequence is cancelled, the buffer is unchanged, and the call returns `true`

#### Scenario: Escape in idle normal mode

- **WHEN** a control is in normal mode with no pending sequence and the host calls `handleEscape()`
- **THEN** the call returns `false` and the text, cursor, and mode are unchanged

### Requirement: Submit key

The `tui.input.submit` keybinding SHALL submit the control in normal and insert modes and SHALL clear any pending key sequence before invoking `onSubmit`. Replace mode SHALL keep ignoring it, as the replace-mode capability specifies.

#### Scenario: Submit from normal mode

- **WHEN** a control with an `onSubmit` callback is in normal mode and the user presses the submit key
- **THEN** `onSubmit` is called with the control's text

#### Scenario: Submit clears an active pending chord in a retained control

- **WHEN** a control in normal mode has a pending `d` chord, the user presses the submit key, and the control stays open and later receives `d`
- **THEN** `onSubmit` is called, the pending `d` chord is cleared, and the subsequent `d` starts a fresh pending chord instead of executing `dd`

### Requirement: Newline in the editor

In the multi-line editor's insert mode, Pi's newline keybinding (for example Shift+Enter) SHALL insert a line break without submitting.

#### Scenario: Shift+Enter

- **WHEN** the editor is in insert mode and the user presses Shift+Enter
- **THEN** a line break is inserted and `onSubmit` is not called

### Requirement: Submit value options

`onSubmit` SHALL receive the expanded text, with paste markers replaced by their content. A `submit` option SHALL control trimming and clearing independently. Both SHALL default to off for both controls.

#### Scenario: Default submit

- **WHEN** a control containing `  note  ` is submitted with default options
- **THEN** `onSubmit` receives `  note  ` and the control still contains `  note  `

#### Scenario: Trim and clear enabled

- **WHEN** a control is created with `submit: { trim: true, clear: true }` and submitted containing `  note  `
- **THEN** `onSubmit` receives `note` and the control is empty

### Requirement: Expanded text without submitting

`getExpandedText()` SHALL return the current text with paste markers expanded, at any time, without submitting or changing the buffer.

#### Scenario: Saving a draft

- **WHEN** a control contains a collapsed large paste and the host calls `getExpandedText()`
- **THEN** it receives the full pasted content and the control's buffer and mode are unchanged

### Requirement: Single-row input stays one line

The single-row input SHALL never contain a line break. Newline keys SHALL be ignored except when matched by a developer-declared custom keybind in normal mode, `o` and `O` SHALL leave the value unchanged, pasted line breaks SHALL become spaces, line-wise yanks SHALL paste as characters, `dd` SHALL clear the value, and `setValue` and `dispose` SHALL clear any incomplete bracketed-paste buffer.

#### Scenario: Pasting multi-line text

- **WHEN** the user pastes `a\nb` into an input in insert mode
- **THEN** the value contains `a b`

#### Scenario: Line-wise paste

- **WHEN** the user yanks the value with `yy` and presses `p`
- **THEN** the yanked text is inserted after the cursor on the same line

#### Scenario: Custom normal-mode keybind on a newline key

- **WHEN** an input is created with `keybinds: { 'ctrl+j': onNext }` and receives `ctrl+j` in normal mode
- **THEN** `onNext` is called and no newline is inserted

#### Scenario: Incomplete paste buffer resets on setValue

- **WHEN** an input in insert mode receives a bracketed-paste start marker without an end marker and the host calls `setValue('fresh')`
- **THEN** the incomplete paste buffer is cleared and subsequent normal typing is handled instead of buffered

### Requirement: Single-row rendering

The single-row input SHALL render exactly one row at any width of 1 or more, with no border. It SHALL scroll horizontally to keep the cursor visible and SHALL show an optional placeholder when empty.

#### Scenario: Width of one column

- **WHEN** the input is rendered at width 1
- **THEN** it returns exactly one row of visible width at most 1

#### Scenario: Long value

- **WHEN** the value is wider than the render width and the cursor is at its end
- **THEN** the rendered row shows the end of the value, including the cursor position

### Requirement: Input mode prefix

The single-row input SHALL accept an opt-in `modePrefix` option. When it is enabled, the row SHALL start with a letter for the current mode followed by a space: `N` for normal, `I` for insert, `V` for visual, `L` for visual-line, and `R` for replace, unless the developer supplies other letters. The letter SHALL use the resolved mode color. The prefix SHALL update when the mode changes, SHALL be omitted when the width cannot fit both the prefix and the caret, and SHALL be off by default.

#### Scenario: Prefix follows the mode

- **WHEN** an input created with `modePrefix: true` is in normal mode and the user presses `v`
- **THEN** the row starts with `V ` drawn in the resolved visual color, followed by the value

#### Scenario: Custom letters

- **WHEN** an input is created with `modePrefix: { insert: '+' }` and is in insert mode
- **THEN** the row starts with `+ `, and other modes keep their default letters

#### Scenario: Narrow width

- **WHEN** an input with `modePrefix: true` is rendered at width 2
- **THEN** it returns one row without the prefix, and the caret stays visible

### Requirement: Cursor marker on the caret row

When focused, a mini control SHALL place pi-tui's cursor marker on the row and column of the caret in every mode. When unfocused, it SHALL NOT emit the cursor marker.

#### Scenario: Marker in normal mode

- **WHEN** a focused editor in normal mode is rendered with the cursor on its second line
- **THEN** the cursor marker appears in the rendered row for that line at the caret position

### Requirement: Editor rendering options

The multi-line editor SHALL let the developer choose whether a border is drawn and whether the mode label is shown on the border or not at all.

#### Scenario: Borderless editor without label

- **WHEN** the editor is created with no border and no mode label
- **THEN** rendered rows contain only the text area

### Requirement: Mode colors

A mode label rendered by a mini control SHALL use the resolved mode color for the current mode.

#### Scenario: Insert color

- **WHEN** the resolved insert color is `#72F6B2` and a control showing its label is in insert mode
- **THEN** the label is drawn with `#72F6B2`

### Requirement: Visual selection highlight

Visual and visual-line selections in mini controls SHALL be highlighted using the Pi theme's selection background.

#### Scenario: Visual selection

- **WHEN** the user selects text in visual mode
- **THEN** the selected characters are rendered with the theme's selection background

### Requirement: Initial text and cursor placement

A control SHALL accept initial text and a cursor placement of start or end, defaulting to end. Setting initial text SHALL NOT call `onChange` or `onSubmit`.

#### Scenario: Prefilled name

- **WHEN** an input is created with initial text `alice` and default cursor placement
- **THEN** the value is `alice`, the cursor is at the end, and `onChange` was not called

### Requirement: Blur preserves state

Setting `focused` to false SHALL keep the control's text, cursor position, and mode.

#### Scenario: Switching tabs

- **WHEN** a control in insert mode with text `draft` loses and then regains focus
- **THEN** it still contains `draft`, the cursor is where it was, and it is in insert mode

### Requirement: Terminal cursor shape handoff

When the hardware cursor is enabled, a focused mini control SHALL show its mode's cursor shape, SHALL restore the terminal's default shape when it loses focus or is disposed, and SHALL detach its focus handoff on disposal so later focus changes do not re-apply cursor shape.

#### Scenario: Modal closes in insert mode

- **WHEN** a focused control in insert mode is disposed
- **THEN** the terminal cursor shape is reset to the default

#### Scenario: Focus changes after disposal do not re-apply cursor shape

- **WHEN** a mini control is disposed and its `focused` flag is toggled afterwards
- **THEN** no cursor-shape escape sequence is written for the disposed control

### Requirement: Main editor reclaims its cursor shape

When pi-vim-keys' main editor regains focus with the hardware cursor enabled, it SHALL re-apply the cursor shape for its current mode.

#### Scenario: Returning from a modal

- **WHEN** a modal with a mini control in insert mode closes and the main editor, in normal mode, regains focus
- **THEN** the terminal shows the normal-mode cursor shape

### Requirement: Custom normal-mode keybinds

Mini controls SHALL accept an optional `keybinds` map on control creation mapping valid `VimKeybindSchema` keys (`<leader><1-2 chars>` or `<modifier>+<baseKey>`) to handler functions. Keys SHALL be validated against `VimKeybindSchema` during construction, throwing on invalid keys. Custom keybinds SHALL execute in normal mode only, direct modifier keybinds SHALL use terminal-aware key matching, and controls SHALL remain safe if a handler disposes the control.

#### Scenario: Leader sequence keybind runs in normal mode

- **WHEN** a control is created with `keybinds: { '<leader>s': onSave }` and receives Space then `s` in normal mode
- **THEN** `onSave` is called and both `handleInput` calls return `true`

#### Scenario: Two-character leader sequence runs in normal mode

- **WHEN** a control is created with `keybinds: { '<leader>gc': onClear }` and receives Space, `g`, then `c` in normal mode
- **THEN** `onClear` is called and all three `handleInput` calls return `true`

#### Scenario: Modifier keybind runs in normal mode

- **WHEN** a control is created with `keybinds: { 'ctrl+k': onPalette }` and receives `ctrl+k` in normal mode
- **THEN** `onPalette` is called and `handleInput` returns `true`

#### Scenario: Custom keybinds do not fire in insert mode

- **WHEN** a control is created with `keybinds: { '<leader>s': onSave, 'ctrl+k': onPalette }` and is in insert mode
- **THEN** typing Space then `s` inserts ` s` and neither handler is called

#### Scenario: Invalid keybind throws on construction

- **WHEN** a control is created with a keybind that does not satisfy `VimKeybindSchema` (such as `'gg'` or `'<leader>'`)
- **THEN** control construction throws a validation error

#### Scenario: Handler disposes the control

- **WHEN** a custom keybind handler calls `control.dispose()` while running
- **THEN** disposal succeeds cleanly without subsequent errors

### Requirement: Custom keybind return value controls consumption

A custom keybind handler returning `void` or `true` SHALL consume the key (`handleInput` returns `true`). A handler returning `false` SHALL report the key as unhandled (`handleInput` returns `false`) for both direct modifier keybinds and completed `<leader>` chords. Pressing Escape while a custom `<leader>` chord is pending SHALL cancel the pending chord and return `true`.

#### Scenario: Modifier handler returns false to fall through

- **WHEN** a control is created with `keybinds: { 'ctrl+k': () => false }` and receives `ctrl+k` in normal mode
- **THEN** the handler runs and `handleInput` returns `false`

#### Scenario: Completed leader handler returns false

- **WHEN** a control is created with `keybinds: { '<leader>s': () => false }` and receives Space then `s` in normal mode
- **THEN** Space returns `true`, the handler runs on `s`, and `handleInput` returns `false` on `s`

#### Scenario: Escape cancels pending custom leader chord

- **WHEN** a control with `keybinds: { '<leader>s': onSave }` receives Space in normal mode and then `handleEscape()`
- **THEN** the pending leader chord is cancelled, `onSave` is not called, and `handleEscape()` returns `true`

### Requirement: Normal-mode built-in sequence interception

Mini controls SHALL accept an optional `interceptNormalSequence` callback invoked when a built-in normal-mode sequence completes (`g`, `d`, `y`, `f`, `F`, or `r`) with `{ leader, seqKey }`. Returning `true` SHALL intercept and consume the sequence; returning `false` SHALL continue built-in Vim execution. The callback SHALL NOT fire for `<leader>` keybinds or outside normal mode.

#### Scenario: Intercepting gg prevents built-in jump

- **WHEN** an editor with multiple lines and `interceptNormalSequence: ({ leader, seqKey }) => leader === 'g' && seqKey === 'g'` has the cursor on line 2 in normal mode and receives `g` then `g`
- **THEN** `interceptNormalSequence` is called with `{ leader: 'g', seqKey: 'g' }`, the cursor stays on line 2, and both `handleInput` calls return `true`

#### Scenario: Returning false lets built-in sequence execute

- **WHEN** a control with `interceptNormalSequence: () => false` receives `d` then `d` in normal mode
- **THEN** `interceptNormalSequence` is called with `{ leader: 'd', seqKey: 'd' }`, the current line is deleted, and `handleInput` returns `true`

#### Scenario: Character search and replace pass the typed character

- **WHEN** a control with `interceptNormalSequence` receives `f` then `a` in normal mode
- **THEN** `interceptNormalSequence` is called with `{ leader: 'f', seqKey: 'a' }`

#### Scenario: Does not fire for custom leader keybinds

- **WHEN** a control has both `keybinds: { '<leader>g': onAction }` and `interceptNormalSequence` and receives Space then `g` in normal mode
- **THEN** `onAction` runs and `interceptNormalSequence` is not called

### Requirement: Pending key sequence inspection

Mini controls SHALL expose `getPendingKey()` returning the currently pending key sequence (`{ leader, seqKey? }`) for the active mode, or `null` when no sequence is pending.

#### Scenario: Pending leader chord is observable

- **WHEN** a control with `keybinds: { '<leader>s': onSave }` receives Space in normal mode
- **THEN** `getPendingKey()` returns `{ leader: 'space' }` until the chord completes, times out, or is cancelled

#### Scenario: Pending built-in sequence clears after completion

- **WHEN** a control receives `g` in normal mode and then `g`
- **THEN** `getPendingKey()` returns `{ leader: 'g' }` after the first `g` and `null` after the second `g`

### Requirement: Public keybind schema and type exports

The `@0xkahi/pi-vim-keys/mini` entry point SHALL export `VimKeybindSchema` as a runtime value along with TypeScript types for custom keybinds, normal-sequence interception, and pending key state.

#### Scenario: Consumer validates keybind with exported schema

- **WHEN** another Pi package imports `VimKeybindSchema` from `@0xkahi/pi-vim-keys/mini`
- **THEN** `VimKeybindSchema.safeParse('<leader>s').success` is `true` and `VimKeybindSchema.safeParse('gg').success` is `false`

### Requirement: Embedded mouse gestures
Both mini controls SHALL accept host-forwarded fullscreen mouse events in control-local coordinates and apply the vim-mouse gestures to the rendered text. Hosts that forward only keyboard input SHALL retain existing behavior.

#### Scenario: Multiline editor without borders
- **WHEN** a host forwards a drag starting on the first visible row of a scrolled borderless editor and ending on a wrapped row
- **THEN** the selected range matches the visible characters under the endpoints without a border offset

#### Scenario: Scrolled input with mode prefix
- **WHEN** a host forwards a double-click on a word in a horizontally scrolled input with a visible mode prefix
- **THEN** the control selects the underlying word accounting for scroll and prefix width

#### Scenario: Whole input
- **WHEN** a user triple-clicks text in a single-row input showing only part of its value
- **THEN** visual-line mode selects the entire value including hidden text, without introducing a newline

#### Scenario: Decorations
- **WHEN** a user presses on a mode prefix or editor border
- **THEN** the decoration does not start a Vim selection
