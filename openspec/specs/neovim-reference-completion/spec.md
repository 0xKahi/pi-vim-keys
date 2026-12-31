# neovim-reference-completion Specification

## Purpose

Let Neovim users complete Pi references and inspect their expansions before sending a note, without requiring a completion plugin.

## Requirements

### Requirement: Automatic prompt completion selection
The companion SHALL automatically offer Pi references through a supported active LSP completion frontend or the existing native menu, never both for the same prompt at once. Selection SHALL be local to that prompt.

#### Scenario: Active frontend
- **WHEN** blink.cmp is active for the prompt with its LSP source enabled and the provider starts successfully
- **THEN** typing a standalone `@` offers Pi references through blink.cmp without opening a second native popup

#### Scenario: Native fallback
- **WHEN** no supported frontend is active, its LSP source is disabled, or provider initialization fails
- **THEN** typing `@` still offers native suggestions with Tab cycling and Enter acceptance without confirming the note

#### Scenario: Reopen from another file
- **WHEN** a prompt closes and a new one opens from another file
- **THEN** the old provider cannot affect the new prompt or any ordinary editing buffer

### Requirement: Consistent reference insertion
Both paths SHALL offer matching standalone references from the same set and replace only the typed prefix with one literal reference. Acceptance SHALL NOT expand, append or submit the note.

#### Scenario: Complete after multibyte text
- **WHEN** the cursor follows `@bu` in `é (@bu)`
- **THEN** Pi offers only `@buffer` and `@buffers` and accepting the former leaves the editable text `é (@buffer)`

#### Scenario: Non-reference text
- **WHEN** the cursor follows `a@bu` or is immediately before the dot in `@this.org`
- **THEN** no Pi references are offered

### Requirement: On-demand expansion documentation
The LSP provider SHALL supply plain-text documentation for a requested reference using the prompt's captured source and normal expansion rules. Previews SHALL NOT copy source lines, send notes or determine the value used on confirmation.

#### Scenario: Selection and diagnostics
- **WHEN** documentation is requested for `@this` or `@diagnostics` from a visual selection
- **THEN** the preview shows the captured file and range or only diagnostics overlapping that range, respectively

#### Scenario: Fresh confirmation
- **WHEN** diagnostics change between preview and confirmation of `@diagnostics`
- **THEN** the confirmed note uses the updated diagnostics, not the preview

#### Scenario: Unavailable source
- **WHEN** the source cannot be resolved during preview
- **THEN** the item remains usable without expansion documentation and the draft stays editable
