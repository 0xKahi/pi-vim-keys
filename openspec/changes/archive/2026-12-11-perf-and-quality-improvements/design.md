# Design

## Context

`pi-vim-keys` shares `VimEngine` and the `src/editor/` controllers between the main `VimModalEditor` extension and the exportable `@0xkahi/pi-vim-keys/mini` controls (`MiniVimEditor`, `MiniVimInput`). See `proposal.md` for motivation and scope.

Key constraints shaping the design:
- Keep Pi TUI internal access isolated inside the existing adapter modules (`src/editor/types.ts`, `src/editor/visual-highlight-renderer.ts`, `src/editor/alt-screen-controller.ts`).
- Preserve exact public APIs and test-pinned behavior (including per-factory config resolution in `PiMiniVim.create`, paste-token atomicity, and Rex input-lock semantics).
- Prefer eliminating redundant work over adding stateful caches or cross-cutting abstractions.

## Goals / Non-Goals

**Goals:**
- Reduce per-frame visual-mode overlay work from O(document) to O(visible window) for top-of-buffer and O(1) range lookup per row.
- Reduce per-keystroke word-motion and grapheme-lookup work from O(document) / O(line) allocations to lazy early-stopping scans.
- Fix confirmed correctness and lifecycle bugs uncovered during the audit (config color layering, malformed JSON handling, stale keybind maps, astral grapheme splitting, col-0 backward `F`, stale pending `seqKey`, mini submit/paste/dispose leaks, Rex subprocess cancellation).
- Keep the codebase simpler after the change than before (less duplication, no test-only files shipped in `src/`).

**Non-Goals:**
- Adding a persistent wrapped-layout cache, trie-based key sequencer, or global ANSI/theme string cache.
- Merging `VimModalEditor` and `MiniVimControl` into a shared base class.
- Changing Vim mode policy (`v` ↔ `V` anchor behavior, `r` + Enter cancellation/submit policy, or prefilled mini undo behavior).

## Decisions

### 1. Early-stop viewport walk + O(1) range lookup in `VisualHighlightRenderer`
- **Choice**: Walk logical lines from `0`, counting skipped wrapped rows until reaching `boundedScrollOffset` without allocating `LayoutLine` objects, emit only `visibleRowCount` rows, and stop immediately once the visible window is full. For selection styling, index `range.ranges[layoutLine.logicalLine - firstLine]` with a line-equality guard instead of scanning/sorting all ranges per slice.
- **Rationale**: Eliminates the largest measured render cost (~5-7ms at 1k lines, ~53-54ms at 10k lines) with ~20 lines of stateless logic and zero cache-invalidation risk. Because `EditorCompassController` emits exactly one ordered range per consecutive selected logical line, direct indexing is both faster and simpler than a `Map` or binary search.
- **Alternatives considered**:
  - *Single-entry layout cache keyed on `editor.getText()` + `width`*: Helps deep-scroll cursor moves in 10k-line buffers, but requires O(N) text joining/comparison to validate and introduces cache-invalidation surface. Can be revisited later only if deep-scroll profiling warrants it.
  - *Reading Pi's private wrapped-row array*: Too tightly coupled to upstream `pi-tui` internals.

### 2. Lazy line-by-line word motion + grapheme-safe word ends
- **Choice**: Replace `getWordRanges()` in `MovementController` with directional line-by-line scanning starting at `cursor.line` and stopping at the first qualifying match. For `e`/`E`/`ge`/`gE`, resolve the final column of a matched word to its last grapheme start (using the shared grapheme helper) instead of `word.end - 1`.
- **Rationale**: Avoids allocating one `WordRange` per word in the entire buffer on every `w`/`b`/`e`, and fixes real text corruption where `end - 1` lands inside a surrogate pair or ZWJ cluster (e.g., `E` then `x` on `ab😀 cd`).
- **Alternatives considered**: Keeping `getWordRanges()` with a buffer-version cache (unnecessary complexity when adjacent words are almost always on the current or next line).

### 3. Shared paste-aware grapheme & editor helper module
- **Choice**: Extract a small internal helper (e.g., `src/editor/editor-helpers.ts`) providing:
  - `segmentGraphemes(editor, text)`: prefers `getEditorInternals(editor).segment(text, 'grapheme')` when available, falling back to a single module-level `Intl.Segmenter`.
  - `firstGrapheme(editor, text)` / `lastGraphemeStart(editor, text)`: lazy iterator helpers avoiding `[...segment][0]` array materialization.
  - `clamp`, `comparePositions`, and `resetCursorMemory(internal)`.
- **Rationale**: Removes 4 per-call `new Intl.Segmenter` allocations, eliminates full-suffix array allocations, fixes `EditorCompassController` splitting `[paste #N …]` tokens in visual mode, and removes duplicated math/cursor helpers across controllers.

### 4. Parse-once key flow & `KeySequencer.reset()`
- **Choice**:
  - Allow `KeySequencer.match(data, parsedKey?)` to accept an already-parsed key from `VimEngine` (keeping the 1-arg signature backwards-compatible for existing callers/tests).
  - Add `reset(): void` to `KeySequenceStrategy` and `KeySequencer` so `VimEngine` clears pending state in-place on Escape, alt-screen transitions, and mini submit instead of reconstructing `KeySequencer` and all 7 normal-mode strategies.
  - Always set `this.lastPendingSeqKey = res.matched?.seqKey ?? null` on every pending match result.
  - In `MiniVimControl`, replace `hasDirectKeybindMatch` + `handleDirectKeybind` with a single `findDirectKeybind(data)` returning the matched handler, removing duplicate scans across `MiniVimInput` and `MiniVimControl`.
- **Rationale**: Eliminates redundant key parsing and allocations without changing `KeySequencer`'s simple `Map`-based architecture.

### 5. Sparse color schema, resilient `ConfigLoader`, and precomputed action dispatch
- **Choice**:
  - Export `DEFAULT_MODE_COLORS` once in `src/schemas/config.schema.ts` and build a sparse `PartialModeColorConfigSchema` (no `.default()` on individual fields) for `PartialPiVimKeysConfigSchema`, mirroring `src/config/mini-vim-config.schema.ts`. Reuse `DEFAULT_MODE_COLORS` in `resolve-vim-config.ts` to avoid parsing the full app schema just for defaults.
  - Extract a single `applyConfigLayer(path)` helper in `ConfigLoader` that wraps `readFileSync` + `JSON.parse` in `try/catch` (returning `{ success: false, error }` instead of throwing) and always calls `initializeAppKeybindingMaps()` before returning (via `try/finally`) so retained global bindings stay active when a project layer fails.
  - Precompute classified action entries (`{ kind: 'editor' | 'command' | 'app' | 'event', target }`) inside `ConfigLoader.initializeAppKeybindingMaps()`, removing Zod `safeParse` calls from `VimModalEditor.handleActionCommands` and fixing the `if (success && data)` bug at `src/vim-modal-editor.ts:201`.
- **Rationale**: Fixes three real config bugs in one cohesive cleanup and removes duplicated default/merge logic.

### 6. Request-scoped `AbortController` for Rex paste subprocesses
- **Choice**: Store an `AbortController` on each pending Rex paste request in `RexModeController`. Pass `signal` to both `RexUtil.resolveBlockOwner` and `RexUtil.runPaste` (`execFile(..., { signal, timeout })`). On cancel (`esc`), timeout, toggle-off, or `dispose()`, abort the controller. After `await resolveBlockOwner(...)`, check `signal.aborted` (and active request identity) before invoking `runPaste`, and ignore abort rejections.
- **Rationale**: Guarantees no lingering `rex` subprocesses and prevents a late owner-lookup completion from firing `pane.paste` after the user already cancelled.

### 7. Mini control lifecycle & packaging hygiene
- **Choice**:
  - `VimEngine.installFocusHandoff()` returns a detach callback (or `uninstallFocusHandoff()`) that restores the plain `focused` own property, called from both `MiniVimControl.dispose()` and `VimModalEditor.cleanup()`.
  - `MiniVimControl` calls `engine.resetPendingSequences()` before `submitText()`.
  - `MiniVimEditor.render()` resets `this.topHiddenLineCount = 0` before `super.render(width)` and guards `lines.length === 0`.
  - `MiniVimInput` caches per-mode rendered prefix strings, clears `this.pendingPaste = undefined` in `setValue()` and `dispose()`, and scans for `PASTE_END` starting from `Math.max(0, prevLen - PASTE_END.length)`.
  - Move `src/utils/editor/pi-tui-internals.ts` to `test/helpers/pi-tui-internals.ts` and remove dead code (`newLine` `wrap` parameter, `logData`, `ObjectValues`, `DEBUG_INPUT`, `AnchorOptions`, `UndoStackLike.clear/length`, `getEtensionConfig` typo).

## Risks / Trade-offs

- **[Deep-scroll visual render still counts prefix rows]** → Early-stop walk eliminates all work *after* the viewport and avoids retaining layout objects for skipped rows, which handles common prompts and top/mid-buffer editing with zero cache complexity. If deep-scroll 10k-line profiling later shows measurable lag, a targeted single-entry cache can be added cleanly on top.
- **[Word motion edge cases on empty lines, punctuation, and combining/ZWJ clusters]** → Preserve the exact `/\S+/g` and `/[\p{L}\p{N}_]+/gu` token definitions and add comprehensive regression tests covering `w`/`W`/`b`/`B`/`e`/`E`/`ge`/`gE`, blank lines, astral emoji, and ZWJ sequences (asserting resulting text after `x`, not only cursor column).
- **[Moving `pi-tui-internals.ts` out of `src/`]** → Its own file header explicitly marks it test-only; verify with `grep` that only `test/word-wrap.util.test.ts` imports it before moving, and update `src/utils/editor/codemap.md` if needed.
- **[`AbortSignal` compatibility with `execFile` in Bun/Node]** → Node's `child_process.execFile` supports `{ signal, timeout }` natively in Bun 1.4+; cover with unit tests using deferred mock executors in `test/rex-mode-controller.test.ts` and `test/rex-util.test.ts`.
