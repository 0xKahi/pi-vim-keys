# extension-config-loading Specification

## Purpose

Defines how the main `pi-vim-keys` extension loads, validates, and merges global and project configuration files at session start so partial overrides layer cleanly and invalid files never break editor installation.

## Requirements

### Requirement: Colors merge per mode across config layers

When the extension merges global and project configuration over default settings, each layer SHALL override only the mode colors it explicitly specifies and SHALL preserve colors from earlier layers for all unspecified modes.

#### Scenario: Project layer overrides a single mode color

- **WHEN** global config sets `colors.insert` to `#112233` and project config sets only `colors.normal` to `#445566`
- **THEN** the resolved config uses `#445566` for `normal`, keeps `#112233` for `insert`, and uses defaults for the remaining modes

#### Scenario: Global layer sets a single mode color without a project config

- **WHEN** global config sets only `colors.visual` to `#AABBCC` and no project config exists
- **THEN** the resolved config uses `#AABBCC` for `visual` and defaults for all other modes

### Requirement: Unreadable or malformed config files do not abort editor installation

If a global or project configuration file cannot be read or contains invalid JSON, the extension SHALL report a configuration error for that file path and SHALL still install the modal editor using the valid configuration layers retained so far.

#### Scenario: Malformed JSON in project config

- **WHEN** a session starts with invalid JSON in the project config file
- **THEN** the extension reports a configuration error referencing the project config path and still installs the modal editor

#### Scenario: Malformed JSON in global config

- **WHEN** a session starts with invalid JSON in the global config file
- **THEN** the extension reports a configuration error referencing the global config path and still installs the modal editor with default settings

### Requirement: Action keybinding maps stay synchronized with retained config

After loading configuration layers, the extension's active direct and leader keybinding maps SHALL always reflect the final retained configuration, even when a later layer fails validation or parsing.

#### Scenario: Valid global keybinds survive an invalid project config

- **WHEN** global config defines valid `keybinds` and project config fails schema validation or JSON parsing
- **THEN** the extension reports the project config error and the global `keybinds` remain active in the installed editor
