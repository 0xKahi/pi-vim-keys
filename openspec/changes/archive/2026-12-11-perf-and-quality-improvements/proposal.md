# Proposal

## Why

Hot-path profiling and code review across both the base `pi-vim-keys` extension and the exportable `@0xkahi/pi-vim-keys/mini` package revealed avoidable O(N) work during rendering and movement (full-document visual layout wrapping, full-range selection scanning, full-document word scanning, eager grapheme array materialization), redundant per-keystroke work across input layers, and several correctness/lifecycle defects in config layering, key sequencing, mini controls, and Rex paste subprocess cleanup. Addressing these by doing less work—without adding complex caches or heavy abstractions—makes both the main editor and mini controls faster, more responsive, and simpler to maintain.

## What Changes

- **Visual highlight rendering**: Replace full-document layout building with an early-stopping viewport walk in `VisualHighlightRenderer`, and replace per-slice full-range scanning/sorting with O(1) direct line indexing against `EditorCompassController`'s contiguous ranges.
- **Grapheme & paste-marker segmentation**: Unify grapheme segmentation across `TextEditController`, `EditorCompassController`, and `VisualHighlightRenderer` onto a shared helper that prefers Pi's paste-aware `editor.segment()`, falls back to a module-level `Intl.Segmenter`, and provides a lazy `firstGrapheme()` lookup instead of materializing full arrays.
- **Word motion & character search**: Replace full-document `getWordRanges()` allocation with lazy line-by-line scanning from the cursor outward, resolve word-end landing to the last grapheme start (preventing UTF-16 surrogate splitting on astral characters), and fix backward `findChar` (`F`) at column 0.
- **Input & key-sequencer hot path**: Parse each key once in `VimEngine` and pass it into `KeySequencer.match`, add `reset()` to `KeySequencer` and its strategies (eliminating full sequencer reconstruction on Escape/alt-screen transitions), fix stale `lastPendingSeqKey` display after a timed chord expires, unify duplicate direct-keybind lookups in `MiniVimControl`/`MiniVimInput`, cache per-mode prefix strings in `MiniVimInput`, and scan only the newly appended tail for `PASTE_END`.
- **Main extension configuration & action dispatch**: Introduce a shared `DEFAULT_MODE_COLORS` constant and sparse color layer schema so project colors merge per mode instead of resetting global colors, catch unreadable/malformed JSON in `ConfigLoader` so the editor still installs, always rebuild keybinding maps from the retained config, deduplicate global/project layer merging, and precompute action binding kinds at load time (removing Zod from `handleActionCommands` and fixing the `if (success && data)` bug).
- **Mini control lifecycle & safety**: Clear pending key sequences on submit in `MiniVimControl`, detach the focus handoff accessor on `dispose()` / `cleanup()`, reset `topHiddenLineCount` and guard empty render arrays in `MiniVimEditor`, and clear `pendingPaste` on `setValue`/`dispose` in `MiniVimInput`.
- **Rex paste subprocess cancellation**: Propagate a per-request `AbortController` through both Rex CLI subprocess calls (`resolveBlockOwner` and `runPaste`), bail before starting `pane.paste` if cancelled during owner lookup, and bound `pane.paste` execution so cancelled/timed-out requests cannot leave hung subprocesses behind.
- **Code hygiene & packaging**: Move test-only `src/utils/editor/pi-tui-internals.ts` into `test/` so it is not shipped in the published package, remove dead code (`newLine`'s unused/inverted `wrap` parameter, `logData`, `ObjectValues`, `DEBUG_INPUT`, `AnchorOptions`, unused `UndoStackLike` fields), fix the `getEtensionConfig` typo, and consolidate small duplicated editor helpers (`clamp`, coordinate comparison, cursor-state reset).

### Non-Goals

- No new trie or Zod rewrite for `KeySequencer`, no global layout/ANSI/theme caching layer, and no forced shared base class merging `VimModalEditor` and `MiniVimControl`.
- No behavioral policy changes to Vim mode semantics (such as `v` ↔ `V` anchor preservation or `r` + Enter cancellation/submit policy) in this PR.

## Capabilities

### New Capabilities

- `extension-config-loading`: Layered global/project configuration loading for the main `pi-vim-keys` extension, including per-mode sparse color merging, resilient handling of unreadable or malformed JSON without aborting editor installation, and keeping action keybinding maps synchronized with the retained configuration.

### Modified Capabilities

- `mini-vim-editor`: Submitting a mini control clears any pending key sequence; `MiniVimInput` clears incomplete bracketed-paste buffers on `setValue`/`dispose`; and disposing a mini control detaches its focus handoff so later focus changes do not re-apply cursor shape.
- `rex-mode`: Ending a pending Rex paste by `esc`, timeout, toggle-off, or disposal aborts in-flight Rex CLI subprocesses and prevents a delayed owner lookup from launching `pane.paste` after cancellation.

## Impact

- **Core editor & engine**: `src/editor/visual-highlight-renderer.ts`, `src/editor/movement-controller.ts`, `src/editor/text-edit-controller.ts`, `src/editor/editor-compass-controller.ts`, `src/editor/types.ts`, `src/engine/vim-engine.ts`, `src/vim-modal-editor.ts`.
- **Key sequencer**: `src/key-sequencer/index.ts`, `src/key-sequencer/strategies/*.ts`.
- **Mini package (`@0xkahi/pi-vim-keys/mini`)**: `src/mini/mini-vim-control.ts`, `src/mini/mini-vim-editor.ts`, `src/mini/mini-vim-input.ts`, `src/config/resolve-vim-config.ts`.
- **Config & schemas**: `src/config-loader.ts`, `src/schemas/config.schema.ts`, `src/schemas/keybind.schema.ts`, `src/utils/partition-keybinds.ts`, `src/utils/path.util.ts`.
- **Rex mode**: `src/rex-mode/rex-mode-controller.ts`, `src/rex-mode/rex.util.ts`.
- **Packaging & tests**: `src/utils/editor/pi-tui-internals.ts` moved to `test/`, plus new regression and parity tests in `test/`. Public APIs of both the main extension and `./mini` remain backwards-compatible.
