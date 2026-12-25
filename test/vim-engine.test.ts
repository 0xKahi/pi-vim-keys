import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Editor, type EditorTheme, getKeybindings, KeybindingsManager, setKeybindings, TUI_KEYBINDINGS, TuiMainScreen } from '@earendil-works/pi-tui';
import { normalModeRemapToSequence, type ResolvedMiniVimConfig } from '../src/config/resolve-vim-config';
import { getEditorInternals } from '../src/editor/types';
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
const spaceLeader = { leader: 'space', sequences: ['q'], timeout: 1000 } satisfies NonNullable<VimEngineHost['leaderSequences']>;

function makeEngine({
  text = 'abc',
  lineMode = 'multi',
  remap = escapeRemap,
  onAction,
  leaderSequences,
  interceptNormalSequence,
}: {
  text?: string;
  lineMode?: LineMode;
  remap?: ResolvedMiniVimConfig['normalModeRemap'];
  onAction?: VimEngineHost['onAction'];
  leaderSequences?: VimEngineHost['leaderSequences'];
  interceptNormalSequence?: VimEngineHost['interceptNormalSequence'];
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
    leaderSequences,
    interceptNormalSequence,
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

describe('VimEngine lifecycle resets', () => {
  it('uninstalls focus handoff idempotently and preserves the current value', () => {
    const { engine, editor } = makeEngine();
    engine.uninstallFocusHandoff();
    engine.installFocusHandoff();
    const descriptor = Object.getOwnPropertyDescriptor(editor, 'focused');
    engine.installFocusHandoff();
    expect(Object.getOwnPropertyDescriptor(editor, 'focused')?.set).toBe(descriptor?.set);
    editor.focused = true;
    engine.uninstallFocusHandoff();
    engine.uninstallFocusHandoff();
    expect(Object.getOwnPropertyDescriptor(editor, 'focused')).toEqual({
      value: true,
      writable: true,
      enumerable: true,
      configurable: true,
    });
    engine.installFocusHandoff();
    editor.focused = false;
    engine.uninstallFocusHandoff();
    expect(editor.focused).toBe(false);
  });

  it('resets inactive sequencers too', () => {
    const { engine } = makeEngine({ remap: kjRemap });
    engine.handleInput('g');
    engine.setMode('visual');
    engine.handleInput('f');
    engine.setMode('insert');
    engine.handleInput('k');
    engine.resetPendingSequences();
    for (const mode of ['normal', 'visual', 'insert'] as const) {
      engine.setMode(mode);
      expect(engine.getPendingKey()).toBeNull();
    }
    engine.handleInput('j');
    expect(engine.getMode()).toBe('insert');
  });

  it.each(['normal', 'visual', 'visualLine', 'insert'] as const)('clears %s chords across alt-screen transitions', mode => {
    const { engine } = makeEngine({ remap: kjRemap });
    engine.setMode(mode);
    engine.handleInput(mode === 'insert' ? 'k' : 'g');
    expect(engine.getPendingKey()).not.toBeNull();
    engine.setMode('altScreen');
    engine.setMode(mode);
    expect(engine.getPendingKey()).toBeNull();
    engine.handleInput(mode === 'insert' ? 'k' : 'g');
    expect(engine.getPendingKey()).not.toBeNull();
  });
});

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
    expect(onAction).toHaveBeenCalledWith('q', { leader: false, raw: 'q' });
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

describe('VimEngine normal sequence hooks', () => {
  it('lets the host intercept gg before moving the cursor', () => {
    const interceptNormalSequence = mock(() => true);
    const { editor, engine } = makeEngine({ text: 'first\nlast', interceptNormalSequence });
    interceptNormalSequence.mockClear();
    engine.handleInput('G');
    const cursor = editor.getCursor();
    expect(cursor.line).toBe(1);

    expect(engine.handleInput('g')).toBe(true);
    expect(interceptNormalSequence).not.toHaveBeenCalled();
    expect(engine.handleInput('g')).toBe(true);
    expect(interceptNormalSequence).toHaveBeenCalledWith({ leader: 'g', seqKey: 'g' });
    expect(editor.getCursor()).toEqual(cursor);
  });

  it('runs the built-in dd when the host declines to intercept', () => {
    const interceptNormalSequence = mock(() => false);
    const { editor, engine } = makeEngine({ text: 'first\nlast', interceptNormalSequence });

    expect(engine.handleInput('d')).toBe(true);
    expect(engine.handleInput('d')).toBe(true);
    expect(interceptNormalSequence).toHaveBeenCalledWith({ leader: 'd', seqKey: 'd' });
    expect(editor.getText()).toBe('last');
  });

  it.each([
    ['f', 'a'],
    ['F', 'a'],
    ['r', 'z'],
  ] as const)('passes the character payload for %s to the host', (leader, seqKey) => {
    const interceptNormalSequence = mock(() => true);
    const { engine } = makeEngine({ interceptNormalSequence });

    expect(engine.handleInput(leader)).toBe(true);
    expect(engine.handleInput(seqKey)).toBe(true);
    expect(interceptNormalSequence).toHaveBeenCalledWith({ leader, seqKey });
  });

  it('lets a declined leader chord fall through without calling the interceptor', () => {
    const onAction = mock(() => false);
    const interceptNormalSequence = mock(() => true);
    const { engine } = makeEngine({ onAction, leaderSequences: spaceLeader, interceptNormalSequence });
    interceptNormalSequence.mockClear();

    expect(engine.handleInput(' ')).toBe(true);
    expect(engine.handleInput('q')).toBe(false);
    expect(onAction).toHaveBeenCalledWith('q', { leader: true });
    expect(interceptNormalSequence).not.toHaveBeenCalled();
  });

  it.each([
    ['q', 'q'],
    ['abc', ''],
  ])('passes raw input %s to a direct action that declines it', (raw, key) => {
    const onAction = mock(() => false);
    const { engine } = makeEngine({ onAction });

    expect(engine.handleInput(raw)).toBe(false);
    expect(onAction).toHaveBeenCalledWith(key, { leader: false, raw });
  });

  it('reports pending keys until completion or Escape, and none in replace mode', () => {
    const { engine } = makeEngine({ onAction: () => true, leaderSequences: spaceLeader });

    expect(engine.getPendingKey()).toBeNull();
    engine.handleInput('g');
    expect(engine.getPendingKey()).toEqual({ leader: 'g' });
    engine.handleInput('g');
    expect(engine.getPendingKey()).toBeNull();

    engine.handleInput(' ');
    expect(engine.getPendingKey()).toEqual({ leader: 'space' });
    engine.handleInput('q');
    expect(engine.getPendingKey()).toBeNull();

    engine.handleInput(' ');
    expect(engine.getPendingKey()).toEqual({ leader: 'space' });
    expect(engine.handleEscape()).toBe(true);
    expect(engine.getPendingKey()).toBeNull();

    engine.handleInput('R');
    expect(engine.getMode()).toBe('replace');
    expect(engine.getPendingKey()).toBeNull();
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

it('changes keyboard-selected lines without joining neighboring lines', () => {
  const { engine, editor } = makeEngine({ text: 'one\ntwo\nthree\nfour' });
  for (const key of ['g', 'g', 'j', 'V', 'j', 'c', 'X']) engine.handleInput(key);
  expect(engine.getMode()).toBe('insert');
  expect(editor.getText()).toBe('one\nX\nfour');
});

describe('VimEngine mouse selection operations', () => {
  const range = (engine: VimEngine) => {
    const r = engine.getVisualSelectionRange();
    return r && { type: r.type, start: r.start, end: r.end, cursor: r.cursor };
  };

  it.each(['normal', 'insert', 'replace'] as const)('places the cursor in %s mode without changing mode or text', mode => {
    const { engine, snapshot } = makeEngine({ text: 'abc\ndef' });
    if (mode === 'insert') engine.handleInput('i');
    if (mode === 'replace') engine.handleInput('R');
    expect(engine.mousePlace({ line: 1, col: 1 })).toBe(true);
    expect(snapshot()).toMatchObject({ text: 'abc\ndef', cursor: { line: 1, col: 1 }, mode });
  });

  it('clamps past-end clicks to the last character except in insert and replace', () => {
    const { engine, editor } = makeEngine({ text: 'abc' });
    engine.mousePlace({ line: 0, col: 3 });
    expect(editor.getCursor()).toEqual({ line: 0, col: 2 });
    engine.handleInput('i');
    engine.mousePlace({ line: 0, col: 3 });
    expect(editor.getCursor()).toEqual({ line: 0, col: 3 });
  });

  it('places on empty lines and clamps out-of-range lines', () => {
    const { engine, editor } = makeEngine({ text: 'abc\n\ndef' });
    engine.mousePlace({ line: 1, col: 5 });
    expect(editor.getCursor()).toEqual({ line: 1, col: 0 });
    engine.mousePlace({ line: 9, col: 0 });
    expect(editor.getCursor()).toEqual({ line: 2, col: 0 });
  });

  it('keeps the anchor and mode when clicking across it in visual modes', () => {
    const { engine, snapshot } = makeEngine({ text: 'abcdef' });
    engine.mousePlace({ line: 0, col: 3 });
    engine.handleInput('v');
    engine.mousePlace({ line: 0, col: 1 });
    expect(snapshot().mode).toBe('visual');
    expect(range(engine)).toMatchObject({ start: { line: 0, col: 1 }, end: { line: 0, col: 4 }, cursor: { line: 0, col: 1 } });
  });

  it('keeps line anchors across lines in visual-line mode', () => {
    const { engine, snapshot } = makeEngine({ text: 'a\nb\nc' });
    engine.mousePlace({ line: 1, col: 0 });
    engine.handleInput('V');
    engine.mousePlace({ line: 0, col: 0 });
    expect(snapshot().mode).toBe('visualLine');
    expect(range(engine)).toMatchObject({ type: 'line', start: { line: 0, col: 0 }, end: { line: 1, col: 1 } });
  });

  it('clears pending chords on every mouse operation', () => {
    const { engine, editor } = makeEngine({ text: 'abc\ndef' });
    for (const op of [
      () => engine.mousePlace({ line: 1, col: 0 }),
      () => engine.mouseSelect({ line: 0, col: 0 }, { line: 0, col: 1 }),
      () => engine.mouseWord({ line: 0, col: 0 }),
      () => engine.mouseLine({ line: 0, col: 0 }),
    ]) {
      engine.setMode('normal');
      engine.handleInput('d');
      expect(engine.getPendingKey()).not.toBeNull();
      op();
      expect(engine.getPendingKey()).toBeNull();
      expect(editor.getText()).toBe('abc\ndef');
    }
  });

  it.each(['normal', 'insert', 'replace', 'visual', 'visualLine'] as const)('mouseSelect starts a fresh visual range from %s mode', from => {
    const { engine, snapshot } = makeEngine({ text: 'hello world' });
    if (from === 'insert') engine.handleInput('i');
    if (from === 'replace') engine.handleInput('R');
    if (from === 'visual') engine.handleInput('v');
    if (from === 'visualLine') engine.handleInput('V');
    engine.mouseSelect({ line: 0, col: 2 }, { line: 0, col: 4 });
    expect(snapshot()).toMatchObject({ mode: 'visual', cursor: { line: 0, col: 4 } });
    expect(range(engine)).toMatchObject({ type: 'cursor', start: { line: 0, col: 2 }, end: { line: 0, col: 5 } });
  });

  it('reverse drag from visual-line selects only the word and d deletes it', () => {
    const { engine, editor, snapshot } = makeEngine({ text: 'one two three' });
    engine.handleInput('V');
    engine.mouseSelect({ line: 0, col: 6 }, { line: 0, col: 4 });
    expect(snapshot()).toMatchObject({ mode: 'visual', cursor: { line: 0, col: 4 } });
    engine.handleInput('d');
    expect(editor.getText()).toBe('one  three');
  });

  it('mouseSelect clamps trailing positions and works across lines', () => {
    const { engine } = makeEngine({ text: 'ab\n\ncd' });
    engine.mouseSelect({ line: 0, col: 1 }, { line: 2, col: 9 });
    expect(range(engine)).toMatchObject({ start: { line: 0, col: 1 }, end: { line: 2, col: 2 }, cursor: { line: 2, col: 1 } });
  });

  it('mouseWord selects word runs and keeps keyboard extension', () => {
    const { engine, editor, snapshot } = makeEngine({ text: 'alpha beta!' });
    engine.mouseWord({ line: 0, col: 8 });
    expect(snapshot()).toMatchObject({ mode: 'visual', cursor: { line: 0, col: 9 } });
    expect(range(engine)).toMatchObject({ start: { line: 0, col: 6 }, end: { line: 0, col: 10 } });
    engine.handleInput('l');
    expect(range(engine)).toMatchObject({ start: { line: 0, col: 6 }, end: { line: 0, col: 11 } });
    engine.handleInput('d');
    expect(editor.getText()).toBe('alpha ');
  });

  it('mouseWord selects one grapheme for punctuation, whitespace and empty lines, and handles underscores and unicode', () => {
    const { engine } = makeEngine({ text: 'a_b  é9!\n' });
    engine.mouseWord({ line: 0, col: 1 });
    expect(range(engine)).toMatchObject({ start: { line: 0, col: 0 }, end: { line: 0, col: 3 } });
    engine.mouseWord({ line: 0, col: 4 });
    expect(range(engine)).toMatchObject({ start: { line: 0, col: 4 }, end: { line: 0, col: 5 } });
    engine.mouseWord({ line: 0, col: 5 });
    expect(range(engine)).toMatchObject({ start: { line: 0, col: 5 }, end: { line: 0, col: 7 } });
    engine.mouseWord({ line: 0, col: 7 });
    expect(range(engine)).toMatchObject({ start: { line: 0, col: 7 }, end: { line: 0, col: 8 } });
    engine.mouseWord({ line: 1, col: 0 });
    expect(range(engine)).toMatchObject({ start: { line: 1, col: 0 }, end: { line: 1, col: 0 } });
  });

  it('mouseWord replaces a prior line selection', () => {
    const { engine, snapshot } = makeEngine({ text: 'one two' });
    engine.handleInput('V');
    engine.mouseWord({ line: 0, col: 5 });
    expect(snapshot().mode).toBe('visual');
    expect(range(engine)).toMatchObject({ type: 'cursor', start: { line: 0, col: 4 }, end: { line: 0, col: 7 } });
  });

  it('mouseLine selects the whole logical line in visual-line mode and replaces prior selection', () => {
    const { engine, editor, snapshot } = makeEngine({ text: 'one\ntwo\nthree' });
    engine.handleInput('v');
    engine.mouseLine({ line: 1, col: 1 });
    expect(snapshot().mode).toBe('visualLine');
    expect(range(engine)).toMatchObject({ type: 'line', start: { line: 1, col: 0 }, end: { line: 1, col: 3 } });
    engine.handleInput('j');
    expect(range(engine)).toMatchObject({ start: { line: 1, col: 0 }, end: { line: 2, col: 5 } });
    engine.mouseLine({ line: 0, col: 0 });
    engine.handleInput('d');
    expect(editor.getLines()).toEqual(['two', 'three']);
  });

  it('selection operations do not edit text or add undo history', () => {
    const { engine, editor } = makeEngine({ text: 'abc def' });
    const internals = getEditorInternals(editor);
    const push = mock(() => {});
    internals.pushUndoSnapshot = push;
    engine.mousePlace({ line: 0, col: 2 });
    engine.mouseSelect({ line: 0, col: 0 }, { line: 0, col: 2 });
    engine.mouseWord({ line: 0, col: 5 });
    engine.mouseLine({ line: 0, col: 5 });
    expect(push).not.toHaveBeenCalled();
    expect(editor.getText()).toBe('abc def');
  });

  it('restarts the replace session at the clicked position', () => {
    const { engine, editor } = makeEngine({ text: 'abc\ndef' });
    engine.handleInput('R');
    engine.mousePlace({ line: 1, col: 1 });
    engine.handleInput('X');
    expect(editor.getLines()).toEqual(['abc', 'dXf']);
    engine.handleInput('\x7f');
    expect(editor.getLines()).toEqual(['abc', 'def']);
    expect(editor.getCursor()).toEqual({ line: 1, col: 1 });
  });

  it('is a no-op in alt-screen mode', () => {
    const { engine } = makeEngine({ text: 'abc' });
    engine.setMode('altScreen');
    expect(engine.mousePlace({ line: 0, col: 1 })).toBe(false);
    expect(engine.mouseSelect({ line: 0, col: 0 }, { line: 0, col: 1 })).toBe(false);
    expect(engine.mouseWord({ line: 0, col: 1 })).toBe(false);
    expect(engine.mouseLine({ line: 0, col: 1 })).toBe(false);
    expect(engine.getMode()).toBe('altScreen');
  });
});

describe('VimEngine visual text objects', () => {
  const press = (engine: VimEngine, keys: string) => {
    for (const key of keys) engine.handleInput(key);
  };
  const paste = (editor: Editor, text: string) => editor.handleInput(`\x1b[200~${text}\x1b[201~`);
  /** Deletes the selection, then pastes the register into an empty buffer to expose the exact text. */
  const cut = ({ engine, editor }: ReturnType<typeof makeEngine>) => {
    engine.handleInput('d');
    const rest = editor.getText();
    editor.setText('');
    engine.handleInput('p');
    return { rest, register: editor.getText() };
  };

  it.each(['i', 'a'] as const)('shows %s as pending, consumes misses and leaves visual mode on Escape', leader => {
    const { engine, snapshot } = makeEngine();
    press(engine, 'vl');
    const before = snapshot();
    const range = engine.getVisualSelectionRange();
    for (const family of ['b', 'q']) {
      expect(engine.handleInput(leader)).toBe(true);
      expect(engine.getPendingKey()).toEqual({ leader });
      expect(engine.handleInput(family)).toBe(true);
      expect(snapshot()).toEqual(before);
      expect(engine.getVisualSelectionRange()).toEqual(range);
    }
    engine.handleInput(leader);
    expect(engine.handleEscape()).toBe(true);
    expect(engine.getPendingKey()).toBeNull();
    expect(engine.getMode()).toBe('normal');
  });

  it('does not add text objects to visual-line mode', () => {
    const { engine } = makeEngine({ text: 'x (a) "b"' });
    press(engine, 'V');
    for (const key of ['i', 'a']) {
      expect(engine.handleInput(key)).toBe(false);
      expect(engine.getPendingKey()).toBeNull();
    }
    expect(engine.getVisualSelectionRange()?.type).toBe('line');
  });

  it('leaves character searches and surround aliases in control of their suffixes', () => {
    const search = makeEngine({ text: 'x (a) i b' });
    press(search.engine, 'vfi');
    expect(search.editor.getCursor().col).toBe(6);
    expect(search.engine.getPendingKey()).toBeNull();
    press(search.engine, 'Fa');
    expect(search.editor.getCursor().col).toBe(3);

    for (const [keys, expected] of [
      ['vllsab', '(abc)'],
      ['vllsib', 'a(b)c'],
      ['vllsaq', '"abc"'],
      ['vllsiq', 'a"b"c'],
    ] as const) {
      const { engine, editor } = makeEngine();
      press(engine, keys);
      expect(editor.getText()).toBe(expected);
      expect(engine.getMode()).toBe('normal');
    }
  });

  it.each([
    ["fn(['x'])", 'fxvib', 'fn([])', "'x'"],
    ["fn(['x'])", 'vfxaq', 'fn([])', "'x'"],
    ['fn([x], {y})', 'f]vab', 'fn(, {y})', '[x]'],
    ['fn(a) + g(b)', 'vib', 'fn() + g(b)', 'a'],
    ['fn(a, b)', '$vFaib', 'fn()', 'a, b'],
    ['"" "next"', 'vaq', ' "next"', '""'],
    ['{a\nx\nb}', 'jvib', '{}', 'a\nx\nb'],
    ['{\nx\n}', 'jvib', '{}', '\nx\n'],
    ['{\n\n}', 'jvib', '{}', '\n\n'],
    ['{\n}', 'vib', '{}', '\n'],
    ['(a\n)b', 'vib', '()b', 'a\n'],
    ['z{\nx\n}z', 'vab', 'zz', '{\nx\n}'],
    ['("e\u0301👩‍💻")', 'viq', '("")', 'e\u0301👩‍💻'],
    ['(e\u0301👩‍💻)', 'vab', '', '(e\u0301👩‍💻)'],
  ])('cuts exactly the span from %j with %s', (text, keys, rest, register) => {
    const setup = makeEngine({ text });
    press(setup.engine, keys);
    expect(setup.engine.getMode()).toBe('visual');
    expect(setup.editor.getText()).toBe(text);
    expect(cut(setup)).toEqual({ rest, register });
  });

  it('yanks without editing and changes multiline contents in place', () => {
    const yank = makeEngine({ text: '{\nx\n}' });
    press(yank.engine, 'viby');
    expect(yank.editor.getText()).toBe('{\nx\n}');
    yank.editor.setText('');
    press(yank.engine, 'p');
    expect(yank.editor.getText()).toBe('\nx\n');

    const change = makeEngine({ text: '{\nx\n}' });
    press(change.engine, 'vibcY');
    expect(change.engine.getMode()).toBe('insert');
    expect(change.editor.getText()).toBe('{Y}');
  });

  it('keeps an existing selection and cursor when nothing matches on the line', () => {
    const { engine, snapshot } = makeEngine({ text: 'abc\n"next"' });
    press(engine, 'vl');
    const before = snapshot();
    const range = engine.getVisualSelectionRange();
    press(engine, 'iq');
    expect(snapshot()).toEqual(before);
    expect(engine.getVisualSelectionRange()).toEqual(range);
  });

  it('extends normally after selecting a trailing line break and keeps $ short of it', () => {
    const { engine } = makeEngine({ text: '{\nx\n}' });
    press(engine, 'vib');
    expect(engine.getVisualSelectionRange()?.end).toEqual({ line: 2, col: 0 });
    press(engine, 'h');
    expect(engine.getVisualSelectionRange()?.end).toEqual({ line: 1, col: 1 });
    press(engine, 'vggjv$');
    expect(engine.getVisualSelectionRange()?.end).toEqual({ line: 1, col: 1 });
  });

  it('drops the trailing line break if the line grows while selected', () => {
    const { editor, engine } = makeEngine({ text: '{\nx\n}' });
    press(engine, 'vib');
    editor.setText('{\nxyz\n}');
    engine.mousePlace({ line: 1, col: 1 });
    expect(engine.getVisualSelectionRange()?.end).toEqual({ line: 1, col: 2 });
  });

  it('treats a paste marker as one unit rather than as brackets', () => {
    const setup = makeEngine({ text: '' });
    const { editor, engine } = setup;
    editor.insertTextAtCursor('fn(');
    paste(editor, 'line\n'.repeat(12));
    editor.insertTextAtCursor(')');
    const text = editor.getText();
    const marker = text.slice(3, -1);
    expect(marker).toStartWith('[paste #');
    press(engine, '0fnlvib');
    expect(editor.getCursor()).toEqual({ line: 0, col: 3 });
    expect(engine.getVisualSelectionRange()).toMatchObject({ start: { line: 0, col: 3 }, end: { line: 0, col: 3 + marker.length } });
    press(engine, 'd');
    expect(editor.getText()).toBe('fn()');
  });

  it('highlights exactly the selected text across wrapped rows', () => {
    const content = 'word '.repeat(20).trim();
    const { editor, engine, highlight, getSelectionStyle } = makeEngine({ text: `fn(${content}) tail` });
    press(engine, 'vib');
    highlight();
    const styled = getSelectionStyle.mock.calls.map(([text]) => text).join('');
    // The last selected character is drawn as the cursor cell instead.
    expect(styled.replace(/\s/g, '')).toBe(content.slice(0, -1).replace(/\s/g, ''));
    press(engine, 'd');
    expect(editor.getText()).toBe('fn() tail');
  });
});
