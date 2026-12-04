# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Configured keybinds never execute

Mini controls SHALL NOT execute any entry from the pi-vim-keys `keybinds` config: Pi app actions, `pi.vimKeys.*` editor actions, or `pi.vimKeys.event:*` external events. The leader key SHALL have no special meaning unless the developer registers `<leader>` custom keybinds on the control.

#### Scenario: Bound key in a modal

- **WHEN** the user config binds `<leader>m` to a Pi app action and the user presses the leader key then `m` in a mini control's normal mode without developer-registered `<leader>` keybinds
- **THEN** no app action runs, no extension event is emitted, and Space falls through (`handleInput` returns `false`)

### Requirement: Single-row input stays one line

The single-row input SHALL never contain a line break. Newline keys SHALL be ignored except when matched by a developer-declared custom keybind in normal mode, `o` and `O` SHALL leave the value unchanged, pasted line breaks SHALL become spaces, line-wise yanks SHALL paste as characters, and `dd` SHALL clear the value.

#### Scenario: Pasting multi-line text

- **WHEN** the user pastes `a\nb` into an input in insert mode
- **THEN** the value contains `a b`

#### Scenario: Line-wise paste

- **WHEN** the user yanks the value with `yy` and presses `p`
- **THEN** the yanked text is inserted after the cursor on the same line

#### Scenario: Custom normal-mode keybind on a newline key

- **WHEN** an input is created with `keybinds: { 'ctrl+j': onNext }` and receives `ctrl+j` in normal mode
- **THEN** `onNext` is called and no newline is inserted
