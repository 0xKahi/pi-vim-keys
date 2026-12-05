# Proposal

## Why

Users can bind Vim keys to editor actions, Pi app actions, and extension events, but not to slash commands registered by extensions. Opening something like Pi's MCP manager (`/mcp`) or a user extension's command requires typing it into the editor, which clobbers the draft and breaks the modal flow.

## What Changes

- Add a new `keybinds` target `pi.vimKeys.command:<name>` (optionally `pi.vimKeys.command:<name> <args>`), dispatched from normal mode like other targets (direct and `<leader>` keys).
- Triggering it runs the named **extension-registered** slash command (e.g. `/mcp`, or commands from user extensions) as if the user had invoked `/<name> <args>`.
- Before running, the name is checked against the extension commands registered at that moment. If no extension command with that name exists (including names that are only built-in TUI commands, prompt templates, or skills), an error notification is shown and nothing else happens: no message is sent to the model, no extension event is emitted, no fallback.
- Config validation rejects `pi.vimKeys.command:` with an empty command name.
- Built-in TUI commands (`/model`, `/tree`, `/settings`, ...), prompt templates, and skills are explicitly not supported targets.
- Not changed: the embeddable mini editor (`./mini`), which uses handler callbacks rather than string targets.

## Capabilities

### New Capabilities
- `command-keybind`: Binding Vim keys to extension-registered slash commands via `pi.vimKeys.command:<name>`, including existence checks and error handling.

### Modified Capabilities
- `alt-screen-mode`: The "Vim-keys editor keybinding actions" requirement currently rejects every `pi.vimKeys.*` value other than the fixed editor actions and `event:` targets; it changes to also accept the `pi.vimKeys.command:` prefix.

## Impact

- `src/schemas/keybind.schema.ts`: new command target schema added to `CombinedKeybindSchema`.
- `src/vim-modal-editor.ts`: new dispatch branch in action handling, ahead of the external-event fallback.
- `src/index.ts`: supplies the editor with a command runner backed by `pi.getCommands()`, `pi.sendUserMessage()`, and `ctx.ui.notify()`.
- `assets/config.schema.json`: regenerated via `bun run buildSchema`.
- Tests (`test/config-schema.test.ts`, editor dispatch tests), `docs/configuration.md`, `README.md`, and a changeset.
- No new dependencies; no breaking changes to existing targets.
