# Design

## Context

`VimEngine` (`src/engine/vim-engine.ts`) already supports normal-mode custom actions via `host.leaderSequences` and `host.onAction(key, { leader })`, and funnels all built-in normal-mode sequences (`f`, `F`, `g`, `d`, `y`, `r`) plus `<leader>` sequences through a single `keySequences.normal.match(data)` dispatch block. Today only `VimModalEditor` (`src/vim-modal-editor.ts`) wires `leaderSequences` and `onAction` using `ConfigLoader`; `MiniVimControl` (`src/mini/mini-vim-control.ts`) omits both.

See `proposal.md` for motivation and scope.

## Goals / Non-Goals

**Goals:**
- Keep `VimEngine` schema-free and minimal (no `VimKeybindSchema` imports or user handler maps inside the engine).
- Reuse `<leader>` vs modifier keybind partitioning between `ConfigLoader` and `MiniVimControl`.
- Support terminal-aware `matchesKey` matching for direct modifier keybinds in mini controls, including `ctrl+j` in `MiniVimInput` normal mode without regressing legacy LF / `tui.input.submit` protection.
- Expose pending sequence state cleanly via `getPendingKey()` without duplicating sequencer state.

**Non-Goals:**
- Factory-level default keybinds on `PiMiniVim.create` (controls are typically 1:1 with factories or have per-layer bindings; callers can share a `keybinds` object across controls directly).
- Custom keybinds or sequence interception in insert, visual, visual-line, or replace modes.
- Intercepting single-key Vim commands (such as `G`), which callers can already intercept before calling `handleInput`.
- Executing user/project pi-vim-keys config `keybinds` inside mini controls.

## Decisions

### 1. Per-control inline handler map on `CommonOptions`
Add `keybinds?: MiniVimKeybinds` (`Partial<Record<VimKeybind, () => boolean | void>>`) and `interceptNormalSequence?: (seq: NormalSequenceMatch) => boolean` to `CommonOptions` in `src/mini/types.ts` so both `MiniVimEditor` and `MiniVimInput` inherit them.

- **Rationale:** Downstream modal layers already pass closures (`onSubmit`, `onChange`, `onModeChange`) into `createEditor` / `createInput`. An inline handler map avoids a boilerplate `switch` statement and flows automatically through existing wrappers typed against `Pick<MiniVimFactory, 'createEditor' | 'createInput'>`.
- **Alternatives considered:**
  - *Declared keybind list/record + single `onKeybind` callback:* Adds indirection and risks key-list/switch drift for typical 2–5 keybind modals.
  - *Factory-level defaults on `PiMiniVim.create`:* Adds merge/override semantics with little benefit since callers can pass a shared `keybinds` object to multiple controls.

### 2. Validate `keybinds` keys at construction time and throw on invalid keys
Validate each key in `options.keybinds` against `VimKeybindSchema` when constructing `MiniVimControl`, throwing a Zod validation error on invalid keys.

- **Rationale:** Matches `PiMiniVim.create`, which validates developer-supplied `config` overrides with Zod and throws on invalid shapes (while reserving `configErrors` for user-edited JSON files). Exporting `VimKeybind` catches invalid keys at type-check time as well.
- **Alternative considered:** Collecting invalid keybinds in a non-throwing error array — rejected because developer-authored keybind maps are code bugs, not external user files.

### 3. Shared `partitionVimKeybinds` helper (`src/utils/partition-keybinds.ts`)
Extract a generic helper `partitionVimKeybinds<T>(record: Partial<Record<VimKeybind, T>>)` that validates/splits entries into:
- `leaderMap: Map<string, T>` (keys stripped of `<leader>`)
- `directMap: Map<string, T>` (modifier chords)
- `leaderSequences?: TimeBasedSequenceOpts` (present when `leaderMap.size > 0`, using `DEFAULT_LEADER_KEY` and `DEFAULT_KEY_TIMEOUT`)

Both `ConfigLoader.initializeAppKeybindingMaps` and `MiniVimControl` use this helper, eliminating duplicated `<leader>` prefix parsing.

### 4. Minimal `VimEngine` extensions
Extend `VimEngineHost` (`src/engine/types.ts`) and `VimEngine` (`src/engine/vim-engine.ts`) with four small changes:
1. Add `NormalSequenceLeader = 'g' | 'd' | 'y' | 'f' | 'F' | 'r'` and `NormalSequenceMatch = { leader: NormalSequenceLeader; seqKey: string }`, plus `interceptNormalSequence?: (seq: NormalSequenceMatch) => boolean` on `VimEngineHost`.
2. In `handleNormalMode`:
   - On completed `<leader>` chord: return `this.host.onAction(matched.seqKey, { leader: true })` (instead of unconditionally returning `true`). Existing `VimModalEditor.handleActionCommands` returns `true` for all configured bindings, preserving main-editor behavior while allowing mini handlers to return `false`.
   - Immediately after the `<leader>` check and before built-in `f`/`F`/`g`/`d`/`y`/`r` dispatch: if `matched.seqKey` is present and `this.host.interceptNormalSequence?.({ leader: matched.leader as NormalSequenceLeader, seqKey: matched.seqKey })` returns `true`, return `true`.
   - For direct (non-leader) actions: pass `{ leader: false, raw: data }` to `onAction(parsed ?? '', { leader: false, raw: data })` so `MiniVimControl` can match direct modifier keybinds with `matchesKey(raw, keybind)` while `VimModalEditor` continues using `key` unchanged.
   - Keep `requestRender()` before invoking `onAction` / `interceptNormalSequence` and return immediately after, so handlers that call `control.dispose()` never trigger post-disposal state access.
3. Add `getPendingKey(): PendingKey | null` on `VimEngine` (delegating to `this.keySequences[mode].pendingKey` for sequence-capable modes, `null` for `altScreen`/`replace`) and forward it on `MiniVimControl`.

### 5. `MiniVimInput` normal-mode `ctrl+j` / newline precedence
In `MiniVimInput.handleInput`, `getKeybindings().matches(data, 'tui.input.newLine')` is currently consumed before `super.handleInput(data)` to prevent raw LF (`\n`, which matches both `ctrl+j` and `enter` in legacy terminals) from submitting or inserting a newline.

To allow normal-mode custom keybinds like `ctrl+j` without breaking legacy LF protection:
- Add a protected helper on `MiniVimControl` (e.g. `hasDirectKeybindMatch(data: string): boolean`) that checks whether any registered direct modifier keybind matches `data` via `matchesKey`.
- In `MiniVimInput.handleInput`, when `this.getMode() === 'normal'` and `this.hasDirectKeybindMatch(data)` is `true`, route directly to `this.engine.handleInput(data)` (bypassing both the newline swallow and `tui.input.submit`). Otherwise keep the existing `tui.input.newLine` swallow.
- Similarly, in `MiniVimControl.handleInput`, if `mode === 'normal'` and `this.hasDirectKeybindMatch(data)` is `true` while `data` also matches `tui.input.submit` (e.g. legacy `ctrl+m` / `ctrl+j`), `hasDirectKeybindMatch` ensures the custom keybind runs instead of unintentionally submitting.

## Risks / Trade-offs

- **Large TypeScript union (`VimKeybind`):** `VimKeybindSchema` expands `VimBaseKey x VimBaseKey` (~15k string literals). → Already used in `PiVimKeysConfig['keybinds']` (`src/schemas/config.schema.ts`); verify `bun run type-check` passes cleanly without noticeable slowdown.
- **Terminal key collisions (`ctrl+i` = Tab, `ctrl+m` = Enter, `ctrl+j` = LF):** Legacy terminals send identical bytes for some modifier chords and control keys. → Using `matchesKey` handles protocol decoding; document terminal collision caveats and pre-dispatch precedence in `docs/pi-mini-vim.md`.
- **Returning `false` from a completed `<leader>` handler:** The first key (Space) was already consumed and returned `true`, while the completing key returns `false` so the outer modal can react. → Explicitly specified and tested so callers understand the contract.
