# src/engine/

- [`src/engine/vim-engine.ts`](vim-engine.ts) composes the pi-tui editor controllers. It owns modes, per-mode key sequencers, replace sessions, character search, visual anchors and overlays, and terminal cursor shapes.
- [`src/engine/types.ts`](types.ts) defines `VimEngineHost`, `VimEngineConfig`, and `LineMode`. The host supplies base input fallback, submit, focus, render services, and selection styling. Config supplies the insert-to-normal remap, mode colors and optional mouse toggle.
- [`src/vim-modal-editor.ts`](../vim-modal-editor.ts) is the Pi `CustomEditor` shell. It supplies direct and leader action hooks, handles Rex paste locking before dispatch, and owns the alt-screen controller and its sequencer. The engine treats alt-screen as opaque but preserves its cursor shape and resets normal sequences at its boundaries.

## Input ownership

`handleInput(data)` reports whether Vim used the key, not whether it changed text or moved the caret. Commands (even at a boundary), pending and completed sequences, normal-mode submit, and handled host actions return `true`. Unused normal- and visual-mode keys fall through. Insert input is passed to the host's text editor and is handled; replace consumes all keys, including ignored keys like Enter.

`handleEscape()` is equivalent to passing Escape to `handleInput`. Escape only consumes the key to apply the single-key insert remap, leave visual/visual-line/replace, or cancel a pending normal chord. The main shell forwards unhandled insert-mode Escape to `CustomEditor` so Pi can still interrupt; it does not forward unhandled normal-mode input.

With `lineMode: 'single'`, normal/visual `j` and `k` are not movement commands, and normal/insert Up and Down fall through. Normal `o` and `O` are handled no-ops, `dd` clears the line as usual, and register pastes insert text on the same line with any line breaks replaced by spaces.

Each engine owns a `MouseController`. It uses the current hit test to call `mousePlace` (preserve mode and anchor), `mouseSelect` (fresh drag), `mouseWord` or `mouseLine`. These clear pending chords and use the same cursor and compass as keyboard commands. Visual `c` saves the range, removes its character span and enters insert mode, retaining an empty replacement row for line selections.

Characterwise visual mode registers `ib`, `ab`, `iq` and `aq` on its own sequencer. Completed text objects are always consumed; a miss leaves the cursor and anchor unchanged.

The shell renders the base editor and hands its rows and scroll offset to the engine for visual highlighting. It uses the engine to compose mode labels onto the base border and restores/reapplies the engine's hardware cursor shape on blur/focus.
