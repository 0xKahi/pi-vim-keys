# Spec Delta

## MODIFIED Requirements

### Requirement: Only Vim settings apply

Mini controls SHALL apply only `colors`, `normalModeRemap` and `mouse` (default true). Other config keys, including `keybinds` and `rexMode`, SHALL be ignored for mini controls even when present and valid.

#### Scenario: Keybinds present

- **WHEN** the user config contains valid `keybinds` and `rexMode` entries
- **THEN** mini controls resolve only colors, the normal-mode remap and the mouse setting from it, and no keybinding is active

#### Scenario: Factory restores mouse support
- **WHEN** project config sets `mouse` to false and the factory overrides it with true
- **THEN** both controls from that factory enable Vim mouse gestures

### Requirement: Exported config schema

The `mini` entry point SHALL export a schema that validates mini Vim config overrides with the same rules pi-vim-keys applies to `colors`, `normalModeRemap` and the optional boolean `mouse`, so host extensions can embed these settings in their own config.

#### Scenario: Embedding in a host config

- **WHEN** a host extension validates `{ "colors": { "insert": "#00FF00" }, "normalModeRemap": { "type": "sequence", "firstKey": "k", "secondKey": "j" } }` with the exported schema
- **THEN** validation succeeds and the result can be passed to the factory as overrides

#### Scenario: Boolean override
- **WHEN** a host validates `{ "mouse": false }` and `{ "mouse": "false" }` separately
- **THEN** the boolean is accepted and the string is rejected
