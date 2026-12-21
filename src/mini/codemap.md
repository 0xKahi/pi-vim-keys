# src/mini/

- [`index.ts`](index.ts) exposes the side-effect-free `@0xkahi/pi-vim-keys/mini` API. `PiMiniVim.create` resolves config once per factory via [the config resolver](../config/resolve-vim-config.ts), then shares the resolved engine config across its controls.
- [`mini-vim-control.ts`](mini-vim-control.ts) extends pi-tui's `Editor` and hosts the [Vim engine](../engine/codemap.md). It owns submit, mode callbacks, terminal cursor handoff and local `handleMouse` forwarding. Hosts return the result to preserve focus and capture. The factory resolves `mouse` (default true) with overrides last. It supplies no app or leader hooks.
- [`mini-vim-editor.ts`](mini-vim-editor.ts) reuses pi-tui's wrapping and vertical scrolling, with optional borders, a mode label, and the engine's selection overlay and hit test. Both account for hidden rows and border visibility.
- [`mini-vim-input.ts`](mini-vim-input.ts) filters newlines and renders a single horizontally scrolled row with its own selection projection, placeholder, optional mode-letter prefix (`modePrefix`), and caret. The hit test uses the visible slice start and displayed prefix width; placeholder text is not selectable.
- [`mini-theme.ts`](mini-theme.ts) adapts Pi's theme for the controls; [`types.ts`](types.ts) defines their options.

See the [embedding guide](../../docs/pi-mini-vim.md) and `test/mini-*.test.ts` for the public API and verified behavior.
