# command-keybind Specification

## Purpose

Lets users bind Vim keys to slash commands registered by Pi extensions (such as `/mcp`), so those commands can be run from normal mode without typing them into the editor.

## Requirements

### Requirement: Command keybind target
`keybinds` values SHALL accept targets of the form `pi.vimKeys.command:<name>` and `pi.vimKeys.command:<name> <args>`, where `<name>` is a non-empty command name without the leading `/`. Config validation SHALL reject a command target whose name is empty.

#### Scenario: Command target accepted
- **WHEN** the config sets `"keybinds": { "<leader>m": "pi.vimKeys.command:mcp" }`
- **THEN** config validation succeeds

#### Scenario: Command target with arguments accepted
- **WHEN** the config sets `"keybinds": { "<leader>l": "pi.vimKeys.command:mcp login" }`
- **THEN** config validation succeeds

#### Scenario: Empty command name rejected
- **WHEN** the config sets `"keybinds": { "<leader>m": "pi.vimKeys.command:" }`
- **THEN** config validation fails for that config layer with a schema error

### Requirement: Run extension command from normal mode
When a key bound to `pi.vimKeys.command:<name>` is triggered in normal mode and an extension-registered command named `<name>` exists, the system SHALL invoke that command as if the user had submitted `/<name>`, passing any configured arguments. The editor buffer, cursor, and mode SHALL NOT change, and no extension event SHALL be emitted.

#### Scenario: Open MCP manager
- **WHEN** the config binds `"<leader>m": "pi.vimKeys.command:mcp"`, Pi's `mcp` extension command is registered, the editor holds a draft, and the user presses the leader key then `m` in normal mode
- **THEN** the `/mcp` command runs, the draft text and cursor are unchanged, and the editor stays in normal mode

#### Scenario: Arguments passed through
- **WHEN** the config binds `"<leader>l": "pi.vimKeys.command:mcp login"` and the user triggers it in normal mode
- **THEN** the `mcp` command runs with the argument string `login`

#### Scenario: User extension command
- **WHEN** a user extension registers a command `deploy`, the config binds `"ctrl+e": "pi.vimKeys.command:deploy"`, and the user presses `ctrl+e` in normal mode
- **THEN** the `deploy` command runs

#### Scenario: Not dispatched outside normal mode
- **WHEN** the editor is in insert mode and the user presses a key bound to a command target
- **THEN** the command does not run

### Requirement: Missing command reports an error without fallback
When a command target is triggered and no extension-registered command with that name exists at that moment, the system SHALL show an error notification naming the command and SHALL do nothing else: no message SHALL be sent to the model, no extension event SHALL be emitted, and the editor buffer, cursor, and mode SHALL NOT change.

#### Scenario: Unknown command
- **WHEN** the config binds `"<leader>x": "pi.vimKeys.command:nope"`, no command `nope` is registered, and the user triggers it in normal mode
- **THEN** an error notification mentions `/nope`, no agent turn starts, and no extension event is emitted

#### Scenario: Built-in TUI command is not a target
- **WHEN** the config binds `"<leader>t": "pi.vimKeys.command:tree"` and the user triggers it in normal mode
- **THEN** the session tree selector does not open, an error notification is shown, and no agent turn starts

#### Scenario: Prompt template or skill is not a target
- **WHEN** a prompt template named `review` exists but no extension command named `review`, the config binds `"<leader>r": "pi.vimKeys.command:review"`, and the user triggers it in normal mode
- **THEN** an error notification is shown and no agent turn starts

#### Scenario: Existence checked at trigger time
- **WHEN** an extension registers command `late` after the config is loaded, and the user then triggers a key bound to `pi.vimKeys.command:late`
- **THEN** the `late` command runs
