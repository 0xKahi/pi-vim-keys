# Spec Delta

## MODIFIED Requirements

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
