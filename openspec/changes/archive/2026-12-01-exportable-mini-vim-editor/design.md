# Design

## Context

See proposal.md for motivation, and `specs/mini-vim-editor` and `specs/mini-vim-config` for the behavior contract.

Current state:

- `src/vim-modal-editor.ts` (~675 lines) extends `CustomEditor` from `@earendil-works/pi-coding-agent`. It mixes mode dispatch (sequencers, normal/insert/visual/visual-line/replace handlers) with main-editor-only concerns: `handleActionCommands` (keybinds, app actions, external events), Rex-mode paste locking, and alt-screen mode.
- `CustomEditor.handleInput` intercepts `app.interrupt` (Esc), `app.exit`, `app.clipboard.pasteImage`, and every registered app action before delegating to pi-tui's `Editor`. This is wrong for modals, independent of our own `keybinds`.
- The controllers in `src/editor/` (movement, text-edit, compass, visual highlight) already depend only on pi-tui's `Editor` through `getEditorInternals(editor: Editor)` and `EditorHostServices`, so they are reusable as-is.
- `ConfigLoader.initializeConfig(ctx)` reads global and project files, merges them, aborts on the first invalid layer, and reports through `ctx.ui.notify`.
- Pi loads extensions with jiti (`pi-coding-agent/dist/core/extensions/loader.js`). It aliases `@earendil-works/pi-tui`, `pi-coding-agent`, and `pi-ai` to the host copies and uses `moduleCache: false`, so each extension gets its own module instances.
- The first consumer is pi-arsenal: ask_user's four multi-line editors (`src/extensions/ask-user/ui/editor-layer.ts`), council name inputs (`src/extensions/p2p-council/modal/*-layer.ts`), and transcript search (`src/libs/modal/searchable-preview.ts`). Its modal shell already calls `layer.handleEscape?.()` before dismissing (`src/libs/modal/modal-dialog.ts`).

## Goals / Non-Goals

**Goals:**

- One Vim engine shared by the main editor and the mini controls, so Vim behavior cannot drift between them.
- Mini controls that are drop-in for pi-tui `Editor` and `Input` in existing modal layer code, with a key-handling result that lets the owning layer decide what to do with unused keys.
- Zero behavior change for the main editor apart from the cursor-shape reclaim and the `tui.input.submit` keybinding.

**Non-Goals:**

- Custom keymaps or per-instance Vim command changes. The command set is fixed; developers configure appearance and the two shared Vim settings only.
- Autocomplete, prompt history, Rex-mode, alt-screen, or any app action inside mini controls.
- A separate npm package or a build step. The package keeps shipping TypeScript source.
- Migrating pi-arsenal. That happens in pi-arsenal after this ships.

## Decisions

### D1. Extract a `VimEngine` by composition

```
                  src/engine/vim-engine.ts
 +------------------------------------------------------------+
 | VimEngine                                                  |
 |  mode state, KeySequencer per mode, MovementController,    |
 |  TextEditController, EditorCompassController,              |
 |  VisualHighlightRenderer, HardwareCursorController         |
 |  handleInput(data): boolean   handleEscape(): boolean      |
 +------------------------------------------------------------+
        ^ host hooks                ^                   ^
        |                           |                   |
 VimModalEditor              MiniVimEditor         MiniVimInput
 extends CustomEditor        extends Editor        extends Editor
 hooks.onAction ->           no onAction           no onAction
   keybinds/rex/altScreen    lineMode: 'multi'     lineMode: 'single'
 lineMode: 'multi'                                 custom one-row render
```

The engine receives the pi-tui `Editor` instance (for the buffer and internals) plus a host object:

```ts
type VimEngineHost = {
  editor: Editor;
  fallback(data: string): void;          // super.handleInput of the shell
  submit(): void;                        // shell-defined submit
  lineMode: 'multi' | 'single';
  onAction?: (key: string, opts: { leader: boolean }) => boolean; // main editor only
  onModeChange?: (mode: VimMode) => void;
} & EditorHostServices;
```

- Leader sequences are registered only when `onAction` exists, so in mini controls Space is a plain key.
- Alt-screen and the Rex pending-paste lock stay in the `VimModalEditor` shell. That shell checks the Rex lock before calling the engine, and implements alt-screen as an extra mode it intercepts before delegating.
- **Alternatives considered:**
  - *TypeScript mixin applied to both `Editor` and `CustomEditor`.* Rejected: protected overrides (`renderTopBorder`/`renderBottomBorder`) and private state across two base classes get brittle, and mixin types leak into the public API.
  - *Copy dispatch into a new class.* Rejected: two copies of ~500 lines would drift.

### D2. Mini controls extend pi-tui `Editor`, not `CustomEditor`

This avoids all of `CustomEditor`'s app-action interception, and pi-tui's `Editor` already provides the buffer, undo, paste markers, wrapping, and `CURSOR_MARKER` rendering the controllers rely on. The constructor takes a pi `Theme` (what `ctx.ui.custom` provides) and derives the pi-tui `EditorTheme` (border color, select list) internally. The Pi `Theme` is also used for the `selectedBg` visual highlight.

### D3. `MiniVimInput` is an `Editor` with a single-line policy and its own render

Building on pi-tui's `Input` would mean reimplementing every controller against a different buffer model. Instead:

- The engine's `lineMode: 'single'` policy makes `o`/`O` no-ops, makes `dd` clear the value, makes `j`/`k`/up/down unhandled in normal mode (and up/down unhandled in insert mode), and turns line-wise register pastes into character-wise pastes in `TextEditController`.
- The input shell filters newline input before fallback: it blocks the `tui.input.newLine` keybinding and replaces `\r`/`\n` inside bracketed pastes with spaces.
- `render(width)` does not call `super.render`. It reads the single line and cursor from `EditorInternals.state`, computes a horizontal scroll window that keeps the caret visible (as pi-tui `Input` does), inserts `CURSOR_MARKER` and the fake cursor when focused, and always returns exactly one row truncated to `width` (minimum 1). The placeholder renders when the value is empty.

### D4. Key-handling result as a boolean return

`handleInput(data): boolean` stays assignable to `Component.handleInput(data): void`, so existing layer code compiles unchanged. pi-arsenal confirmed a return value fits their layer-owned dispatch better than an `onUnhandledKey` callback. Rule: `false` means "the control did nothing with this exact key; the owning layer may handle it once". It never means "the caret didn't move". The main `VimModalEditor` ignores the result.

### D5. Escape protocol

`handleEscape()` is the same as `handleInput('\x1b')` and returns its result. One rule: Esc is handled only when Vim uses it. That is when it is the `normalModeRemap` key in insert mode, leaves visual, visual-line, or replace mode, or cancels a pending normal-mode sequence. Otherwise it returns `false` and the owning layer decides (back out, close, or its own `setMode('normal')`).

- With the default remap (`escape`), the first Esc leaves insert mode and the second reaches the host.
- With a sequence remap such as `kj`, Esc in insert mode goes straight to the host. This mirrors the main editor, where a non-remap Esc falls through to the layer underneath (`CustomEditor`).
- **Alternative considered:** always treat Esc as an exit-insert key in mini controls, regardless of the remap. Rejected: it adds a library-specific exception to the "handled = Vim used it" rule and second-guesses the user's remap. A host that wants this can implement it in one line:

  ```ts
  if (!control.handleEscape() && control.getMode() === 'insert') control.setMode('normal');
  ```

### D6. Submit handled by the shell, not pi-tui's `Editor`

pi-tui's `Editor` trims and clears on submit. Mini shells intercept the `tui.input.submit` keybinding in normal and insert mode (replace mode ignores it), read `getExpandedText()`, then apply `submit.trim` and `submit.clear` (both default `false`) before calling `onSubmit`. Normal-mode submit in the engine also switches from `matchesKey(data, 'enter')` to the `tui.input.submit` keybinding for all shells. The main editor still delegates the actual submit to `CustomEditor` (`super.handleInput('\r')`).

### D7. Config resolution as a pure resolver plus the existing loader

- Extract the file reading and merging from `ConfigLoader` into a pure `resolveVimConfig({ cwd, overrides })`. It returns `{ config, errors }` and applies the layers: defaults, then global, then project, then overrides. It skips invalid layers (collecting `{ path, message }` errors) instead of aborting, and does no notifying.
- Define `MiniVimConfigSchema` as `PartialPiVimKeysConfigSchema.pick({ colors: true, normalModeRemap: true })`, exported from `src/mini/index.ts`. Developer overrides are parsed with it and throw on failure.
- `ConfigLoader` keeps its current behavior for the main extension (abort on invalid layer, notify). It may reuse the resolver's file reading internally, but its observable behavior does not change.

### D8. Public API and packaging

```ts
// src/mini/index.ts
export const PiMiniVim = { create(opts: { tui; theme; cwd?; config?: MiniVimConfig }): MiniVimFactory };
export type MiniVimFactory = {
  readonly config: ResolvedMiniVimConfig;
  readonly configErrors: { path: string; message: string }[];
  createEditor(opts?: MiniVimEditorOptions): MiniVimEditor;
  createInput(opts?: MiniVimInputOptions): MiniVimInput;
};
type CommonOptions = {
  initialMode?: 'normal' | 'insert';       // default 'normal'
  initialText?: string;
  cursor?: 'start' | 'end';                // default 'end'
  submit?: { trim?: boolean; clear?: boolean }; // default both false
  onSubmit?; onChange?; onModeChange?;
};
type MiniVimEditorOptions = CommonOptions & { border?: boolean; modeLabel?: 'border' | 'none'; paddingX?: number };
type MiniVimInputOptions = CommonOptions & { placeholder?: string; modePrefix?: boolean | Partial<Record<Exclude<VimMode, 'altScreen'>, string>> };
export { MiniVimConfigSchema, type MiniVimConfig, MiniVimEditor, MiniVimInput, type VimMode };
```

- Both controls expose: `handleInput(): boolean`, `handleEscape(): boolean`, `getMode()`, `setMode('normal' | 'insert')`, `modeLabel`, `getExpandedText()`, `invalidate()`, `render()`, `focused`, and `dispose()`. The editor adds `getText`/`setText`; the input adds `getValue`/`setValue`.
- `package.json` gets `"exports": { ".": "./src/index.ts", "./mini": "./src/mini/index.ts", "./package.json": "./package.json" }`. `files` already includes `src`.
- Consumers must not rely on `instanceof` across packages, because jiti's `moduleCache: false` gives each extension its own class identity. They should rely on duck typing.

### D9. Cursor-shape handoff via the `focused` setter

`HardwareCursorController` gains `invalidate()`, which forgets `lastAppliedShape`. All shells turn `focused` into an accessor:

- on gaining focus: `invalidate()` then `apply(mode)`;
- on losing focus: `restore()`;
- mini `dispose()`: `restore()`.

This fixes stale caches when another component changed the shape while the main editor was unfocused, so the main editor reclaims its shape on refocus.

### D10. Layout

```
src/engine/vim-engine.ts        shared engine (moved dispatch)
src/engine/types.ts             VimEngineHost, LineMode
src/vim-modal-editor.ts         main shell: CustomEditor + engine + rex + altScreen + actions
src/mini/index.ts               public entry (PiMiniVim, schema, types)
src/mini/mini-vim-editor.ts     multi-line shell
src/mini/mini-vim-input.ts      single-row shell + render
src/mini/mini-theme.ts          Theme -> EditorTheme, selection style
src/config/resolve-vim-config.ts pure layered resolver
```

## Risks / Trade-offs

- **[jiti may not resolve the `exports` subpath from a dependency]** → Spike first (task 1) from a real consumer through the test council member. Fallback: document a deep import `@0xkahi/pi-vim-keys/src/mini/index.ts`.
  - *Spike outcome (Pi 1.7.0, pi-arsenal via `file:` dependency):* `@0xkahi/pi-vim-keys/mini` resolved through Pi's jiti loader with no deep-import fallback. Inside `ctx.ui.custom`, the host `TUI` was an instance of the dependency's pi-tui `Container`, and `getKeybindings()` in the dependency returned the same manager object as the host callback, with all user bindings matching. pi-tui therefore resolves to the host copy, and mini controls see the user's `tui.input.submit` / `tui.input.newLine` remaps. Note: Bun hardlinks `file:` dependencies, so consumers must reinstall after files are added to the checkout.
- **[Pi might load the `pi.extensions` manifest of a dependency, registering pi-vim-keys twice]** → Verify in the same spike. If it does, document it and consider moving the manifest behind a separate entry, which is a follow-up decision.
  - *Spike outcome:* Pi does not activate a dependency's `pi.extensions` manifest. With pi-vim-keys 1.3.0 also installed as a regular Pi package, it was listed once with no duplicate-registration warning. In a control run with a fresh agent directory and only pi-arsenal loaded, only pi-arsenal was listed even though its `/mini` import was wired in. No fallback is needed.
- **[Main editor regression from the engine extraction]** → Keep `test/vim-modal-editor-render.test.ts` and `test/paste-undo-redo.test.ts` passing unchanged. Run the full suite after the extraction, before any mini code.
- **[Greater reliance on pi-tui `Editor` internals; the single-row render reads `state` directly]** → Keep all access in `getEditorInternals`, and fall back to `getLines()`/`getCursor()` public APIs where possible.
- **[pi-tui `Editor` insert-mode keybindings such as `tui.editor.*` still run in mini controls]** → These are text-editing bindings, not app actions, which is acceptable. Newline bindings are filtered in the input.
- **[Hardware cursor focus ordering: the mini blur and main focus may arrive in either order]** → `invalidate()` before apply on focus makes the final state depend only on the last focused component.
- **[Consumers across jiti module copies]** → No module-level singletons or caches; config is resolved per factory.

## Migration Plan

1. Run the spike (subpath resolution and manifest loading) with the test council member before investing in the full implementation.
2. Extract the engine and keep the main editor green. This lands with no public API change.
3. Add the config resolver, the mini controls, and the `exports` map.
4. **Pre-ship verification with a council member:** before release, the user will add a dedicated p2p council member that depends on the local pi-vim-keys checkout (for example via a `file:` dependency or `bun link`). The implementer should talk to that member through `p2p_ask` and `p2p_send` to:
   - confirm the spike results;
   - exercise `PiMiniVim.createEditor` and `createInput` in a real `ctx.ui.custom` modal (Esc protocol, fall-through, submit options, one-row rendering at narrow widths, cursor marker, cursor-shape handoff when returning to the main editor);
   - report issues back.

   Use `p2p_ls` to find the member's name once it is connected.
5. Add a changeset (minor version bump) and a README section for the `mini` entry point.

Rollback: the `./mini` subpath is additive. If the engine extraction regresses, revert to the previous `VimModalEditor`; the public extension API is unchanged.

## Open Questions

- Should the input support an optional prompt prefix (pi-tui `Input` has `prompt`)? pi-arsenal does not need one, so it can be added later without changing the engine.
- Exact placeholder styling (the theme's dim color versus a developer-supplied style function). This can be settled during implementation.
