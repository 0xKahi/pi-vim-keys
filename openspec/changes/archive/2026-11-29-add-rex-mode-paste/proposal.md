# Proposal

## Why

When Pi runs on a remote host inside a Rex terminal, Pi's native image paste (`app.clipboard.pasteImage`) reads the clipboard of the machine Pi runs on, which has no access to the user's local clipboard. Rex already solves this with its client-side `pane.paste` action (the Rex app reads its clipboard, uploads images to the server, and types the resulting path), but vim-keys users have no way to trigger it from the modal editor, and the result would be discarded in normal mode anyway.

## What Changes

- Add a session-scoped **rex-mode** toggle that is off at every session start and can only be enabled when Pi is running inside a Rex terminal.
- Add two vim-keys editor keybinding actions (no default bindings):
  - `pi.vimKeys.toggleRexMode`: toggles rex-mode; shows a warning notification and does nothing when Pi is not in a Rex terminal.
  - `pi.vimKeys.rexPaste`: when rex-mode is on, requests a Rex pane paste (`rex do pane.paste`); when rex-mode is off, falls back to Pi's native paste (`onPasteImage`).
- While a Rex pane paste is pending, lock editor input: accept the next bracketed paste in normal mode and insert it at the cursor, let `esc` cancel the paste, and ignore every other key. Outside a pending Rex paste, existing per-mode paste handling is unchanged.
- Target the Rex app the user is working from: `REX_CLIENT` when set, otherwise the current owner of Pi's terminal block (`rex block inspect`), otherwise Rex's default client.
- Notify the user when a Rex paste starts (including that `esc` cancels it) and when it is cancelled.
- End a pending Rex paste when the paste arrives, on `esc`, when the `rex` command fails, or on timeout, notifying the user on failure or timeout.
- Notify the user when rex-mode is toggled on or off.
- Show a rex-mode footer status via `ctx.ui.setStatus` as `<state icon> 🦖 rex-mode` (`●` on, `○` off, Nerd Font U+EAD0 unavailable) and a Pi-style animated spinner with `pasting (esc to cancel)` while a Rex paste is pending.
- Add a `rexMode.alwaysShowStatus` config option (default `false`) that keeps the status visible while rex-mode is off or unavailable.
- Existing paste paths are untouched: `app.clipboard.pasteImage`, `ctrl+v`, and insert-mode paste behave exactly as before regardless of rex-mode.

## Capabilities

### New Capabilities
- `rex-mode`: Session-scoped rex-mode toggle, Rex terminal availability detection, the Rex pane paste action and its pending-paste lifecycle, and the rex-mode footer status with its configuration.

### Modified Capabilities
- `alt-screen-mode`: The "Vim-keys editor keybinding actions" requirement currently fixes the editor action set to only `pi.vimKeys.altScreenMode`; it changes to also accept `pi.vimKeys.toggleRexMode` and `pi.vimKeys.rexPaste`.

## Impact

- `src/schemas/keybind.schema.ts`: two new entries in `VIM_KEYS_EDITOR_KEYBINDINGS`.
- `src/schemas/config.schema.ts`: new `rexMode.alwaysShowStatus` option; regenerated `assets/config.schema.json` via `bun run buildSchema`.
- `src/config-loader.ts`: getter for the new option.
- `src/index.ts`: per-session rex-mode state wired to `ctx.ui.setStatus` / `ctx.ui.notify` and passed to the editor factory.
- `src/vim-modal-editor.ts`: dispatch for the two new actions and a pending-paste input lock in `handleInput`.
- New `src/rex-mode/` module: a session controller (state, spinner timer, timeout) and a static `RexUtil` class (availability detection, `rex` process spawning, footer status rendering).
- Runtime dependency on the external `rex` CLI (only when rex-mode is used); requires a Nerd Font only for the unavailable status icon.
- Docs: `README.md`, `docs/configuration.md`.
