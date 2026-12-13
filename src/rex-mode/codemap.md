# src/rex-mode/

## Responsibility

Owns session-scoped Rex-mode state and enables clipboard paste from the Rex client when Pi runs inside a Rex terminal. Keeps environment checks, CLI invocation, and footer status separate from the modal editor.

## Design

- `rex-mode-controller.ts` exposes `createRexModeController` and `RexModeController`. The controller starts off and manages availability, toggling, pending requests, and timers. UI callbacks, CLI execution, and timers can be injected for tests.
- `rex.util.ts` exposes `RexUtil`: it checks `REX_BLOCK` and finds an executable `rex` in `REX_BIN_DIR` or on `PATH`, and renders the footer status with the current Pi theme. `resolveBlockOwner` runs `rex block inspect "$REX_BLOCK" --json` and reads `block.owner`; `runPaste` runs `rex do pane.paste`, adding `-C <client>` before `pane.paste` when given a client. Both commands inherit the environment and run without a shell. The class also defines the status key and Pi-style spinner frames and timing. On editor render, `syncStatusSeparator` checks Pi or pi-qol footer data and republishes only when the need for a leading dim `•` changes. The separator appears only after a detectable nonblank status. The status is `<icon> 🦖 rex-mode`: accent `●` for on, dim `○` for off, and error-colored U+EAD0 for unavailable. The dinosaur is uncolored, the label is accent, and only the unavailable icon needs a Nerd Font. `rexMode.alwaysShowStatus` controls whether off and unavailable states are visible.

## Flow

1. `src/index.ts` creates one controller per session and passes it to each editor created during that session. A replacement session or shutdown disposes the old controller, clearing timers and status.
2. `pi.vimKeys.toggleRexMode` toggles the controller if available and notifies `rex-mode on` or `rex-mode off` (`info`); it only warns when unavailable. `pi.vimKeys.rexPaste` requests a pane paste when enabled or calls Pi's native clipboard handler otherwise.
3. A request starts a 30-second timeout, shows the spinner and `pasting (esc to cancel)` with a dim cancel hint, and notifies `Rex paste started (esc to cancel)` (`info`). For each request, `REX_CLIENT` (label or ID) overrides the lookup and is read by Rex directly. Otherwise, the controller targets the current pane owner so pastes follow the user between machines. If lookup fails, it omits `-C` and uses Rex’s default selection. A zero paste exit leaves the request pending; failure clears it and reports Rex’s error (for example, an ambiguous client) without duplicating the `Error:` prefix.
4. While pending, `VimModalEditor.handleInput` locks normal-mode input. A bracketed paste completes the request and goes to the base editor without switching modes; `esc` calls `cancelPaste()` and notifies `Rex paste cancelled` (`info`). All other input is ignored. Timeout clears the request with a warning. Ending the request unlocks input.

## Integration

- `index.ts` supplies `process.env`, `ctx.ui.setStatus`, `ctx.ui.notify`, the live theme, and `ConfigLoader.getRexModeConfig()`.
- `vim-modal-editor.ts` owns input routing and delegates pending paste insertion and undo to Pi's existing editor handling. Outside the input lock, native clipboard bindings are independent of rex-mode.
- The external Rex CLI delivers paste content through the terminal; the controller does not read the clipboard or receive paste content directly.
