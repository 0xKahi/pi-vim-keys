# Spec Delta

## ADDED Requirements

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
