# visual-text-objects Specification

## Purpose

Let users select bracketed or quoted text by its boundaries and operate on it with existing visual commands.

## Requirements

### Requirement: Characterwise text objects
In the main editor and both mini controls, characterwise visual mode SHALL accept `ib` and `ab` for brackets and `iq` and `aq` for quotes. Inside excludes both delimiters; around includes both, without adjacent whitespace. Success SHALL replace the selection using the active cursor as the search position and leave visual mode active with the cursor at the selection end, without editing text.

#### Scenario: Inside brackets from normal mode
- **WHEN** the cursor is on x in `fn(['x'])` and the user presses `vib`
- **THEN** the selection is `'x'` and pressing `d` produces `fn([])`

#### Scenario: Around quotes from an existing selection
- **WHEN** a visual selection starts on f and ends on x in `fn(['x'])` and the user presses `aq`
- **THEN** only `'x'` is selected and pressing `y` copies both quotes with the x

### Requirement: Enclosing pair priority
The editor SHALL prefer the innermost complete enclosing pair of the requested family, counting either delimiter as enclosed. Brackets include parentheses, square brackets and braces across logical lines, not angle brackets. Quotes include single quotes, double quotes and backticks paired on one logical line. A quote preceded by an odd run of backslashes SHALL NOT act as a delimiter.

#### Scenario: Closing delimiter in mixed nesting
- **WHEN** the cursor is on ] in `fn([x], {y})` and the user presses `vab`
- **THEN** the selection is `[x]`

#### Scenario: Multiline braces
- **WHEN** the cursor is on x in three lines containing `{a`, `x`, and `b}` and the user presses `vib`
- **THEN** the selection includes a, x and b with both intervening line breaks, but neither brace

#### Scenario: Escaped quotes
- **WHEN** the cursor is on a in `"a\"b"` and the user presses `viq`
- **THEN** the selection is `a\"b`

### Requirement: Forward lookup and unchanged selections
When no pair encloses the cursor, the editor SHALL choose the first complete pair of the requested family opening to the right on the same logical line. If no pair qualifies or the chosen inside span is empty, the command SHALL leave the cursor and existing visual selection unchanged without trying another pair.

#### Scenario: Select upcoming arguments
- **WHEN** the cursor is on f in `fn(a) + g(b)` and the user presses `vib`
- **THEN** only a is selected

#### Scenario: No match on this line
- **WHEN** the user presses `iq` with a visual selection on a line without quotes and a quoted value on the next line
- **THEN** the selection and cursor remain unchanged

#### Scenario: Empty pair
- **WHEN** the cursor is on the opening quote in `"" "next"` and the user presses `viq`
- **THEN** the initial single-character visual selection remains unchanged
- **AND** pressing `aq` selects both empty quotes
