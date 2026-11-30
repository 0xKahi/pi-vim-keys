import { describe, expect, it } from 'bun:test';
import { CURSOR_MARKER, type TUI } from '@earendil-works/pi-tui';
import { HardwareCursorController } from '../src/editor/hardware-cursor-controller';

function makeController(hardwareCursor = true) {
  const writes: string[] = [];
  const tui = {
    getShowHardwareCursor: () => hardwareCursor,
    terminal: { write: (data: string) => writes.push(data) },
  } as unknown as TUI;
  return { controller: new HardwareCursorController(tui), writes };
}

it('reapplies the same shape after invalidate without resetting the terminal', () => {
  const { controller, writes } = makeController();

  controller.apply('normal');
  controller.apply('normal');
  controller.invalidate();
  expect(writes).toEqual(['\x1b[2 q']);
  controller.apply('normal');

  expect(writes).toEqual(['\x1b[2 q', '\x1b[2 q']);
});

describe('HardwareCursorController replace mode', () => {
  it('emits the replace underline shape on apply', () => {
    const { controller, writes } = makeController();

    controller.apply('replace');

    expect(writes).toEqual(['\x1b[4 q']);
  });

  it('uses a shape distinct from normal and insert', () => {
    const replace = makeController();
    const normal = makeController();
    const insert = makeController();

    replace.controller.apply('replace');
    normal.controller.apply('normal');
    insert.controller.apply('insert');

    expect(replace.writes).not.toEqual(normal.writes);
    expect(replace.writes).not.toEqual(insert.writes);
  });

  it('returns to the next mode shape after replace', () => {
    const { controller, writes } = makeController();

    controller.apply('replace');
    controller.apply('normal');

    expect(writes).toEqual(['\x1b[4 q', '\x1b[2 q']);
  });
});

describe('HardwareCursorController.stripFakeCursor', () => {
  it('strips pi-tui APC fake-cursor markers when hardware cursor is enabled', () => {
    const { controller } = makeController(true);
    const lines = [`ab${CURSOR_MARKER}\x1b_pi:fc\x07c\x1b_pi:/fc\x07de`];

    controller.stripFakeCursor(lines);

    expect(lines).toEqual([`ab${CURSOR_MARKER}cde`]);
  });

  it('strips legacy reverse-video fake-cursor markers when hardware cursor is enabled', () => {
    const { controller } = makeController(true);
    const lines = [`ab${CURSOR_MARKER}\x1b[7mc\x1b[0mde`];

    controller.stripFakeCursor(lines);

    expect(lines).toEqual([`ab${CURSOR_MARKER}cde`]);
  });

  it('leaves APC fake-cursor markers intact when hardware cursor is disabled', () => {
    const { controller } = makeController(false);
    const line = `ab${CURSOR_MARKER}\x1b_pi:fc\x07c\x1b_pi:/fc\x07de`;
    const lines = [line];

    controller.stripFakeCursor(lines);

    expect(lines).toEqual([line]);
  });
});
