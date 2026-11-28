# Tasks

## 1. Config and keybinding schema

- [x] 1.1 Add `pi.vimKeys.toggleRexMode` and `pi.vimKeys.rexPaste` to `VIM_KEYS_EDITOR_KEYBINDINGS` in `src/schemas/keybind.schema.ts`; extend `test/config-schema.test.ts` so both validate, `pi.vimKeys.unknown` still fails, and verify with `bun test test/config-schema.test.ts`
- [x] 1.2 Add `rexMode.alwaysShowStatus` (boolean, default `false`) to `PiVimKeysConfigSchema` and its optional counterpart to the partial schema in `src/schemas/config.schema.ts`; add schema tests for the default, `true`, and the invalid `"yes"` value, and verify with `bun test test/config-schema.test.ts`
- [x] 1.3 Expose `getRexModeConfig()` from `src/config-loader.ts` with global/project layering like other options; add a case to `test/config-loader.test.ts` and verify with `bun test test/config-loader.test.ts`
- [x] 1.4 Regenerate `assets/config.schema.json` with `bun run buildSchema` and verify the diff contains the two new keybind values and the `rexMode` object
- [x] 1.5 Document the two actions and `rexMode.alwaysShowStatus` in `docs/configuration.md` and `README.md` (including the Nerd Font requirement and the `REX_CLIENT` hint for multiple clients); verify the documented JSON examples validate against `assets/config.schema.json`

## 2. Rex-mode status rendering

- [x] 2.1 (since merged into `RexUtil`, see 6.1) Create `src/rex-mode/rex-status.ts` with the spinner constants (Pi's braille frames, 80 ms) and a pure `renderRexStatus(state, theme)` implementing the table in design Decision 6; add `test/rex-status.test.ts` covering on, on+pending, off with/without always-show, and unavailable with/without always-show, and verify with `bun test test/rex-status.test.ts`

## 3. Rex-mode controller

- [x] 3.1 (since merged into `RexUtil`, see 6.1) Create `src/rex-mode/rex-availability.ts` that resolves availability and the `rex` binary from injected env and filesystem checks (`REX_BLOCK`, `REX_BIN_DIR/rex`, then `PATH`); add `test/rex-availability.test.ts` for in-Rex, no-`REX_BLOCK`, and missing-binary cases and verify with `bun test test/rex-availability.test.ts`
- [x] 3.2 Create `src/rex-mode/rex-mode-controller.ts` with injected `setStatus`, `notify`, `getTheme`, `runRex`, timers, and config; implement `toggle`, `isEnabled`, `isPending`, `requestPaste`, `completePaste`, and `dispose`, publishing the initial status on construction; add `test/rex-mode-controller.test.ts` with fake timers and a fake `runRex`, verifying with `bun test test/rex-mode-controller.test.ts`:
  - toggle on/off updates status; toggle while unavailable warns and leaves status unchanged
  - `requestPaste` spawns once, ignores repeats while pending, and advances spinner frames
  - pending ends on `completePaste`, on `runRex` failure (error notify with stderr), on 30 s timeout (warning notify), and on toggle-off (silent)
  - a zero-exit `runRex` keeps the paste pending
  - `dispose` clears timers and the status
- [x] 3.3 Implement the production `runRex` using `execFile(rexBinary, ['do', 'pane.paste'])` with inherited env and no shell, resolving with exit status and trimmed stderr; verify with `bun run type-check`

## 4. Editor and extension wiring

- [x] 4.1 In `src/index.ts`, construct a `RexModeController` per `session_start` (with `ctx.ui.setStatus`, `ctx.ui.notify`, `ctx.ui.theme`, `process.env`, and config), pass it to every `VimModalEditor`, and dispose it on `session_shutdown`; verify with `bun run type-check`
- [x] 4.2 In `VimModalEditor.handleActionCommands`, dispatch `pi.vimKeys.toggleRexMode` to `controller.toggle()` and `pi.vimKeys.rexPaste` to `controller.requestPaste()` when enabled, otherwise `this.onPasteImage?.()`, without emitting events; add `test/rex-mode.test.ts` cases for both actions, the native-paste fallback when off, and no event emission, and verify with `bun test test/rex-mode.test.ts`
- [x] 4.3 (superseded by the input lock in 6.3) At the top of `VimModalEditor.handleInput`, when the controller is pending and input starts with `\x1b[200~`, call `completePaste()` and forward to `super.handleInput`, clamping the normal-mode cursor if needed; add `test/rex-mode.test.ts` cases for a pending paste in normal and insert mode (text inserted, mode unchanged, pending cleared), undo after the paste, a stray normal-mode paste when not pending (discarded), and a late paste after timeout (discarded); verify with `bun test test/rex-mode.test.ts`
- [x] 4.4 Confirm `app.clipboard.pasteImage` and insert-mode `ctrl+v` are unaffected with rex-mode on by adding a regression case to `test/rex-mode.test.ts`, and verify with `bun test test/rex-mode.test.ts`
- [x] 4.5 Update `codemap.md`, `src/codemap.md`, and `src/schemas/codemap.md` (and add `src/rex-mode/codemap.md`) to describe the rex-mode module and new actions; verify the new module appears in the root directory map

## 5. Integration checks

- [x] 5.1 Run `bun test`, `bun run type-check`, and `bun run lint` and verify all pass
- [x] 5.2 Manually verify in a remote Rex terminal with one connected app: bind both actions, toggle on (footer shows the accent on icon and `rex-mode`), copy an image locally, trigger `rexPaste` from normal mode (start notification, spinner with `pasting (esc to cancel)`, then a remote path is inserted and the mode is unchanged); trigger it again with Pi's pane unfocused in Rex and verify typing is ignored and `esc` cancels with a notification; then verify toggling outside Rex shows the warning, and `alwaysShowStatus: true` shows the off and disconnected icons

## 6. Revision: RexUtil and pending-paste input lock

- [x] 6.1 Merge availability detection, status rendering, and `rex` spawning into the static `RexUtil` class in `src/rex-mode/rex.util.ts` (replacing `rex-availability.ts`, `rex-status.ts`, and `run-rex.ts`), with tests merged into `test/rex-util.test.ts`; verify with `bun test`
- [x] 6.2 In `RexUtil.renderStatus`, append ` ` + `dim('(esc to cancel)')` to the pending status; update `test/rex-util.test.ts` and verify with `bun test test/rex-util.test.ts`
- [x] 6.3 In `RexModeController`, widen `notify` to accept `'info'`, notify `Rex paste started (esc to cancel)` (`info`) when `requestPaste` starts a paste, and add `cancelPaste()` that ends pending and notifies `Rex paste cancelled` (`info`), no-op when not pending; update `test/rex-mode-controller.test.ts` and verify with `bun test test/rex-mode-controller.test.ts`
- [x] 6.4 Replace the pending-paste interception in `VimModalEditor.handleInput` with the normal-mode input lock from design Decision 4 (bracketed paste completes and inserts with cursor clamp, `esc` calls `cancelPaste()`, all other input ignored); in `test/rex-mode.test.ts`, remove the insert-mode and alt-screen pending-paste cases and add cases for ignored typing (`x`, `i`, a bound leader key) while pending, `esc` cancel with notification, and a late paste after cancel being discarded; verify with `bun test test/rex-mode.test.ts`
- [x] 6.5 Update `README.md`, `docs/configuration.md`, `src/rex-mode/codemap.md`, and `src/codemap.md` for the input lock, `esc` cancel, start/cancel notifications, and the footer hint; then run `bun test`, `bun run type-check`, and `bun run lint` and verify all pass

## 7. Revision: Rex client selection by block ownership

- [x] 7.1 Add `RexUtil.resolveBlockOwner(rexBinary, env)` running `rex block inspect <REX_BLOCK> --json` without a shell (5 s timeout) and returning `block.owner` or `undefined` on any failure; add an optional `client` parameter to `RexUtil.runPaste` that inserts `-C <client>` before `pane.paste`; strip Rex's leading `Error: ` prefix from stderr; cover the argument building, owner parsing, and prefix stripping in `test/rex-util.test.ts` (inject or mock `execFile`) and verify with `bun test test/rex-util.test.ts`
- [x] 7.2 In `createRexModeController`, make the production `runRex` resolve the client per request (`REX_CLIENT` set → no lookup and no `-C`; otherwise the block owner; otherwise no `-C`); add tests for the three branches and verify with `bun test test/rex-mode-controller.test.ts`
- [x] 7.3 Update `README.md`, `docs/configuration.md`, and `src/rex-mode/codemap.md` to describe automatic client selection by block ownership with `REX_CLIENT` as an override; run `bun test`, `bun run type-check`, and `bun run lint` and verify all pass

## 8. Revision: status icons and toggle notifications

- [x] 8.1 Align tests with the user's updated `RexUtil.renderStatus` format (`accent('●')` on, `dim('○')` off, `error(U+EAD0)` unavailable, each followed by an uncolored `🦖` and accent `rex-mode`) in `test/rex-util.test.ts` and any other failing rex tests; verify with `bun test`
- [x] 8.2 In `RexModeController.toggle`, notify `rex-mode on` / `rex-mode off` (`info`) on every state change (unavailable path unchanged); add controller and editor test assertions and verify with `bun test test/rex-mode-controller.test.ts test/rex-mode.test.ts`
- [x] 8.3 Update `README.md`, `docs/configuration.md`, and `src/rex-mode/codemap.md` for the new status format, the reduced Nerd Font requirement (unavailable icon only), and toggle notifications; run `bun test`, `bun run type-check`, and `bun run lint` and verify all pass
