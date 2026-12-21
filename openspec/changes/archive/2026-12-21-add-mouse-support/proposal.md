# Proposal

## Why

Pi's fullscreen editor can position the cursor, but dragging selects screen text rather than a Vim range. Users should be able to select with the mouse and immediately extend, yank, delete or change that selection with the keyboard.

## What Changes

- Preserve the editing mode on single click, moving the active end of an existing visual selection without replacing its anchor.
- Start a fresh character-wise selection on drag or double-click (word), and a line-wise selection on triple-click (logical line).
- Add `c` to change keyboard or mouse visual selections in all controls.
- Apply the same gestures to the main editor and both PiMiniVim controls when the host routes fullscreen mouse events.
- **BREAKING**: By default, left drags starting in editable text select for Vim instead of Pi's screen selection and possible copy-on-release. Set `"mouse": false` to retain native handling.

## Capabilities

### New Capabilities
- `vim-mouse`: Fullscreen editing gestures, selection semantics and the default-on opt-out.

### Modified Capabilities
- `mini-vim-editor`: Support forwarded gestures in multiline and single-row layouts.
- `mini-vim-config`: Include the mouse toggle in mini configuration and exported overrides.

## Impact

Affects the shared Vim engine, editor rendering and hit testing, mini control API, configuration schemas and loaders, generated JSON schema, tests and embedding documentation. Uses Pi's existing mouse events; no terminal mode changes or new dependencies. Keyboard-only hosts gain visual `c` without needing mouse forwarding. Transcript navigation remains unaffected.
