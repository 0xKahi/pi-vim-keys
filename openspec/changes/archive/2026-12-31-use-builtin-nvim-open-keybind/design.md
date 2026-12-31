# Design

## Context

See `proposal.md` for motivation. Built-in `pi-vim-keys` actions are enumerated in `VIM_KEYS_EDITOR_KEYBINDINGS` (`src/schemas/keybind.schema.ts`), classified by `ConfigLoader` as `{ kind: 'editor', target }`, and dispatched directly in `VimModalEditor.handleActionCommands` (`src/vim-modal-editor.ts`). Dependencies for those actions (such as `rexMode` and `runCommand`) are injected into `VimModalEditor` via `VimModalEditorOpts` from `src/index.ts`.

## Goals / Non-Goals

**Goals:**
- Treat opening Neovim as a first-class built-in editor action (`pi.vimKeys.nvimOpen`), matching `pi.vimKeys.altScreenMode`, `pi.vimKeys.toggleRexMode`, and `pi.vimKeys.rexPaste`.
- Remove the internal `pi.events` subscription from `src/index.ts`.

**Non-Goals:**
- Changing Neovim pairing, socket protocol, Rex launch behavior, or Lua companion bindings.
- Adding a default keybinding for `pi.vimKeys.nvimOpen`.
- Keeping a backwards-compatibility alias for `pi.vimKeys.event:nvim.open`.

## Decisions

### Direct callback injection via `VimModalEditorOpts`
Pass `openNvim: pair.open` (typed as `openNvim?: () => void`) in `VimModalEditorOpts` when constructing `VimModalEditor` in `src/index.ts`, and invoke `this.openNvim?.()` in `VimModalEditor.handleActionCommands` when `bind.kind === 'editor'` and `bind.target === 'pi.vimKeys.nvimOpen'`.

- **Why**: Matches how `rexMode` and `runCommand` are wired, keeps `session` lifecycle ownership inside `src/index.ts`, and avoids exposing `createNvimPair` internals to `VimModalEditor`. Since `pair.open` is a no-op once `pair.dispose()` runs on `session_shutdown` or session switch, a stale editor reference cannot open a disposed session's pair.
- **Alternative considered**: Keeping `pi.events.on('pi.vimKeys.event:nvim.open', ...)` as a compatibility alias. Rejected because the goal is a clean replacement with a single canonical binding and no self-event bus usage.

### Regenerate published JSON Schema
Adding `'pi.vimKeys.nvimOpen': true` to `VIM_KEYS_EDITOR_KEYBINDINGS` automatically updates `VimKeysEditorKeybindSchema` and `CombinedKeybindSchema`. Running `bun run buildSchema` updates `assets/config.schema.json`, which `test/config-schema.test.ts` validates against both runtime schemas and documented JSON examples.

## Risks / Trade-offs

- **Breaking config change** → Existing configs using `"pi.vimKeys.event:nvim.open"` will still parse as an external event string (since `pi.vimKeys.event:*` is open-ended) but will no longer trigger Neovim. Mitigate by documenting the migration clearly in `docs/configuration.md` and release notes / changeset.

## Migration Plan

Users with `"pi.vimKeys.event:nvim.open"` in their `pi-vim-keys` config `keybinds` replace it with `"pi.vimKeys.nvimOpen"`. No Neovim companion changes are required.
