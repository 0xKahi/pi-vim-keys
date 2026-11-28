# Design

## Context

See `proposal.md` for motivation and `specs/rex-mode/spec.md` for the behavior contract.

Relevant current state:

- `src/index.ts` creates a `ConfigLoader` per `session_start` and installs a `VimModalEditor` factory. The host may call the factory more than once per session, so per-session state must not live only on the editor instance.
- `VimModalEditor.handleActionCommands` (`src/vim-modal-editor.ts`) dispatches keybind targets: `VimKeysEditorKeybindSchema` first (today only `pi.vimKeys.altScreenMode`), then app actions (`app.clipboard.pasteImage` calls `this.onPasteImage`), then external events. Keybinds are only reachable from normal mode.
- `VimModalEditor.handleInput` routes all input by mode. `handleNormalMode` never forwards an unmatched bracketed paste to `super.handleInput`, so pastes are discarded in normal mode (intended, and preserved).
- pi-tui's `StdinBuffer` reassembles a bracketed paste and the terminal re-wraps it, so a paste reaches `handleInput` as exactly one string of the form `\x1b[200~<content>\x1b[201~`.
- Pi's footer status (`ctx.ui.setStatus(key, text)`) is rendered by the built-in footer and by the user's pi-qol custom footer (`footer-component.ts:73-81`) on a dedicated row, sorted by key, values joined by a space, whitespace sanitized, ANSI styling preserved. Each `setStatus` call triggers a render; the footer does not cache statuses.
- Rex sets `REX_BLOCK` and `REX_SERVER` in every terminal and `REX_BIN_DIR` pointing at the directory containing the `rex` binary. `rex do pane.paste` runs the client action `pane.paste` ("Pastes the clipboard into the focused terminal"); with no `-C`/`REX_CLIENT` it uses the sole connected app client and errors otherwise (`client target default is ambiguous`).
- `rex block inspect <REX_BLOCK> --json` reports `block.owner`, a client ID. Per Rex's `session.own_block` docs, a block follows its owner when attached clients disagree (e.g. terminal size), and ownership passes to the most recent claimant when the owner leaves. In practice the owner is the app the user is working from, and it moves when the user works on the pane from another app.
- Pi's working indicator (`WorkingStatusIndicator` -> pi-tui `Loader`) uses frames `⠋ ⠙ ⠹ ⠸ ⠼ ⠴ ⠦ ⠧ ⠇ ⠏` at 80 ms, spinner in `accent`, message in `muted`, rendered as `<frame> <message>`. pi-tui does not export the frame list.

## Goals / Non-Goals

**Goals:**
- Keep all rex-mode state and side effects (process spawning, timers, status publishing) in one session-scoped module that is independent of editor instances and unit-testable without Rex installed.
- Keep `VimModalEditor` changes to two thin hooks: action dispatch and a pending-paste check at the top of `handleInput`.

**Non-Goals:**
- Letting the user pick a Rex client interactively.
- Real upload progress (Rex exposes no progress to the CLI); the spinner is indeterminate.
- Graceful fallback for terminals without a Nerd Font.
- Detecting whether the Rex app is on a different machine than Pi.

## Decisions

### 1. Session-scoped `RexModeController` owned by `index.ts`

`src/rex-mode/rex-mode-controller.ts` holds `available`, `enabled`, and `pending` state plus the spinner timer and timeout. `index.ts` constructs one per `session_start` with injected dependencies — `setStatus`, `notify`, `getTheme`, a `runRex` function, the environment, and `alwaysShowStatus` from config — and passes it into every `VimModalEditor` the factory creates. `session_shutdown` disposes it (clears timers, cancels pending, clears the status).

- Satisfies "off every session" (new controller per session) and "survives editor recreation" (controller outlives editors).
- *Alternative:* state on `VimModalEditor` — rejected; lost when the host recreates the editor.
- *Alternative:* module-level singleton — rejected; would persist across sessions and complicate tests.
- Stateless helpers (availability detection, `rex` spawning, status rendering, spinner and status-key constants) live in one static class, `RexUtil` in `src/rex-mode/rex.util.ts`, following the existing `PathUtil` pattern.

### 2. Availability detection at session start

`RexUtil.resolveAvailability` computes `available = Boolean(env.REX_BLOCK) && rexBinary !== undefined`, where `rexBinary` is `${REX_BIN_DIR}/rex` if it exists and is executable, otherwise `rex` resolved on `PATH`. Computed once per session. The resolved path is reused for spawning so we do not depend on `PATH` containing Rex.

- *Alternative:* probing with `rex whoami` — rejected; adds latency and a process at every session start for a feature that is off by default.

### 3. Invoking Rex: `execFile(rexBinary, ['do', ...clientArgs, 'pane.paste'])`

`RexUtil.runPaste` spawns it without a shell, inheriting the environment so `REX_SERVER` selects the server exactly as Rex documents. A non-zero exit ends the pending paste with an error notification containing trimmed stderr with Rex's leading `Error: ` prefix removed (Pi's error notification adds its own), falling back to a generic message. A zero exit does **not** end the pending state, because the client may still be uploading; completion is signaled by the paste arriving.

- *Alternative:* a per-session picker of connected apps — rejected; block ownership identifies the right app without user input.
- *Alternative:* a `rexMode.client` config option — rejected; a fixed label is wrong as soon as the user switches machines.

### 3a. Client selection by block ownership

Resolved on every `requestPaste`, inside the production `runRex`, so it follows the user between machines without restarting Pi:

1. `REX_CLIENT` set → no lookup and no `-C`; `rex` applies `REX_CLIENT` itself.
2. Otherwise `RexUtil.resolveBlockOwner(rexBinary, env)` runs `rex block inspect <REX_BLOCK> --json` (no shell, 5 s process timeout) and returns `block.owner` → `runPaste` adds `-C <owner>`.
3. Lookup failure (non-zero exit, timeout, bad JSON, missing owner) → no `-C`; Rex's default selection applies and its error, if any, is surfaced as in Decision 3.

The lookup runs inside the existing pending window, so the spinner, timeout, `esc` cancel, and request-token checks cover it unchanged.
- *Alternative:* reading the clipboard as a command result instead of waiting for terminal input — not possible. `pane.paste` writes nothing to stdout; the Rex app types the clipboard into the focused pane. The only clipboard action, `com.superlogical.terminal.clipboard_read`, returns OSC 52 text written by programs inside the terminal, not the local clipboard.

### 4. Pending-paste input lock at the top of `VimModalEditor.handleInput`

`rexPaste` is only reachable from normal mode, and the lock below prevents any mode change while pending, so a pending paste always completes in normal mode. Before mode dispatch, while `controller.isPending()` (guarded by `this.mode === 'normal'` defensively), every input is consumed and the method returns:

- `data.startsWith('\x1b[200~')` → `controller.completePaste()`, forward the data to `super.handleInput(data)`, then clamp the cursor onto the last inserted character if the base editor leaves it past end-of-line. The base editor's paste handling inserts at the cursor, creates `[paste #N]` markers for large pastes, and records undo the same way existing pastes do, so `paste-aware-undo-redo` behavior is reused unchanged.
- `matchesKey(data, 'escape')` → `controller.cancelPaste()`, which ends pending and notifies `Rex paste cancelled` (`info`).
- Anything else → ignored (no buffer, cursor, mode, or keybinding effect).

- Single-string delivery (see Context) makes a prefix check sufficient; no partial-paste buffering is needed.
- The lock makes the paste wait explicit and keeps stray keystrokes from editing the buffer while the user expects a paste. `esc` is the only escape hatch besides the timeout and a failed request.
- *Alternative:* handle other keys normally while pending — rejected; keystrokes and mode changes during the wait made the outcome unpredictable.
- *Alternative:* switch to insert mode before spawning — rejected; changes the user's mode and widens the window for unrelated input.
- *Alternative:* `insertTextAtCursor` — rejected; bypasses paste markers and the established paste undo path.

### 5. Action dispatch

`VIM_KEYS_EDITOR_KEYBINDINGS` gains `pi.vimKeys.toggleRexMode` and `pi.vimKeys.rexPaste`. In `handleActionCommands`:

- `toggleRexMode` → `controller.toggle()`, which notifies `rex-mode on` / `rex-mode off` (`info`) on every state change. Unavailable → `notify('rex-mode is not available in this terminal', 'warning')`, no state change. The input lock makes toggling while pending unreachable from the keyboard; the controller still cancels a pending paste silently if turned off, as a defensive path.
- `rexPaste` → `if (controller.isEnabled()) controller.requestPaste(); else this.onPasteImage?.()`. `requestPaste` notifies `Rex paste started (esc to cancel)` (`info`) and is a no-op while pending.

Neither action emits an extension event (consistent with the modified `alt-screen-mode` requirement).

### 6. Footer status rendering

One status key, `pi-vim-keys.rex`. A pure function `RexUtil.renderStatus({ available, enabled, pending, frame, alwaysShowStatus }, theme) => string | undefined` produces the text, and the controller calls `setStatus` whenever an input changes:

| State | Text |
|---|---|
| enabled, idle | `accent('●')` + ` 🦖 ` + `accent('rex-mode')` |
| enabled, pending | above + ` ` + `dim('•')` + ` ` + `accent(frame)` + ` ` + `muted('pasting')` + ` ` + `dim('(esc to cancel)')` |
| available, off, alwaysShow | `dim('○')` + ` 🦖 ` + `accent('rex-mode')` |
| unavailable, alwaysShow | `error(U+EAD0)` + ` 🦖 ` + `accent('rex-mode')` |
| off/unavailable, !alwaysShow | `undefined` (cleared) |

The state icon, the uncolored `🦖`, and the label are separated by single spaces. Only the unavailable icon needs a Nerd Font; `●` and `○` are standard Unicode. Theme colors come from `ctx.ui.theme` at render time so theme switches apply on the next update. Initial status is published at session start, so the always-show states appear immediately.

- Pure render function keeps the status format unit-testable without a TUI.

### 7. Spinner mirrors Pi's working indicator

Frames `⠋ ⠙ ⠹ ⠸ ⠼ ⠴ ⠦ ⠧ ⠇ ⠏` and 80 ms are copied as local constants (pi-tui does not export them). A `setInterval` started on `requestPaste` advances the frame and re-publishes the status; it is cleared whenever pending ends. No explicit `requestRender` is needed because `setStatus` triggers one.

### 8. Timeout

A fixed 30 s timeout (module constant) started with the request. On expiry: end pending (unlocking input), notify `Rex paste timed out` (`warning`). A paste arriving after expiry or after an `esc` cancel is no longer intercepted and follows normal per-mode handling.

### 9. Configuration

`PiVimKeysConfigSchema` gains `rexMode: { alwaysShowStatus: boolean (default false) }`, and the partial schema gains the optional counterpart so it layers like other options. `ConfigLoader` exposes `getRexModeConfig()`. `assets/config.schema.json` is regenerated with `bun run buildSchema`.

## Risks / Trade-offs

- [Multiple Rex app clients are connected to the server] → handled by Decision 3a; if the owner lookup fails, `rex do` falls back to Rex's default and its ambiguity error is surfaced. `REX_CLIENT` remains an explicit override. Documented in README.
- [Block ownership is not documented as "the app the user is typing in"] → it is the owner whose terminal size the block follows, which in practice is the active app; `REX_CLIENT` overrides when it is wrong.
- [`esc` pressed before the owner lookup or `rex do` finishes] → the request still reaches Rex and the paste may arrive later; it is discarded as a late paste.
- [The focused pane in the Rex client is not Pi's pane when the paste lands] → paste goes elsewhere and Pi's editor stays locked; the user presses `esc` (or waits for the 30 s timeout). The start notification and footer hint tell them how.
- [Keys such as `ctrl+c` are swallowed while pending] → accepted; `esc` is the single, advertised way out and the lock is bounded by the timeout.
- [An unrelated bracketed paste arrives while pending] → it is accepted as the Rex paste. Window is bounded by the timeout and only exists right after the user requested a paste.
- [Slow uploads exceed 30 s] → spurious timeout; the late paste is then discarded in normal mode. Constant can be made configurable later without spec changes to the toggle/paste flow.
- [No Nerd Font] → only the unavailable icon renders as tofu, and only with `alwaysShowStatus`; the rest of the status remains readable.
- [Emoji width] → `🦖` is a wide character; Pi's footer measures visible width, so truncation stays correct.
- [Footer truncation] → statuses with earlier-sorting keys can push ours past the terminal width on narrow terminals; accepted, shared with every footer status.
- [Spinner timer leaks] → controller `dispose()` on `session_shutdown` and on every pending-end path clears interval and timeout.

## Migration Plan

Additive. No defaults bind the new actions and `rexMode.alwaysShowStatus` defaults to `false`, so existing users see no change. Rollback is reverting the change.
