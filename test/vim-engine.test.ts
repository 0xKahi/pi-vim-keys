import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Editor, type EditorTheme, getKeybindings, KeybindingsManager, setKeybindings, TUI_KEYBINDINGS, TuiMainScreen } from '@earendil-works/pi-tui';
import { normalModeRemapToSequence, type ResolvedMiniVimConfig } from '../src/config/resolve-vim-config';
import type { LineMode, VimEngineHost } from '../src/engine/types';
import { VimEngine } from '../src/engine/vim-engine';

const identity = (text: string) => text;
const editorTheme: EditorTheme = {
  borderColor: identity,
  selectList: { selectedPrefix: identity, selectedText: identity, description: identity, scrollInfo: identity, noMatch: identity },
};
const escapeRemap = { type: 'single', key: 'escape' } as const;
const kjRemap = { type: 'sequence', firstKey: 'k', secondKey: 'j' } as const;
const up = '\x1b[A';
const down = '\x1b[B';

function makeEngine({
  text = 'abc',
  lineMode = 'multi',
  remap = escapeRemap,
  onAction,
}: {
  text?: string;
  lineMode?: LineMode;
  remap?: ResolvedMiniVimConfig['normalModeRemap'];
  onAction?: VimEngineHost['onAction'];
} = {}) {
  const terminal = { rows: 24, columns: 80, write() {} };
  const tui = new TuiMainScreen(terminal as unknown as ConstructorParameters<typeof TuiMainScreen>[0], false);
  const editor = new Editor(tui, editorTheme);
  editor.setText(text);
  const fallback = mock((data: string) => editor.handleInput(data));
  const submit = mock((_data: string) => {});
  const getSelectionStyle = mock(identity);
  const engine = new VimEngine({
    editor,
    tui,
    fallback,
    submit,
    lineMode,
    config: { toNormalModeSequence: normalModeRemapToSequence(remap), getModeColors: () => '#ffffff' },
    onAction,
    getSelectionStyle,
    isFocused: () => false,
    notifyChange: value => editor.onChange?.(value),
    requestRender: () => {},
    isHardwareCursorEnabled: () => false,
  });

  function snapshot() {
    return { text: editor.getText(), cursor: editor.getCursor(), mode: engine.getMode(), label: engine.modeLabel };
  }

  function highlight() {
    const width = 40;
    engine.renderVisualHighlight(editor.render(width), width, 0);
  }

  engine.handleInput('g');
  engine.handleInput('g');
  engine.handleInput('0');
  return { editor, engine, fallback, submit, getSelectionStyle, snapshot, highlight };
}

let previousKeybindings: KeybindingsManager;
beforeEach(() => {
  previousKeybindings = getKeybindings();
  setKeybindings(new KeybindingsManager(TUI_KEYBINDINGS));
});
afterEach(() => setKeybindings(previousKeybindings));

describe('VimEngine input ownership', () => {
  it('handles x over a character and on an empty line', () => {
    const { editor, engine, snapshot } = makeEngine({ text: 'a' });

    expect(engine.handleInput('x')).toBe(true);
    expect(editor.getText()).toBe('');
    const before = snapshot();
    expect(engine.handleInput('x')).toBe(true);
    expect(snapshot()).toEqual(before);
  });

  it('lets unused normal and visual keys fall through unchanged', () => {
    const { engine, fallback, snapshot } = makeEngine();
    const normal = snapshot();
    expect(engine.handleInput('q')).toBe(false);
    expect(snapshot()).toEqual(normal);

    expect(engine.handleInput('v')).toBe(true);
    const visual = snapshot();
    expect(engine.handleInput('q')).toBe(false);
    expect(snapshot()).toEqual(visual);
    expect(fallback).not.toHaveBeenCalled();
  });

  it('handles movement even at a boundary', () => {
    const { engine, editor, snapshot } = makeEngine({ text: 'first\nlast' });

    const first = snapshot();
    expect(engine.handleInput('h')).toBe(true);
    expect(engine.handleInput('k')).toBe(true);
    expect(snapshot()).toEqual(first);

    expect(engine.handleInput('j')).toBe(true);
    expect(editor.getCursor().line).toBe(1);
    const last = snapshot();
    expect(engine.handleInput('j')).toBe(true);
    expect(snapshot()).toEqual(last);
  });

  it('handles pending and completed chords, including completed no-ops', () => {
    const { engine, editor, snapshot } = makeEngine({ text: 'first\nlast' });
    const before = snapshot();

    expect(engine.handleInput('g')).toBe(true);
    expect(engine.handleInput('g')).toBe(true);
    expect(snapshot()).toEqual(before);

    expect(engine.handleInput('d')).toBe(true);
    expect(engine.modeLabel).toContain('d');
    expect(editor.getText()).toBe('first\nlast');
    expect(engine.handleInput('d')).toBe(true);
    expect(editor.getText()).toBe('last');
  });

  it('handles both keys of the kj remap without leaving k in the buffer', () => {
    const { engine, editor } = makeEngine({ remap: kjRemap });
    expect(engine.handleInput('A')).toBe(true);
    expect(engine.handleInput('k')).toBe(true);
    expect(engine.handleInput('j')).toBe(true);
    expect(engine.getMode()).toBe('normal');
    expect(editor.getText()).toBe('abc');
  });

  it('handles normal submit and host actions', () => {
    const onAction = mock(() => true);
    const { engine, submit } = makeEngine({ onAction });

    expect(engine.handleInput('\r')).toBe(true);
    expect(submit).toHaveBeenCalledWith('\r');
    expect(engine.handleInput('q')).toBe(true);
    expect(onAction).toHaveBeenCalledWith('q', { leader: false });
  });

  it('consumes ignored keys in replace mode without submitting or falling back', () => {
    const { engine, snapshot, fallback, submit } = makeEngine();

    expect(engine.handleInput('R')).toBe(true);
    const before = snapshot();
    expect(engine.handleInput('\r')).toBe(true);
    expect(engine.handleInput(up)).toBe(true);
    expect(snapshot()).toEqual(before);
    expect(submit).not.toHaveBeenCalled();
    expect(fallback).not.toHaveBeenCalled();
  });
});

describe('VimEngine Escape protocol', () => {
  it('leaves insert mode when Escape is the remap', () => {
    const { engine, fallback } = makeEngine();

    expect(engine.handleInput('i')).toBe(true);
    expect(engine.handleEscape()).toBe(true);
    expect(engine.getMode()).toBe('normal');
    expect(fallback).not.toHaveBeenCalled();
  });

  it('does not forward Escape or change insert state when kj is the remap', () => {
    const { engine, snapshot, fallback } = makeEngine({ remap: kjRemap });

    engine.handleInput('i');
    engine.handleInput('k');
    const before = snapshot();
    fallback.mockClear();

    expect(engine.handleEscape()).toBe(false);
    expect(engine.handleInput('\x1b')).toBe(false);
    expect(snapshot()).toEqual(before);
    expect(fallback).not.toHaveBeenCalled();
    expect(engine.handleInput('j')).toBe(true);
    expect(engine.getMode()).toBe('normal');
  });

  it.each(['v', 'V'] as const)('leaves visual mode and clears its highlight after %s', key => {
    const { engine, highlight, getSelectionStyle } = makeEngine();
    engine.handleInput(key);
    engine.handleInput('l');
    highlight();
    expect(getSelectionStyle).toHaveBeenCalled();
    getSelectionStyle.mockClear();

    expect(engine.handleEscape()).toBe(true);
    expect(engine.getMode()).toBe('normal');
    highlight();
    expect(getSelectionStyle).not.toHaveBeenCalled();
  });

  it('leaves replace mode', () => {
    const { engine } = makeEngine();
    engine.handleInput('R');
    expect(engine.handleEscape()).toBe(true);
    expect(engine.getMode()).toBe('normal');
  });

  it('cancels a pending normal sequence without editing', () => {
    const { engine, snapshot } = makeEngine();
    const before = snapshot();

    expect(engine.handleInput('d')).toBe(true);
    expect(engine.modeLabel).not.toBe(before.label);
    expect(engine.handleEscape()).toBe(true);
    expect(snapshot()).toEqual(before);
    expect(engine.handleInput('d')).toBe(true);
    expect(engine.modeLabel).not.toBe(before.label);
  });

  it('does nothing in idle normal mode', () => {
    const { engine, snapshot, fallback } = makeEngine();
    const before = snapshot();

    expect(engine.handleEscape()).toBe(false);
    expect(snapshot()).toEqual(before);
    expect(fallback).not.toHaveBeenCalled();
  });
});

describe('VimEngine single-line policy', () => {
  it('lets vertical keys fall through in normal mode and j/k in visual mode', () => {
    const { engine, snapshot, fallback } = makeEngine({ lineMode: 'single' });
    const normal = snapshot();
    for (const key of ['j', 'k', up, down]) expect(engine.handleInput(key)).toBe(false);
    expect(snapshot()).toEqual(normal);

    engine.handleInput('v');
    const visual = snapshot();
    for (const key of ['j', 'k']) expect(engine.handleInput(key)).toBe(false);
    expect(snapshot()).toEqual(visual);
    expect(fallback).not.toHaveBeenCalled();
  });

  it('lets arrows fall through without forwarding them but inserts j', () => {
    const { engine, editor, snapshot, fallback } = makeEngine({ lineMode: 'single' });
    engine.handleInput('i');
    const insert = snapshot();

    for (const key of [up, down]) expect(engine.handleInput(key)).toBe(false);
    expect(snapshot()).toEqual(insert);
    expect(fallback).not.toHaveBeenCalled();

    expect(engine.handleInput('j')).toBe(true);
    expect(editor.getText()).toBe('jabc');
    expect(fallback).toHaveBeenCalledWith('j');
  });

  it('handles o and O without opening lines, and dd clears the value', () => {
    const { engine, editor, snapshot } = makeEngine({ lineMode: 'single' });
    const normal = snapshot();

    for (const key of ['o', 'O']) expect(engine.handleInput(key)).toBe(true);
    expect(snapshot()).toEqual(normal);

    expect(engine.handleInput('d')).toBe(true);
    expect(engine.handleInput('d')).toBe(true);
    expect(editor.getLines()).toEqual(['']);
    expect(engine.getMode()).toBe('normal');

    expect(engine.handleInput('p')).toBe(true);
    expect(editor.getLines()).toEqual(['abc']);
  });

  it.each([
    ['p', 'aabcbc'],
    ['P', 'abcabc'],
  ] as const)('pastes a line-wise yank via %s on the same line', (key, expected) => {
    const { engine, editor } = makeEngine({ lineMode: 'single' });

    expect(engine.handleInput('y')).toBe(true);
    expect(engine.handleInput('y')).toBe(true);
    expect(engine.handleInput(key)).toBe(true);
    expect(editor.getLines()).toEqual([expected]);
  });

  it('flattens a register containing line breaks when pasting into one line', () => {
    const { engine, editor } = makeEngine({ lineMode: 'single', text: 'abc\ndef' });
    engine.handleInput('V');
    engine.handleInput('G');
    engine.handleInput('y');
    editor.setText('');
    expect(engine.handleInput('p')).toBe(true);
    expect(editor.getLines()).toEqual(['abc def']);
  });
});
