import { describe, expect, it } from 'bun:test';
import { Editor, type EditorTheme, TuiMainScreen } from '@earendil-works/pi-tui';
import { MovementController } from '../src/editor/movement-controller';
import { TextEditController } from '../src/editor/text-edit-controller';
import { getEditorInternals } from '../src/editor/types';

function setup(text: string, line = 0, col = 0) {
  const terminal = { rows: 30, columns: 200, write() {}, on() {}, off() {}, hideCursor() {}, showCursor() {} };
  const tui = new TuiMainScreen(terminal as unknown as ConstructorParameters<typeof TuiMainScreen>[0], false);
  const editor = new Editor(tui, { borderColor: (text: string) => text, selectList: {} } as EditorTheme);
  editor.setText(text);
  const state = getEditorInternals(editor).state;
  if (!state) throw new Error('missing editor state');
  state.cursorLine = line;
  state.cursorCol = col;
  const host = {
    isFocused: () => false,
    notifyChange: () => {},
    requestRender: () => {},
    isHardwareCursorEnabled: () => false,
  };
  return { editor, movement: new MovementController(editor, host), edits: new TextEditController(editor, host) };
}

describe('word motions', () => {
  for (const [key, direction, pos, includePunctuation, from, expected] of [
    ['w', 'forward', 'start', false, 0, 4],
    ['W', 'forward', 'start', true, 0, 8],
    ['b', 'backward', 'start', false, 6, 4],
    ['B', 'backward', 'start', true, 6, 0],
    ['e', 'forward', 'end', false, 0, 2],
    ['E', 'forward', 'end', true, 0, 6],
    ['ge', 'backward', 'end', false, 6, 2],
    ['gE', 'backward', 'end', true, 8, 6],
  ] as const) {
    it(`${key} preserves token boundaries`, () => {
      const { editor, movement } = setup('one,two three', 0, from);
      expect(movement.jumpWord(direction, { pos, includePunctuation })).toBe(true);
      expect(editor.getCursor()).toEqual({ line: 0, col: expected });
    });
  }

  for (const includePunctuation of [false, true]) {
    for (const pos of ['start', 'end'] as const) {
      it(`skips blank lines in both directions (${pos}, punctuation=${includePunctuation})`, () => {
        const { editor, movement } = setup('one\n\n  \ntwo', 0, 3);
        expect(movement.jumpWord('forward', { pos, includePunctuation })).toBe(true);
        expect(editor.getCursor()).toEqual({ line: 3, col: pos === 'start' ? 0 : 2 });
        expect(movement.jumpWord('backward', { pos, includePunctuation })).toBe(true);
        expect(editor.getCursor()).toEqual({ line: 0, col: pos === 'start' ? 0 : 2 });
      });
    }
  }

  for (const token of ['ab😀', 'ab👩‍💻', 'ab𐐀']) {
    it(`lands E and gE on the last grapheme of ${token}`, () => {
      const { editor, movement, edits } = setup(`${token} cd`);
      expect(movement.jumpWord('forward', { pos: 'end', includePunctuation: true })).toBe(true);
      expect(editor.getCursor().col).toBe(2);
      expect(edits.delete('forward')).toBe(true);
      expect(editor.getText()).toBe('ab cd');
      const backward = setup(`${token} cd`, 0, token.length + 1);
      expect(backward.movement.jumpWord('backward', { pos: 'end', includePunctuation: true })).toBe(true);
      expect(backward.editor.getCursor().col).toBe(2);
    });
  }

  it('lands e and ge at the start of an astral letter', () => {
    const { editor, movement } = setup('ab𐐀 cd');
    movement.jumpWord('forward', { pos: 'end', includePunctuation: false });
    expect(editor.getCursor().col).toBe(2);
    movement.jumpWord('forward', { pos: 'start', includePunctuation: false });
    movement.jumpWord('backward', { pos: 'end', includePunctuation: false });
    expect(editor.getCursor().col).toBe(2);
  });

  it('does not move when no token exists in the requested direction', () => {
    const { movement } = setup('\n  \n');
    expect(movement.jumpWord('forward', { pos: 'start', includePunctuation: false })).toBe(false);
    expect(movement.jumpWord('backward', { pos: 'end', includePunctuation: true })).toBe(false);
  });
});

it('Fa from column zero on line 2 searches the preceding line', () => {
  const { editor, movement } = setup('a cat\napple', 1, 0);
  expect(movement.findChar('backward', 'a')).toBe(true);
  expect(editor.getCursor()).toEqual({ line: 0, col: 3 });
});
