# Spec Delta

## MODIFIED Requirements

### Requirement: Vim-keys editor keybinding actions
`keybinds` values SHALL accept a fixed set of vim-keys editor actions, currently `pi.vimKeys.altScreenMode`, `pi.vimKeys.toggleRexMode`, and `pi.vimKeys.rexPaste`, in addition to Pi app actions and `pi.vimKeys.event:<id>` external events. Other `pi.vimKeys.*` values without the `event:` prefix SHALL be rejected by config validation. Editor actions SHALL NOT be emitted as extension events.

#### Scenario: Editor action accepted
- **WHEN** the config sets `"keybinds": { "ctrl+w": "pi.vimKeys.altScreenMode" }`
- **THEN** config validation succeeds

#### Scenario: Rex-mode editor actions accepted
- **WHEN** the config sets `"keybinds": { "<leader>r": "pi.vimKeys.toggleRexMode", "<leader>p": "pi.vimKeys.rexPaste" }`
- **THEN** config validation succeeds and triggering either key does not emit an extension event

#### Scenario: External event unchanged
- **WHEN** the config sets `"keybinds": { "<leader>x": "pi.vimKeys.event:my-ext" }` and the user triggers it in normal mode
- **THEN** the `pi.vimKeys.event:my-ext` event is emitted as before

#### Scenario: Unknown editor action
- **WHEN** the config sets `"keybinds": { "ctrl+w": "pi.vimKeys.unknown" }`
- **THEN** config validation fails for that config layer with a schema error
