# rex-mode Specification

## Purpose

Lets a user running Pi inside a Rex terminal, typically on a remote host, paste from their local Rex app's clipboard through Rex's pane paste instead of Pi's native clipboard access, with a visible footer status for the mode and pending pastes.

## Requirements

### Requirement: Rex terminal availability

Rex-mode SHALL be available only when Pi runs inside a Rex terminal, determined at session start from the Rex terminal environment and the presence of a usable `rex` command. When either is missing, rex-mode SHALL be unavailable for that session.

#### Scenario: Inside a Rex terminal

- **WHEN** a session starts in a terminal where Rex has set its terminal environment and the `rex` command can be found
- **THEN** rex-mode is available for that session

#### Scenario: Outside a Rex terminal

- **WHEN** a session starts in a terminal without the Rex terminal environment
- **THEN** rex-mode is unavailable for that session

#### Scenario: Rex environment without the rex command

- **WHEN** a session starts with the Rex terminal environment present but no `rex` command can be found
- **THEN** rex-mode is unavailable for that session

### Requirement: Rex-mode starts off each session

Rex-mode SHALL be off at the start of every session and SHALL NOT be persisted across sessions or restarts. Its state SHALL survive the editor being recreated within the same session.

#### Scenario: New session

- **WHEN** a user enabled rex-mode in a previous session and starts a new session
- **THEN** rex-mode is off

#### Scenario: Editor recreated mid-session

- **WHEN** rex-mode is on and the host recreates the editor component within the same session
- **THEN** rex-mode remains on

### Requirement: Toggle rex-mode

A key bound to `pi.vimKeys.toggleRexMode` and pressed in normal mode SHALL turn rex-mode on when it is off and off when it is on, provided rex-mode is available, and SHALL show an info notification stating the new state. The action SHALL NOT modify the buffer, cursor, or editor mode.

#### Scenario: Turning rex-mode on

- **WHEN** rex-mode is available and off, the config binds `"<leader>r": "pi.vimKeys.toggleRexMode"`, and the user triggers it in normal mode
- **THEN** rex-mode is on, an info notification says `rex-mode on`, and the buffer, cursor, and editor mode are unchanged

#### Scenario: Turning rex-mode off

- **WHEN** rex-mode is on and the user triggers `pi.vimKeys.toggleRexMode` in normal mode
- **THEN** rex-mode is off and an info notification says `rex-mode off`

#### Scenario: No default binding

- **WHEN** no `keybinds` entry maps to `pi.vimKeys.toggleRexMode`
- **THEN** no key toggles rex-mode

### Requirement: Toggling rex-mode when unavailable

When rex-mode is unavailable, triggering `pi.vimKeys.toggleRexMode` SHALL leave rex-mode off and SHALL show a warning notification stating that rex-mode is not available in the current terminal.

#### Scenario: Toggle outside Rex

- **WHEN** rex-mode is unavailable and the user triggers `pi.vimKeys.toggleRexMode`
- **THEN** rex-mode stays off, a warning notification says rex-mode is not available in this terminal, and the footer status is unchanged

### Requirement: Rex paste when rex-mode is on

When rex-mode is on and no Rex paste is pending, triggering `pi.vimKeys.rexPaste` in normal mode SHALL request a Rex pane paste for the user's Rex client, mark a Rex paste as pending, and show an info notification that the Rex paste started and that `esc` cancels it. The Rex client SHALL be selected as described in "Rex client selection".

#### Scenario: Requesting a Rex pane paste

- **WHEN** rex-mode is on, the config binds `"<leader>p": "pi.vimKeys.rexPaste"`, and the user triggers it in normal mode
- **THEN** a Rex pane paste is requested, a Rex paste is pending, and an info notification says the Rex paste started and `esc` cancels it

#### Scenario: Triggering while a paste is pending

- **WHEN** a Rex paste is already pending and the user triggers `pi.vimKeys.rexPaste` again
- **THEN** no additional Rex pane paste is requested and the pending paste is unaffected

### Requirement: Rex client selection

Each Rex paste request SHALL target a Rex client chosen at request time, in this order: the client named by `REX_CLIENT` when it is set; otherwise the current owner of Pi's terminal block as reported by Rex; otherwise Rex's default client selection. A failure to look up the block owner SHALL NOT fail the request by itself.

#### Scenario: REX_CLIENT is set

- **WHEN** `REX_CLIENT` is set to `shuffle-mac-m4` and the user requests a Rex paste
- **THEN** the Rex pane paste is requested from `shuffle-mac-m4` without looking up the block owner

#### Scenario: Several apps connected, block owned by the current app

- **WHEN** `REX_CLIENT` is not set, two Rex app clients are connected, and Pi's terminal block is owned by the client `shuffle-mac-m4`
- **THEN** the Rex pane paste is requested from `shuffle-mac-m4`

#### Scenario: Owner changes between pastes

- **WHEN** a Rex paste was requested from the block's owner and ownership of Pi's terminal block then moves to another client before the next request
- **THEN** the next Rex pane paste is requested from the new owner

#### Scenario: Owner lookup fails

- **WHEN** `REX_CLIENT` is not set and the block owner cannot be determined
- **THEN** the Rex pane paste is requested with Rex's default client selection

### Requirement: Rex paste falls back to native paste when rex-mode is off

When rex-mode is off or unavailable, triggering `pi.vimKeys.rexPaste` SHALL perform Pi's native clipboard paste, identical to `app.clipboard.pasteImage`, and SHALL NOT request a Rex pane paste.

#### Scenario: Fallback to native paste

- **WHEN** rex-mode is off and the user triggers `pi.vimKeys.rexPaste` in normal mode
- **THEN** Pi's native clipboard paste runs and no Rex pane paste is requested

### Requirement: Accept the pending Rex paste in normal mode

A Rex paste can only be requested from normal mode, and the editor stays in normal mode while it is pending. While a Rex paste is pending, the next bracketed paste received SHALL be inserted at the cursor using the editor's standard paste handling and SHALL complete the pending paste. The editor SHALL remain in normal mode.

#### Scenario: Paste arrives

- **WHEN** a Rex paste is pending and a bracketed paste containing `/tmp/image.png` arrives
- **THEN** `/tmp/image.png` is inserted at the cursor, the editor remains in normal mode, and no Rex paste is pending

#### Scenario: Undo after a Rex paste

- **WHEN** a pending Rex paste has been inserted and the user undoes
- **THEN** the buffer returns to its state before the paste was inserted

### Requirement: Input is locked while a Rex paste is pending

While a Rex paste is pending, the editor SHALL ignore all input other than a bracketed paste and `esc`. Ignored input SHALL NOT modify the buffer, cursor, or editor mode and SHALL NOT trigger keybindings. Pressing `esc` SHALL cancel the pending Rex paste and show an info notification that the Rex paste was cancelled.

#### Scenario: Typing while pending

- **WHEN** a Rex paste is pending and the user presses `x`, `i`, or a key bound in `keybinds`
- **THEN** the buffer, cursor, and editor mode are unchanged, no keybinding action runs, and the Rex paste is still pending

#### Scenario: Cancelling with esc

- **WHEN** a Rex paste is pending and the user presses `esc`
- **THEN** no Rex paste is pending, an info notification says the Rex paste was cancelled, and input is handled normally again

### Requirement: Paste handling outside a pending Rex paste is unchanged

When no Rex paste is pending, bracketed pastes SHALL be handled exactly as before this change: discarded in normal mode and handled by existing paste behavior in other modes. Rex-mode SHALL NOT change `app.clipboard.pasteImage`, `ctrl+v`, or insert-mode paste.

#### Scenario: Stray paste in normal mode

- **WHEN** rex-mode is on, no Rex paste is pending, the editor is in normal mode, and a bracketed paste arrives
- **THEN** the paste is discarded and the buffer is unchanged

#### Scenario: Native paste with rex-mode on

- **WHEN** rex-mode is on and the user triggers `app.clipboard.pasteImage` or presses `ctrl+v` in insert mode
- **THEN** Pi's native clipboard paste runs and no Rex pane paste is requested

### Requirement: Pending Rex paste termination

A pending Rex paste SHALL end when its paste arrives, when the user cancels it with `esc`, when the Rex paste request fails, or when a timeout elapses without a paste. Ending the pending paste for any reason SHALL unlock editor input. A failed request SHALL show an error notification with Rex's error message, without Rex's leading `Error:` prefix, and a timeout SHALL show a notification that the Rex paste timed out.

#### Scenario: Rex request fails

- **WHEN** a Rex paste is pending and the Rex paste request exits with `Error: client target default is ambiguous: multiple app clients are connected`
- **THEN** no Rex paste is pending and an error notification shows `client target default is ambiguous: multiple app clients are connected` without a repeated `Error:` prefix

#### Scenario: Timeout

- **WHEN** a Rex paste is pending and no bracketed paste arrives before the timeout elapses
- **THEN** no Rex paste is pending and a notification says the Rex paste timed out

#### Scenario: Late paste after termination

- **WHEN** a pending Rex paste ended by timeout or `esc` cancellation and the paste arrives afterwards while the editor is in normal mode
- **THEN** the paste is discarded

### Requirement: Rex-mode footer status

Rex-mode SHALL publish a single footer status entry of the form `<state icon> 🦖 rex-mode`, with the state icon colored per state, an uncolored `🦖`, and `rex-mode` in the accent color. When rex-mode is on, the state icon SHALL be `●` (U+25CF) in the accent color.

#### Scenario: Rex-mode on

- **WHEN** rex-mode is turned on
- **THEN** the footer status shows accent `●`, `🦖`, and accent `rex-mode`

#### Scenario: Rex-mode off without always-show

- **WHEN** `rexMode.alwaysShowStatus` is `false` and rex-mode is off or unavailable
- **THEN** no rex-mode footer status is shown

### Requirement: Rex-mode footer ordering and separation

In Pi’s key-sorted footer, the Rex entry SHALL follow ordinary extension statuses. It SHALL start with a dim `•` and a space only when the footer exposes a preceding status with non-whitespace text after terminal styling is removed. This leading separator SHALL be independent of the pending-paste separator.

#### Scenario: Another visible status appears

- **WHEN** another extension displays `Ready` before the enabled Rex status
- **THEN** the footer shows `Ready • ● 🦖 rex-mode` with a dim separator

#### Scenario: No visible predecessor can be detected

- **WHEN** the preceding statuses disappear, contain only whitespace or styling, or cannot be read
- **THEN** the Rex entry starts with its state icon without a leading separator

### Requirement: Pending Rex paste spinner

While a Rex paste is pending, the footer status SHALL append a dim `•` separator, then an animated spinner frame in the accent color, `pasting` in the muted color, and a dim `(esc to cancel)` hint. The spinner SHALL use Pi's working-indicator frames and interval, and SHALL stop when the pending paste ends.

#### Scenario: Spinner while pending

- **WHEN** a Rex paste becomes pending
- **THEN** the footer status shows the on status (`● 🦖 rex-mode`), a dim `•`, an accent spinner frame, muted `pasting`, and dim `(esc to cancel)`, with the frame advancing over time

#### Scenario: Spinner stops

- **WHEN** the pending Rex paste ends for any reason
- **THEN** the spinner, `pasting`, and the cancel hint are removed and the status shows only the on status

### Requirement: Always-show rex-mode status

The configuration SHALL accept `rexMode.alwaysShowStatus` as a boolean, defaulting to `false`. When `true`, the footer status SHALL also be shown while rex-mode is off, with the state icon `○` (U+25CB) in the dim color while rex-mode is off, and the Nerd Font disconnected icon (U+EAD0) in the error color while unavailable, each followed by `🦖` and accent `rex-mode`.

#### Scenario: Off with always-show

- **WHEN** `rexMode.alwaysShowStatus` is `true` and rex-mode is available but off
- **THEN** the footer status shows dim `○`, `🦖`, and accent `rex-mode`

#### Scenario: Unavailable with always-show

- **WHEN** `rexMode.alwaysShowStatus` is `true` and rex-mode is unavailable
- **THEN** the footer status shows U+EAD0 in the error color, `🦖`, and accent `rex-mode`

#### Scenario: Invalid option value

- **WHEN** a config layer sets `"rexMode": { "alwaysShowStatus": "yes" }`
- **THEN** config validation fails for that config layer with a schema error

### Requirement: Pending Rex paste subprocess cancellation

When a pending Rex paste ends by `esc` cancellation, timeout, toggle-off, or controller disposal, the extension SHALL abort any in-flight Rex CLI subprocess for that request and SHALL NOT launch `pane.paste` if an in-flight block-owner lookup settles after cancellation.

#### Scenario: Cancelled while owner lookup is in flight

- **WHEN** a Rex paste is requested, the user cancels with `esc` (or the controller is disposed) before block-owner lookup resolves, and the owner lookup subsequently settles
- **THEN** the owner lookup signal is aborted and `rex do pane.paste` is never launched

#### Scenario: Timeout aborts in-flight Rex paste subprocess

- **WHEN** a Rex paste is pending and the timeout elapses while the Rex CLI subprocess is still running
- **THEN** the subprocess is aborted via its signal, no Rex paste remains pending, and the timeout notification is shown
