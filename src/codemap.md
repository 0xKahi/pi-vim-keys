# src/

## Responsibility

The `src/` directory is the root of the `pi-vim-keys` extension. It wires the Pi Coding Agent `ExtensionAPI` into a Vim-style editor component, manages per-session lifecycle, loads and merges user configuration, and delegates concrete editing behavior to focused child modules. The top-level files define the extension entry point, the modal editor implementation, configuration loading, shared constants, and domain types.

## Design

- **Extension entry point**: `index.ts` exports a default function that receives the `ExtensionAPI`, registers `session_start` and `session_shutdown` handlers, owns the session's `RexModeController`, and installs an editor factory via `ctx.ui.setEditorComponent`.
- **Shared Vim engine**: [`engine/vim-engine.ts`](engine/vim-engine.ts) owns mode state, key sequences, and movement, editing, selection, and hardware cursor controllers. [`engine/types.ts`](engine/types.ts) defines the injected host and config contracts. See the [engine map](engine/codemap.md).
- **Main editor shell**: [`vim-modal-editor.ts`](vim-modal-editor.ts) extends Pi's `CustomEditor` and delegates modal editing to `VimEngine`. It retains Pi app and extension actions, the Rex paste lock, fullscreen transcript navigation through `AltScreenController`, and the base editor's rendering hooks.
- **Command runner**: [`command-runner.ts`](command-runner.ts) exports `createCommandRunner`, which checks for an extension-registered slash command at trigger time before invoking it through Pi, and reports lookup or invocation failures.
- **Configuration**: `ConfigLoader` validates and merges global and project-level JSON configs using Zod schemas (`PiVimKeysConfigSchema`, `PartialPiVimKeysConfigSchema`, `KeybindWithLeaderKeySchema`, `VimBaseKeySequenceSchema`), then exposes normalized getters for mode colors, action keybindings, sequence options, and rex-mode settings.
- **Mini controls**: [`mini/index.ts`](mini/index.ts) is the `./mini` package entry point. It creates embeddable editor and input controls without registering an extension. See the [mini map](mini/codemap.md).
- **Mini config**: [`config/resolve-vim-config.ts`](config/resolve-vim-config.ts) resolves per-factory settings and reports invalid files without UI notifications. [`config/mini-vim-config.schema.ts`](config/mini-vim-config.schema.ts) limits mini config to mode colors, the insert-to-normal remap and the optional `mouse` boolean.
- **Shared primitives**: `constants.ts` centralizes identifiers, defaults, and regexes; `types.ts` defines the `VimMode` enum, `VimKeyId`, and `SurroundPairs` lookup tables.
- **Child module ownership**:
  - [`editor/`](editor/codemap.md) implements low-level editing, rendering, and terminal helpers.
  - [`key-sequencer/`](key-sequencer/codemap.md) implements chord/sequence matching strategies consumed by the engine and main editor shell.
  - [`nvim/`](nvim/codemap.md) owns an on-demand private socket to the Lua companion.
  - [`rex-mode/`](rex-mode/codemap.md) owns Rex availability, paste requests, and footer status across editor recreations.
  - [`schemas/`](schemas/codemap.md) holds Zod schemas for config, keys, and action targets: `VimKeysEditorKeybindSchema` for built-in editor actions, `AppKeybindingSchema` for Pi actions, `ExternalExtensionKeybindSchema` (renamed from `ExtensionKeybindSchema`) for unchanged `pi.vimKeys.event:` targets, and `CommandKeybindSchema` for `pi.vimKeys.command:<name>` targets with optional arguments.
  - [`utils/`](utils/codemap.md) holds terminal coloring, mode helpers, debug logging, and path resolution utilities.

## Flow

1. On `session_start`, `index.ts` constructs a `ConfigLoader` and calls `initializeConfig(ctx)`.
2. `initializeConfig` looks up the global extension config, then the project config via `PathUtil.findExtensionConfig`, and merges them with the default config. Errors are surfaced through `ctx.ui.notify`.
3. `index.ts` disposes any previous Rex-mode controller and creates one for the new session. Its `ctx.ui.setEditorComponent` factory passes the shared controller to every `VimModalEditor`, along with `tui`, `theme`, `keybindings`, `config`, `getTheme`, `emitEvent`, `openNvim`, and `runCommand` (created by `index.ts` for the session).
4. `VimModalEditor` wires the engine with Pi's input fallback, submit handling, action dispatch, selection style, and render services. The shell owns a separate alt-screen sequencer.
5. Before calling the engine, the shell checks the Rex pending-paste lock and intercepts alt-screen mode. The engine resolves per-mode sequences, navigation, and editing. In normal mode it checks Vim commands before `tui.input.submit` and direct configured actions.
6. The engine manages visual anchors and updates the hardware cursor on focused mode changes. The shell restores the shape on blur and invalidates and reapplies it on refocus.
7. `renderTopBorder` captures the hidden-row count for the engine's selection overlay. `renderBottomBorder` calls the base hook and uses the engine to style and append the current label, including shell-owned alt-screen pending keys.
8. The main shell sends fullscreen mouse events to the engine's gesture controller unless disabled or navigating the transcript. Unhandled events (including autocomplete) fall through to Pi. Buffer replacement and cleanup reset pending gestures.
9. `VimModalEditor` dispatches `pi.vimKeys.nvimOpen` directly to the process-owned pair through `openNvim`. Its current binding routes each append to the current main editor, rejecting unavailable editors and pending Rex pastes.
10. On session replacement or shutdown, the session detaches its binding (closing the pair on quit), disposes the Rex-mode controller and calls `VimModalEditor.cleanup` to restore the hardware cursor.

## Integration

- The extension consumes the host platform through `@earendil-works/pi-coding-agent` (`ExtensionAPI`, `ExtensionContext`, `CustomEditor`) and the terminal UI through `@earendil-works/pi-tui` (`TUI`, `Theme`, `KeybindingsManager`, `matchesKey`, `parseKey`, `truncateToWidth`, `visibleWidth`).
- `index.ts` emits arbitrary extension events via `pi.events.emit` and passes the same emitter into `VimModalEditor` so external event keybindings can broadcast through the host event bus.
- `ConfigLoader` integrates with the host filesystem via `PathUtil.findExtensionConfig` and `readFileSync`, with the host UI through `ctx.ui.notify`, and with the editor through its getter APIs.
- `VimModalEditor` bridges Pi editor callbacks to the shared engine and handles Pi-specific side effects through the engine's action hook.
- Controllers receive `EditorHostServices` for focus, change notification, render requests, and hardware-cursor visibility. The contained `EditorInternals` adapter retains only state/edit bookkeeping, cursor movement, segmentation, undo primitives, wrap width, visible row count, and paste metadata needed for behavior; public host services replace the removed host/TUI fields.
- `test/vim-modal-editor-render.test.ts` verifies border hooks, labels, scrolling, autocomplete, selection, and cursor rendering; `test/paste-undo-redo.test.ts` verifies complete paste-aware snapshots, including raw-state/fallback entries that restore buffer and cursor without inventing paste metadata.
