# Spec Delta

## MODIFIED Requirements

### Requirement: Submit key

The `tui.input.submit` keybinding SHALL submit the control in normal and insert modes and SHALL clear any pending key sequence before invoking `onSubmit`. Replace mode SHALL keep ignoring it, as the replace-mode capability specifies.

#### Scenario: Submit from normal mode

- **WHEN** a control with an `onSubmit` callback is in normal mode and the user presses the submit key
- **THEN** `onSubmit` is called with the control's text

#### Scenario: Submit clears an active pending chord in a retained control

- **WHEN** a control in normal mode has a pending `d` chord, the user presses the submit key, and the control stays open and later receives `d`
- **THEN** `onSubmit` is called, the pending `d` chord is cleared, and the subsequent `d` starts a fresh pending chord instead of executing `dd`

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

### Requirement: Terminal cursor shape handoff

When the hardware cursor is enabled, a focused mini control SHALL show its mode's cursor shape, SHALL restore the terminal's default shape when it loses focus or is disposed, and SHALL detach its focus handoff on disposal so later focus changes do not re-apply cursor shape.

#### Scenario: Modal closes in insert mode

- **WHEN** a focused control in insert mode is disposed
- **THEN** the terminal cursor shape is reset to the default

#### Scenario: Focus changes after disposal do not re-apply cursor shape

- **WHEN** a mini control is disposed and its `focused` flag is toggled afterwards
- **THEN** no cursor-shape escape sequence is written for the disposed control
