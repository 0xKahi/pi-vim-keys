# src/

## Responsibility

The `src/` directory is the root of the `pi-vim-keys` extension. It wires the Pi Coding Agent `ExtensionAPI` into a Vim-style editor component, manages per-session lifecycle, loads and merges user configuration, and delegates concrete editing behavior to focused child modules. The top-level files define the extension entry point, the modal editor implementation, configuration loading, shared constants, and domain types.

## Design

- **Extension entry point**: `index.ts` exports a default function that receives the `ExtensionAPI`, registers `session_start` and `session_shutdown` handlers, owns the session's `RexModeController`, and installs an editor factory via `ctx.ui.setEditorComponent`.
- **Modal editor**: `VimModalEditor` in `vim-modal-editor.ts` extends `CustomEditor` from `@earendil-works/pi-coding-agent`. It injects `EditorHostServices`—public `focused`/`onChange`, protected `tui` render requests, and hardware-cursor visibility—into the movement, text-edit, and visual-highlight controllers, and composes the actual editing logic through controllers:
  - `MovementController` for cursor movement, word jumps, leaps, and find-char.
  - `TextEditController` for insert/delete/undo/redo/yank/paste/new-line operations and surround.
  - `EditorCompassController` for anchor/range bookkeeping in visual modes.
  - `VisualHighlightRenderer` for rendering the selected range.
  - `HardwareCursorController` for applying mode-specific terminal cursor shapes.
  - `AltScreenController` in `editor/alt-screen-controller.ts` for fullscreen transcript scrolling and search, with feature-detected private Pi APIs.
- **Mode-based input dispatch**: Before mode dispatch, the editor locks normal-mode input during a pending Rex paste: bracketed paste is forwarded to the base editor, `esc` cancels, and all other input is ignored without reaching the key sequencer. It keeps a `Record<VimMode, KeySequencer>` (`normal`, `insert`, `visual`, `visualLine`, `altScreen`) and uses sequence strategies (`TimeBasedKeySequence`, `SchemaBasedKeySequence`, `MultiCharKeySequence`) to resolve pending/completed multi-key chords before falling back to single-key movement and edit handlers.
- **Configuration**: `ConfigLoader` validates and merges global and project-level JSON configs using Zod schemas (`PiVimKeysConfigSchema`, `PartialPiVimKeysConfigSchema`, `KeybindWithLeaderKeySchema`, `VimBaseKeySequenceSchema`), then exposes normalized getters for mode colors, action keybindings, sequence options, and rex-mode settings.
- **Shared primitives**: `constants.ts` centralizes identifiers, defaults, and regexes; `types.ts` defines the `VimMode` enum, `VimKeyId`, and `SurroundPairs` lookup tables.
- **Child module ownership**:
  - [`editor/`](editor/codemap.md) implements the low-level editing primitives and rendering helpers used by `VimModalEditor`.
  - [`key-sequencer/`](key-sequencer/codemap.md) implements chord/sequence matching strategies consumed by the modal editor.
  - [`rex-mode/`](rex-mode/codemap.md) owns Rex availability, paste requests, and footer status across editor recreations.
  - [`schemas/`](schemas/codemap.md) holds Zod schemas for config, keys, and action targets: `VimKeysEditorKeybindSchema` for built-in editor actions, `AppKeybindingSchema` for Pi actions, and `ExternalExtensionKeybindSchema` (renamed from `ExtensionKeybindSchema`) for unchanged `pi.vimKeys.event:` targets.
  - [`utils/`](utils/codemap.md) holds terminal coloring, mode helpers, debug logging, and path resolution utilities.

## Flow

1. On `session_start`, `index.ts` constructs a `ConfigLoader` and calls `initializeConfig(ctx)`.
2. `initializeConfig` looks up the global extension config, then the project config via `PathUtil.findExtensionConfig`, and merges them with the default config. Errors are surfaced through `ctx.ui.notify`.
3. `index.ts` disposes any previous Rex-mode controller and creates one for the new session. Its `ctx.ui.setEditorComponent` factory passes the shared controller to every `VimModalEditor`, along with `tui`, `theme`, `keybindings`, `config`, `getTheme`, and `emitEvent`.
4. `VimModalEditor` initializes per-mode `KeySequencer` instances and registers insert/normal/visual/visual-line/alt-screen sequences in its constructor.
5. Incoming keys reach `handleInput`, which dispatches to the mode-specific handler:
   - `handleInsertMode` checks the insert-mode sequence matcher (e.g., `toNormalModeSequence`) and falls back to the default input handling.
   - `handleNormalMode` resolves leader sequences (`<leader>`, `f`/`F`, `g`, `d`, `y`), movement keys (`h`/`j`/`k`/`l`, `w`/`b`/`e`, `0`/`$`/`G`, etc.), edit commands (`x`, `u`, `p`, etc.), insert-entry keys (`i`/`a`/`o`/...), `Enter`, and configured actions via `handleActionCommands`, checking built-in editor actions first, then Pi app actions, then external event emission. The Rex actions toggle the session controller or request a Rex paste, falling back to `onPasteImage` when off; neither emits an extension event. The controller shows info notifications on paste start and `esc` cancellation, and the pending footer shows a spinner with `pasting (esc to cancel)`.
   - `handleVisualMode` and `handleVisualLineMode` resolve visual sequences, manage anchor state through `EditorCompassController`, and execute range-based edits through `TextEditController`.
   - `handleAltScreenMode` routes fixed transcript navigation/search keys to `AltScreenController`, exits with `escape` or `i`, and ignores other keys. Entry is a normal-mode `keybinds` action targeting `pi.vimKeys.altScreenMode`, with no default binding, and requires Pi fullscreen.
6. `setMode` transitions mode, updates anchors and cursor shape via `HardwareCursorController`, and triggers a re-render.
7. `render` resets and captures Pi's top-border hidden-line count around the parent render, strips the fake cursor, and passes that explicit scroll offset to the visual selection overlay. The protected `renderBottomBorder` override calls `super` and paints the current mode/pending-key label while preserving Pi's border styling and indicators. Alt-screen mode uses the `ALT-S` bottom-border label with configurable `colors.altScreen` (default `#ED7892`) and the normal block cursor shape.
8. On `session_shutdown`, `index.ts` disposes the Rex-mode controller and calls the stored `cleanupEditor` closure, which delegates to `VimModalEditor.cleanup` to restore the hardware cursor.

## Integration

- The extension consumes the host platform through `@earendil-works/pi-coding-agent` (`ExtensionAPI`, `ExtensionContext`, `CustomEditor`) and the terminal UI through `@earendil-works/pi-tui` (`TUI`, `Theme`, `KeybindingsManager`, `matchesKey`, `parseKey`, `truncateToWidth`, `visibleWidth`).
- `index.ts` emits arbitrary extension events via `pi.events.emit` and passes the same emitter into `VimModalEditor` so external event keybindings can broadcast through the host event bus.
- `ConfigLoader` integrates with the host filesystem via `PathUtil.findExtensionConfig` and `readFileSync`, with the host UI through `ctx.ui.notify`, and with the editor through its getter APIs.
- `VimModalEditor` relies on child modules for everything except high-level dispatch and rendering orchestration; it is the integration point between host editor callbacks and the child controllers/sequencers/renderers.
- Controllers receive `EditorHostServices` for focus, change notification, render requests, and hardware-cursor visibility. The contained `EditorInternals` adapter retains only state/edit bookkeeping, cursor movement, segmentation, undo primitives, wrap width, and paste metadata needed for behavior; public host services replace the removed host/TUI fields.
- `test/vim-modal-editor-render.test.ts` verifies border hooks, labels, scrolling, autocomplete, selection, and cursor rendering; `test/paste-undo-redo.test.ts` verifies complete paste-aware snapshots, including raw-state/fallback entries that restore buffer and cursor without inventing paste metadata.
