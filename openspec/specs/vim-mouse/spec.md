# vim-mouse Specification

## Purpose

Let users create and adjust Vim selections with a mouse in fullscreen editors, then continue editing with the keyboard.

## Requirements

### Requirement: Mouse routing and opt-out
The main editor and mini controls SHALL enable Vim mouse gestures by default for left-button interactions starting in editable content in fullscreen. The boolean setting `mouse` SHALL follow normal configuration precedence. When false, controls SHALL retain their pre-change mouse handling.

#### Scenario: Default capture
- **WHEN** a user drags across editor text without configuring mouse support
- **THEN** Vim selects text without triggering screen selection or copy-on-release

#### Scenario: Project opt-out
- **WHEN** global config enables mouse support and project config sets `mouse` to false
- **THEN** native clicks and screen selection remain available as before without Vim gesture interception

#### Scenario: Unrelated input
- **WHEN** a user clicks an autocomplete item, scrolls the transcript, or uses regular terminal mode
- **THEN** Vim mouse handling does not intercept that interaction

### Requirement: Mode-preserving single click
A single left click SHALL move the cursor to the corresponding buffer position in normal, insert, replace, visual or visual-line mode without switching modes. Visual modes SHALL retain their anchor and update the active end.

#### Scenario: Click on wrapped text
- **WHEN** the user clicks a character on a visible continuation row in normal, insert or replace mode
- **THEN** the cursor moves to that character in the same mode without editing text

#### Scenario: Cross the anchor
- **WHEN** the user clicks before the anchor of a forward visual or visual-line selection
- **THEN** the selection runs from the original anchor back to the clicked character or logical line in the original mode

### Requirement: Drag creates a visual range
A left drag SHALL start a new character-wise visual selection anchored at the press position, update it as the pointer moves and keep it active on release.

#### Scenario: Reverse drag replaces a selection
- **WHEN** the user starts in visual-line mode and drags from the last to the first character of a word
- **THEN** the entire word is selected in visual mode with the cursor at its first character
- **AND** pressing `d` deletes just that word

### Requirement: Change a visual selection
All controls SHALL support `c` on keyboard and mouse visual selections, saving the range to the register and entering insert mode at its start.

#### Scenario: Change selected lines
- **WHEN** the user presses `c` on a visual-line selection
- **THEN** the selected lines become one empty replacement line and the cursor is at its start in insert mode

### Requirement: Word and line clicks
A double left click SHALL select the clicked word in visual mode using Vim small-word boundaries. A triple left click SHALL select the entire logical line in visual-line mode. Both SHALL replace any prior selection and support the same keyboard operations as keyboard-created ranges.

#### Scenario: Select a word
- **WHEN** the user double-clicks inside `beta` in `alpha beta!`
- **THEN** only `beta` is selected, and keyboard motions can extend that selection

#### Scenario: Third click on wrapped text
- **WHEN** the third click lands on a wrapped row of a multi-row logical line
- **THEN** the visual-line selection covers all rows of that line and no other line
