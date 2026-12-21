# mini-vim-config Specification

## Purpose

Defines how embeddable mini Vim controls resolve their configuration, so they follow the user's pi-vim-keys settings by default while letting host extensions override them.

## Requirements

### Requirement: Defaults without config files

When no pi-vim-keys config files exist and no overrides are given, mini controls SHALL use pi-vim-keys' default mode colors and default normal-mode remap.

#### Scenario: Fresh install

- **WHEN** neither a global nor a project pi-vim-keys config exists and the factory is created without overrides
- **THEN** the normal-mode remap is a single `escape` key and the mode colors equal pi-vim-keys' defaults

### Requirement: User config layers

Mini controls SHALL apply the global pi-vim-keys config (under Pi's agent directory) over the defaults, then the project config (under `.pi/extensions/pi-vim-keys/config.json` in the factory's working directory) over that.

#### Scenario: Global remap

- **WHEN** the global config sets the normal-mode remap to the sequence `kj` and no project config exists
- **THEN** mini controls leave insert mode on `kj`

#### Scenario: Project overrides global

- **WHEN** the global config sets the insert color to `#111111` and the project config sets it to `#222222`
- **THEN** mini controls use `#222222` for insert mode

### Requirement: Working directory for project config

The project config SHALL be looked up relative to the working directory passed to the factory, or the process working directory when none is passed.

#### Scenario: Explicit cwd

- **WHEN** the factory is created with `cwd` set to a project containing a pi-vim-keys project config
- **THEN** that project config is applied

### Requirement: Developer overrides take precedence

Config overrides passed to the factory SHALL apply over defaults, global config, and project config.

#### Scenario: Host-provided color

- **WHEN** the user config sets the normal color to `#111111` and the developer passes a normal color of `#333333`
- **THEN** mini controls use `#333333` for normal mode

### Requirement: Only Vim settings apply

Mini controls SHALL apply only `colors`, `normalModeRemap` and `mouse` (default true). Other config keys, including `keybinds` and `rexMode`, SHALL be ignored for mini controls even when present and valid.

#### Scenario: Keybinds present

- **WHEN** the user config contains valid `keybinds` and `rexMode` entries
- **THEN** mini controls resolve only colors, the normal-mode remap and the mouse setting from it, and no keybinding is active

#### Scenario: Factory restores mouse support
- **WHEN** project config sets `mouse` to false and the factory overrides it with true
- **THEN** both controls from that factory enable Vim mouse gestures

### Requirement: Colors merge per mode

Each config layer SHALL override only the mode colors it sets, keeping colors set by earlier layers for other modes.

#### Scenario: Partial color override

- **WHEN** the global config sets only the visual color and the developer overrides only the insert color
- **THEN** mini controls use the global visual color, the developer insert color, and default colors for other modes

### Requirement: Normal-mode remap replaced as a whole

A layer that sets `normalModeRemap` SHALL replace the earlier value entirely rather than merging its fields.

#### Scenario: Sequence replaced by single key

- **WHEN** the global config sets the remap to sequence `kj` and the developer overrides it with single key `escape`
- **THEN** mini controls leave insert mode on `escape`, and `kj` is not a remap

### Requirement: Invalid user config layer is skipped

If a global or project config file cannot be parsed or fails validation for the applied keys, that layer SHALL be skipped and the remaining layers still applied. The error SHALL be exposed to the host. The library SHALL NOT show a notification itself.

#### Scenario: Broken project config

- **WHEN** the project config contains invalid JSON and the global config is valid
- **THEN** mini controls use the global config, the factory exposes an error naming the project config path, and no notification is shown

### Requirement: Invalid developer overrides are rejected

Factory creation SHALL fail with a validation error when developer overrides do not satisfy the mini Vim config schema.

#### Scenario: Bad color

- **WHEN** the developer passes an insert color of `green`
- **THEN** factory creation throws an error describing the invalid color

### Requirement: Config resolved per factory

Config files SHALL be read when the factory is created, and every control created from that factory SHALL use that result. Changes to config files SHALL apply to factories created afterwards.

#### Scenario: Config edited between modal opens

- **WHEN** the user edits the insert color in their config after a modal's factory was created, then the modal is opened again with a new factory
- **THEN** the reopened modal's controls use the new color

### Requirement: Exported config schema

The `mini` entry point SHALL export a schema that validates mini Vim config overrides with the same rules pi-vim-keys applies to `colors`, `normalModeRemap` and the optional boolean `mouse`, so host extensions can embed these settings in their own config.

#### Scenario: Embedding in a host config

- **WHEN** a host extension validates `{ "colors": { "insert": "#00FF00" }, "normalModeRemap": { "type": "sequence", "firstKey": "k", "secondKey": "j" } }` with the exported schema
- **THEN** validation succeeds and the result can be passed to the factory as overrides

#### Scenario: Boolean override
- **WHEN** a host validates `{ "mouse": false }` and `{ "mouse": "false" }` separately
- **THEN** the boolean is accepted and the string is rejected
