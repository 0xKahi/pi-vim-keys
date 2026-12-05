# Spec Delta

## MODIFIED Requirements

### Requirement: Vim-keys editor keybinding actions
`keybinds` values SHALL accept a fixed set of vim-keys editor actions, currently `pi.vimKeys.altScreenMode`, `pi.vimKeys.toggleRexMode`, and `pi.vimKeys.rexPaste`, in addition to Pi app actions, `pi.vimKeys.event:<id>` external events, and `pi.vimKeys.command:<name>` command targets. Other `pi.vimKeys.*` values without the `event:` or `command:` prefix SHALL be rejected by config validation. Editor actions and command targets SHALL NOT be emitted as extension events.

#### Scenario: Editor action accepted
- **WHEN** the config sets `"keybinds": { "ctrl+w": "pi.vimKeys.altScreenMode" }`
- **THEN** config validation succeeds

#### Scenario: Rex-mode editor actions accepted
- **WHEN** the config sets `"keybinds": { "<leader>r": "pi.vimKeys.toggleRexMode", "<leader>p": "pi.vimKeys.rexPaste" }`
- **THEN** config validation succeeds and triggering either key does not emit an extension event

#### Scenario: External event unchanged
- **WHEN** the config sets `"keybinds": { "<leader>x": "pi.vimKeys.event:my-ext" }` and the user triggers it in normal mode
- **THEN** the `pi.vimKeys.event:my-ext` event is emitted as before

#### Scenario: Command target accepted and not emitted
- **WHEN** the config sets `"keybinds": { "<leader>m": "pi.vimKeys.command:mcp" }` and the user triggers it in normal mode
- **THEN** config validation succeeds and no `pi.vimKeys.command:mcp` extension event is emitted

#### Scenario: Unknown editor action
- **WHEN** the config sets `"keybinds": { "ctrl+w": "pi.vimKeys.unknown" }`
- **THEN** config validation fails for that config layer with a schema error
