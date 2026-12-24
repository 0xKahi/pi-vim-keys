import { PiMiniVim } from '@0xkahi/pi-vim-keys/mini';
import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
import { type Component, type Focusable, matchesKey, type TuiMouseEvent } from '@earendil-works/pi-tui';

export function editNote(ctx: ExtensionContext) {
  return ctx.ui.custom<{ name: string; body: string } | null>((tui, theme, _kb, done) => {
    const vim = PiMiniVim.create({ tui, theme, cwd: ctx.cwd });
    const name = vim.createInput({ placeholder: 'Note name' });
    const body = vim.createEditor({
      initialMode: 'insert',
      onSubmit: text => done({ name: name.getExpandedText(), body: text }),
    });

    let active: typeof name | typeof body = body;
    let focused = false;
    let bodyHeight = 0;
    let mouseTarget: typeof name | typeof body | undefined;
    function focus(next: typeof active) {
      active.focused = false;
      active = next;
      active.focused = focused;
      tui.requestRender();
    }

    const layer: Component & Focusable & { dispose(): void } = {
      get focused() {
        return focused;
      },
      set focused(value) {
        focused = value;
        active.focused = value;
      },
      render(width) {
        const bodyRows = body.render(width);
        bodyHeight = bodyRows.length;
        return [...name.render(width), ...bodyRows]; // name is always one row
      },
      handleMouse(event: TuiMouseEvent) {
        const hit = event.y < 1 ? name : body;
        if (event.type === 'press') mouseTarget = hit;
        // Drags and releases stay with the control that was pressed.
        const captured = event.type === 'drag' || event.type === 'release';
        const target = captured ? (mouseTarget ?? hit) : hit;
        if (event.type === 'release') mouseTarget = undefined;
        const result = target.handleMouse(target === name ? { ...event, height: 1 } : { ...event, y: event.y - 1, height: bodyHeight });
        if (result?.focus && target !== active) focus(target);
        return result;
      },
      invalidate() {
        name.invalidate();
        body.invalidate();
      },
      handleInput(data) {
        if (matchesKey(data, 'escape')) {
          if (!active.handleEscape()) done(null);
          return;
        }
        if (matchesKey(data, 'tab')) {
          focus(active === name ? body : name);
          return;
        }
        if (active === name) {
          if (!name.handleInput(data)) {
            // The layer can use j/k in normal mode to move to the editor.
            if (data === 'j' || data === 'k') focus(body);
          }
        } else {
          body.handleInput(data);
        }
      },
      dispose() {
        name.dispose();
        body.dispose();
      },
    };
    return layer;
  });
}
