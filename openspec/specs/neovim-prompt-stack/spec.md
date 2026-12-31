# neovim-prompt-stack Specification

## Purpose

Let users append location-based notes from Neovim directly to one paired Pi draft without sending a message.

## Requirements

### Requirement: On-demand Rex pairing
Either editor SHALL open the other in an adjacent Rex pane in the initiating working directory and pair exclusively with that instance. Repeating an explicit open action SHALL focus the live partner instead of launching another process.

#### Scenario: Start from Pi
- **WHEN** a configured normal-mode binding triggers `pi.vimKeys.nvimOpen` without a partner
- **THEN** Pi opens and pairs with Neovim even if Rex clipboard mode is off

#### Scenario: Start from Neovim
- **WHEN** an unpaired Neovim user invokes the open-Pi action
- **THEN** a new interactive Pi pane opens and pairs with that Neovim instance

#### Scenario: Same project, different pairs
- **WHEN** two pairs share a directory and the first Neovim user opens Pi again and confirms a note
- **THEN** only the first Pi pane is focused and only its draft changes

#### Scenario: Launch unavailable
- **WHEN** Rex is unavailable or the partner fails to connect
- **THEN** the initiator reports the failure without selecting an unrelated instance or changing any draft

### Requirement: Lightweight lifecycle
The integration SHALL operate without polling, background discovery or a persistent daemon. Delivery SHALL target only the current main editor of the paired session.

#### Scenario: Ordinary startup
- **WHEN** neither side initiates pairing or receives a pairing invitation
- **THEN** no integration listener, recurring timer or companion process starts

#### Scenario: Editor replacement
- **WHEN** Pi recreates its editor within the paired session and a prompt arrives
- **THEN** only the replacement editor receives the prompt

#### Scenario: Partner closes
- **WHEN** Neovim disconnects after successful delivery
- **THEN** the draft remains editable in Pi and the next explicit open can create a new pair

#### Scenario: Session ends
- **WHEN** the Pi session ends during delivery
- **THEN** the connection closes and no outstanding request transfers to another session

### Requirement: Compose from Neovim
Neovim SHALL expose a toggleable cursor-relative Snacks input with optional editable initial text, reference completion and highlighting. Opening input SHALL keep focus in Neovim and start Pi if necessary.

#### Scenario: First input
- **WHEN** the user invokes input without a pair
- **THEN** the prompt opens immediately and Pi launches on the right without stealing focus

#### Scenario: Confirm during launch
- **WHEN** the user confirms a prompt before pairing completes
- **THEN** delivery waits for that pairing attempt only, without starting another pane or sending to an unverified partner

#### Scenario: Visual prefill
- **WHEN** the user opens input with `@this ` from a selection and no recovered text
- **THEN** the input contains that editable text and retains the original selection as its source

#### Scenario: Reference assistance
- **WHEN** the user types a standalone `@` prefix
- **THEN** matching supported references are suggested and complete standalone references are highlighted

#### Scenario: Cancel
- **WHEN** the user toggles the input closed, presses Escape or confirms only whitespace
- **THEN** no edit or agent action occurs

### Requirement: Location-only context
Neovim SHALL expand only standalone `@this`, `@buffer`, `@buffers` and `@diagnostics` against the source context of the input. It SHALL NOT include source contents, save buffers or interpret other tokens as commands.

#### Scenario: Cursor or selection
- **WHEN** the user confirms `Explain @this` from line 8 or a visual range spanning lines 8 through 12
- **THEN** the note identifies the source file with one-based line 8 or inclusive range 8-12 respectively, not the input window

#### Scenario: Paths only
- **WHEN** a note contains `@buffer`, `@buffers` and `@line`
- **THEN** the first expands to the current file path, the second lists distinct listed file paths excluding unnamed and special buffers, and `@line` stays literal

#### Scenario: Diagnostic scope
- **WHEN** a note includes `@diagnostics`
- **THEN** it includes locations and messages for diagnostics overlapping the original visual range or, without a selection, the entire source buffer

#### Scenario: Missing file location
- **WHEN** a requested current file location cannot be resolved
- **THEN** Neovim explains why and retains the input without appending a partial prompt

### Requirement: Direct draft append
Each confirmed nonblank prompt SHALL append to the end of the paired Pi draft in confirmation order. Pi SHALL NOT maintain a separate prompt stack, show a pending count, require a paste action, submit a message or queue agent work. The only Pi integration binding SHALL be the opt-in built-in editor action `pi.vimKeys.nvimOpen`, with no default binding and no internal event-bus listener.

#### Scenario: Empty draft
- **WHEN** the first prompt is `A` and the draft is empty
- **THEN** the editable draft is exactly `A` with no leading newline

#### Scenario: Existing draft
- **WHEN** the draft is `Review` and the user confirms `A` then `B`
- **THEN** the draft becomes `Review\nA` then `Review\nA\nB` without any action in Pi

#### Scenario: Existing newline and multiline references
- **WHEN** the draft ends in `Review\n` and the resolved prompt is `a.lua\nb.lua`
- **THEN** the resulting draft ends in `Review\na.lua\nb.lua` with no extra blank separator

### Requirement: Preserve editing state
Each append SHALL be one independent undoable edit preserving cursor, mode, focus and existing paste contents. Active generation alone SHALL NOT prevent editing the available draft.

#### Scenario: Arrival during generation
- **WHEN** Pi is generating a response and a prompt arrives while the user is editing a draft
- **THEN** the prompt appears at draft end without moving the cursor, changing mode or focus, interrupting generation or scheduling a follow-up

#### Scenario: Undo and redo
- **WHEN** two prompts arrive after a large paste and the user undoes once
- **THEN** only the second append and its added separator disappear, the original paste still expands correctly, and redo restores the second append

### Requirement: Delivery outcome
Pi SHALL acknowledge success only after insertion. Neovim SHALL report delivery failures and retain original input for manual recovery without automatic replay or redirection.

#### Scenario: Editor unavailable or locked
- **WHEN** there is no active main editor, a Rex clipboard paste is pending or insertion fails
- **THEN** Pi rejects the request without changing the draft or history and Neovim restores the original text on reopening input

#### Scenario: Startup fails
- **WHEN** a confirmed prompt is waiting for pairing and launch fails
- **THEN** Neovim reports the failure and offers the unsent text ahead of any new prefill on the next input

#### Scenario: Acknowledgement lost
- **WHEN** the connection fails after sending but before confirmation
- **THEN** Neovim warns that delivery is uncertain and tells the user to check the Pi draft before manually retrying
