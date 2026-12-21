import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Theme } from '@earendil-works/pi-coding-agent';
import {
  CURSOR_MARKER,
  getKeybindings,
  KeybindingsManager,
  matchesKey,
  renderFakeCursor,
  setKeybindings,
  TUI_KEYBINDINGS,
  TuiMainScreen,
  visibleWidth,
} from '@earendil-works/pi-tui';
import { ZodError } from 'zod';
import { resolveVimConfig, toVimEngineConfig } from '../src/config/resolve-vim-config';
import type { NormalSequenceMatch, VimEngineConfig } from '../src/engine/types';
import { MiniVimEditor, type MiniVimEditorOptions } from '../src/mini/mini-vim-editor';
import type { VimMode } from '../src/types';
import { crayon } from '../src/utils/crayon.util';
import { PathUtil } from '../src/utils/path.util';
import { mouse } from './helpers/mouse';

const selectionBackground = '\x1b[48;2;80;80;80m';
const theme = {
  bg: (name: string, text: string) => (name === 'selectedBg' ? `${selectionBackground}${text}\x1b[49m` : text),
  fg: (_name: string, text: string) => `\x1b[37m${text}\x1b[39m`,
} as unknown as Theme;
const config: VimEngineConfig = {
  toNormalModeSequence: { leader: 'escape', sequences: [], timeout: 200 },
  getModeColors: () => '#72F6B2',
};

function makeEditor(options?: MiniVimEditorOptions, hardwareCursor = false, engineConfig = config) {
  const writes: string[] = [];
  const terminal = {
    rows: 8,
    columns: 120,
    write(data: string) {
      writes.push(data);
    },
    on() {},
    off() {},
    hideCursor() {},
    showCursor() {},
  };
  const tui = new TuiMainScreen(terminal as unknown as ConstructorParameters<typeof TuiMainScreen>[0], hardwareCursor);
  return { editor: new MiniVimEditor(tui, theme, engineConfig, options), writes };
}

it('does not reinterpret borderless padding or rows below the editor as native clicks', () => {
  const { editor } = makeEditor({ initialText: 'first\nsecond', border: false, paddingX: 2 });
  editor.render(30);
  editor.handleMouse(mouse('click', 4, 1));
  expect(editor.getCursor()).toEqual({ line: 1, col: 2 });
  for (const [x, y] of [
    [0, 1],
    [29, 1],
    [3, 2],
  ] as const) {
    editor.handleMouse(mouse('click', x, y));
    expect(editor.getCursor()).toEqual({ line: 1, col: 2 });
  }
});

let originalKeybindings: ReturnType<typeof getKeybindings>;
beforeEach(() => {
  originalKeybindings = getKeybindings();
  setKeybindings(new KeybindingsManager(TUI_KEYBINDINGS));
});
afterEach(() => {
  setKeybindings(originalKeybindings);
});

it('starts in normal mode and treats a printable key as a Vim command', () => {
  const { editor } = makeEditor({ initialText: 'word', cursor: 'start' });
  expect(editor.getMode()).toBe('normal');
  expect(editor.handleInput('x')).toBe(true);
  expect(editor.getText()).toBe('ord');
});

it('starts in insert mode when requested and inserts typed text', () => {
  const onChange = mock((_text: string) => {});
  const { editor } = makeEditor({ initialMode: 'insert', onChange });
  expect(editor.getMode()).toBe('insert');
  for (const key of 'abc') editor.handleInput(key);
  expect(editor.getText()).toBe('abc');
  expect(onChange).toHaveBeenLastCalledWith('abc');
});

it('prefills the buffer without calling change or submit and defaults the caret to the end', () => {
  const onChange = mock((_text: string) => {});
  const onSubmit = mock((_text: string) => {});
  const { editor } = makeEditor({ initialText: 'one\ntwo', onChange, onSubmit });
  expect(editor.getCursor()).toEqual({ line: 1, col: 3 });
  expect(editor.getText()).toBe('one\ntwo');
  expect(onChange).not.toHaveBeenCalled();
  expect(onSubmit).not.toHaveBeenCalled();
});

it('notifies mode changes from the host and Vim commands', () => {
  const modes: VimMode[] = [];
  const { editor } = makeEditor({ onModeChange: mode => modes.push(mode) });
  editor.setMode('insert');
  editor.setMode('insert');
  expect(editor.getMode()).toBe('insert');
  editor.setMode('normal');
  editor.handleInput('v');
  expect(modes).toEqual(['insert', 'normal', 'visual']);
});

it('does not fire onModeChange during construction for initialMode insert', () => {
  const onModeChange = mock((_mode: VimMode) => {});
  const { editor } = makeEditor({ initialMode: 'insert', onModeChange });
  expect(editor.getMode()).toBe('insert');
  expect(onModeChange).not.toHaveBeenCalled();

  editor.setMode('normal');
  expect(onModeChange).toHaveBeenCalledTimes(1);
  expect(onModeChange).toHaveBeenCalledWith('normal');
});

it('exposes the pending normal-mode key in the mode label', () => {
  const { editor } = makeEditor();
  editor.handleInput('d');
  expect(editor.modeLabel).toContain('d_');
  expect(crayon.stripAnsi(editor.render(40).at(-1) ?? '')).toContain(editor.modeLabel);
});

it('clears a pending delete chord on submit without clearing the retained buffer', () => {
  const onSubmit = mock((_text: string) => {});
  const { editor } = makeEditor({ initialText: 'one\ntwo', cursor: 'start', onSubmit });
  editor.handleInput('d');
  expect(editor.getPendingKey()).not.toBeNull();
  expect(editor.handleInput('\r')).toBe(true);
  expect(onSubmit).toHaveBeenCalledTimes(1);
  expect(onSubmit).toHaveBeenCalledWith('one\ntwo');
  expect(editor.getPendingKey()).toBeNull();
  editor.handleInput('d');
  expect(editor.getText()).toBe('one\ntwo');
  expect(editor.getPendingKey()).not.toBeNull();
});

it('runs one- and two-character leader chords and a direct modifier chord in normal mode', () => {
  const single = mock(() => {});
  const double = mock(() => {});
  const direct = mock(() => {});
  const interceptNormalSequence = mock((_seq: NormalSequenceMatch) => true);
  const { editor } = makeEditor({
    initialText: 'word',
    keybinds: { '<leader>s': single, '<leader>gc': double, 'ctrl+k': direct },
    interceptNormalSequence,
  });

  expect(editor.handleInput(' ')).toBe(true);
  expect(editor.getPendingKey()).toEqual({ leader: 'space' });
  expect(single).not.toHaveBeenCalled();
  expect(editor.handleInput('s')).toBe(true);
  expect(editor.getPendingKey()).toBeNull();
  expect(single).toHaveBeenCalledTimes(1);

  expect(editor.handleInput(' ')).toBe(true);
  expect(editor.handleInput('g')).toBe(true);
  expect(double).not.toHaveBeenCalled();
  expect(editor.handleInput('c')).toBe(true);
  expect(editor.getPendingKey()).toBeNull();
  expect(double).toHaveBeenCalledTimes(1);
  expect(interceptNormalSequence).not.toHaveBeenCalled();

  expect(editor.handleInput('\x0b')).toBe(true);
  expect(direct).toHaveBeenCalledTimes(1);
  expect(editor.getText()).toBe('word');
});

it('does not dispatch custom keybinds in insert mode', () => {
  const handler = mock(() => {});
  const { editor } = makeEditor({ initialMode: 'insert', keybinds: { '<leader>s': handler, 'ctrl+k': handler } });
  for (const key of [' ', 's', '\x0b']) editor.handleInput(key);
  expect(editor.getText()).toBe(' s');
  expect(handler).not.toHaveBeenCalled();
});

it.each(['gg', '<leader>'])('throws a ZodError for an invalid custom keybind (%s)', key => {
  const keybinds = { [key]: () => {} };
  expect(() => makeEditor({ keybinds })).toThrow(ZodError);
});

it.each([undefined, true, false])('uses the handler return value (%s) for direct and leader bindings', result => {
  const direct = mock(() => result);
  const leader = mock(() => result);
  const { editor } = makeEditor({ keybinds: { 'ctrl+k': direct, '<leader>s': leader } });
  expect(editor.handleInput('\x0b')).toBe(result !== false);
  expect(direct).toHaveBeenCalledTimes(1);
  expect(editor.handleInput(' ')).toBe(true);
  expect(editor.handleInput('s')).toBe(result !== false);
  expect(leader).toHaveBeenCalledTimes(1);
  expect(editor.getPendingKey()).toBeNull();
});

it('gives Ctrl+M precedence over submit even if the handler returns false', () => {
  const onSubmit = mock((_text: string) => {});
  const handler = mock(() => false);
  const { editor } = makeEditor({ onSubmit, keybinds: { 'ctrl+m': handler } });
  expect(editor.handleInput('\r')).toBe(false);
  expect(handler).toHaveBeenCalledTimes(1);
  expect(onSubmit).not.toHaveBeenCalled();
});

it('cancels a pending leader chord on Escape without invoking the handler', () => {
  const handler = mock(() => {});
  const { editor } = makeEditor({ keybinds: { '<leader>s': handler } });
  expect(editor.handleInput(' ')).toBe(true);
  expect(editor.getPendingKey()).toEqual({ leader: 'space' });
  expect(editor.handleEscape()).toBe(true);
  expect(editor.getPendingKey()).toBeNull();
  editor.handleInput('s');
  expect(handler).not.toHaveBeenCalled();
});

it('lets a completed leader handler dispose the control', () => {
  const handler = mock(() => editor.dispose());
  const { editor } = makeEditor({ keybinds: { '<leader>s': handler } });
  expect(editor.handleInput(' ')).toBe(true);
  expect(editor.handleInput('s')).toBe(true);
  expect(handler).toHaveBeenCalledTimes(1);
  expect(editor.getPendingKey()).toBeNull();
});

it('can intercept gg without moving the cursor or allow dd to delete the line', () => {
  const interceptNormalSequence = mock((seq: NormalSequenceMatch) => seq.leader === 'g');
  const { editor } = makeEditor({ initialText: 'one\ntwo', interceptNormalSequence });
  const cursor = editor.getCursor();
  expect(editor.handleInput('g')).toBe(true);
  expect(editor.getPendingKey()).toEqual({ leader: 'g' });
  expect(interceptNormalSequence).not.toHaveBeenCalled();
  expect(editor.handleInput('g')).toBe(true);
  expect(editor.getPendingKey()).toBeNull();
  expect(interceptNormalSequence).toHaveBeenLastCalledWith({ leader: 'g', seqKey: 'g' });
  expect(editor.getCursor()).toEqual(cursor);

  expect(editor.handleInput('d')).toBe(true);
  expect(editor.handleInput('d')).toBe(true);
  expect(interceptNormalSequence).toHaveBeenLastCalledWith({ leader: 'd', seqKey: 'd' });
  expect(editor.getText()).toBe('one');
});

it.each(['f', 'F', 'r'] as const)('passes the typed character to the %s sequence interceptor', leader => {
  const interceptNormalSequence = mock((_seq: NormalSequenceMatch) => true);
  const { editor } = makeEditor({ initialText: 'aba', cursor: 'start', interceptNormalSequence });
  expect(editor.handleInput(leader)).toBe(true);
  expect(editor.handleInput('b')).toBe(true);
  expect(interceptNormalSequence).toHaveBeenCalledTimes(1);
  expect(interceptNormalSequence).toHaveBeenCalledWith({ leader, seqKey: 'b' });
  expect(editor.getText()).toBe('aba');
  expect(editor.getCursor()).toEqual({ line: 0, col: 0 });
});

it('moves by word in normal mode', () => {
  const { editor } = makeEditor({ initialText: 'hello world', cursor: 'start' });
  editor.handleInput('w');
  expect(editor.getCursor()).toEqual({ line: 0, col: 6 });
});

it('surrounds a visual selection using the engine command', () => {
  const { editor } = makeEditor({ initialText: 'word', cursor: 'start' });
  for (const key of ['v', 'e', 's', 'a', '(']) editor.handleInput(key);
  expect(editor.getText()).toBe('(word)');
  expect(editor.getMode()).toBe('normal');
});

it('renders only text rows without the border or mode label', () => {
  const { editor } = makeEditor({ initialText: 'one\ntwo', border: false, modeLabel: 'none', paddingX: 1 });
  expect(editor.render(20).map(row => row.replace(renderFakeCursor(' '), ' ').trimEnd())).toEqual([' one', ' two']);
});

it('uses the configured insert color on the border label', () => {
  const { editor } = makeEditor({ initialMode: 'insert' });
  const label = crayon.reverseVideo(crayon.colorize(' INSERT ', { fg: '#72F6B2' }));
  expect(editor.render(40).at(-1)).toContain(label);
});

it('can hide the mode label while keeping the border', () => {
  const { editor } = makeEditor({ initialText: 'word', modeLabel: 'none' });
  expect(editor.render(20).map(row => crayon.stripAnsi(row.replace(renderFakeCursor(' '), ' ')).trimEnd())).toEqual([
    '─'.repeat(20),
    'word',
    '─'.repeat(20),
  ]);
});

it('keeps theme-styled visual selection and the caret aligned in a scrolled borderless editor', () => {
  const initialText = Array.from({ length: 30 }, (_, index) => `row ${index}`).join('\n');
  const { editor } = makeEditor({ initialText, border: false }, true);
  editor.focused = true;
  editor.render(20);
  for (const key of ['k', '0', 'v', 'l']) editor.handleInput(key);

  const rows = editor.render(20);
  expect(rows).toHaveLength(5);
  const caretRow = rows[3] ?? '';
  expect(caretRow).toContain(selectionBackground);
  expect(caretRow).toContain(CURSOR_MARKER);
  expect(visibleWidth(caretRow.split(CURSOR_MARKER)[0] ?? '')).toBe(1);
  expect(crayon.stripAnsi(caretRow.replace(CURSOR_MARKER, '')).trimEnd()).toBe('row 28');
  expect(rows.filter(row => row.includes(selectionBackground))).toHaveLength(1);
});

it('preserves draft, caret, and mode through blur and refocus', () => {
  const { editor } = makeEditor({ initialText: 'draft', initialMode: 'insert' });
  editor.focused = true;
  editor.handleInput('\x1b[D');
  const cursor = editor.getCursor();
  editor.focused = false;
  editor.focused = true;
  expect(editor.getText()).toBe('draft');
  expect(editor.getMode()).toBe('insert');
  expect(editor.getCursor()).toEqual(cursor);
});

it('submits from normal mode without trimming or clearing by default', () => {
  const onSubmit = mock((_text: string) => {});
  const { editor } = makeEditor({ initialText: '  note  ', onSubmit });
  expect(editor.handleInput('\r')).toBe(true);
  expect(onSubmit).toHaveBeenCalledTimes(1);
  expect(onSubmit).toHaveBeenCalledWith('  note  ');
  expect(editor.getText()).toBe('  note  ');
});

it('can trim and clear on submit from insert mode', () => {
  const onSubmit = mock((_text: string) => {});
  const { editor } = makeEditor({ initialText: '  note  ', initialMode: 'insert', submit: { trim: true, clear: true }, onSubmit });
  expect(editor.handleInput('\r')).toBe(true);
  expect(onSubmit).toHaveBeenCalledWith('note');
  expect(editor.getText()).toBe('');
  expect(editor.getMode()).toBe('insert');
});

it('does not submit in replace mode', () => {
  const onSubmit = mock((_text: string) => {});
  const { editor } = makeEditor({ initialText: 'note', cursor: 'start', onSubmit });
  editor.handleInput('R');
  editor.handleInput('\r');
  expect(editor.getText()).toBe('note');
  expect(editor.getMode()).toBe('replace');
  expect(onSubmit).not.toHaveBeenCalled();
});

it('inserts a newline without submitting on Shift+Enter in insert mode', () => {
  const onSubmit = mock((_text: string) => {});
  const { editor } = makeEditor({ initialText: 'note', initialMode: 'insert', onSubmit });
  const shiftEnter = '\x1b[13;2u';
  expect(matchesKey(shiftEnter, 'shift+enter')).toBe(true);
  expect(getKeybindings().matches(shiftEnter, 'tui.input.newLine')).toBe(true);
  editor.handleInput(shiftEnter);
  expect(editor.getText()).toBe('note\n');
  expect(onSubmit).not.toHaveBeenCalled();
});

it('lets a raw LF newline binding (Ctrl+J) win over submit in insert mode', () => {
  setKeybindings(new KeybindingsManager(TUI_KEYBINDINGS, { 'tui.input.newLine': ['shift+enter', 'ctrl+j'] }));
  const onSubmit = mock((_text: string) => {});
  const { editor } = makeEditor({ initialText: 'note', initialMode: 'insert', onSubmit });
  expect(getKeybindings().matches('\n', 'tui.input.newLine')).toBe(true);
  editor.handleInput('\n');
  expect(editor.getText()).toBe('note\n');
  expect(onSubmit).not.toHaveBeenCalled();
  editor.handleInput('\r');
  expect(onSubmit).toHaveBeenCalledWith('note\n');
});

it('expands a collapsed paste without changing the buffer, including when submitted', () => {
  const onSubmit = mock((_text: string) => {});
  const { editor } = makeEditor({ initialMode: 'insert', onSubmit });
  const pasted = '  note\n'.repeat(200);
  editor.handleInput(`\x1b[200~${pasted}\x1b[201~`);
  const before = editor.getText();
  const cursor = editor.getCursor();
  expect(before).toContain('[paste #');
  expect(editor.getExpandedText()).toBe(pasted);
  expect(editor.getText()).toBe(before);
  expect(editor.getCursor()).toEqual(cursor);
  expect(editor.getMode()).toBe('insert');
  expect(onSubmit).not.toHaveBeenCalled();
  editor.handleInput('\r');
  expect(onSubmit).toHaveBeenCalledWith(pasted);
  expect(editor.getText()).toBe(before);
});

it('uses the remapped Pi submit binding, not the literal Enter key', () => {
  setKeybindings(new KeybindingsManager(TUI_KEYBINDINGS, { 'tui.input.submit': 'ctrl+s' }));
  const onSubmit = mock((_text: string) => {});
  const { editor } = makeEditor({ initialText: 'note', onSubmit });
  editor.handleInput('\r');
  expect(onSubmit).not.toHaveBeenCalled();
  expect(editor.handleInput('\x13')).toBe(true);
  expect(onSubmit).toHaveBeenCalledWith('note');
});

it('emits the cursor marker at the caret only when focused', () => {
  const { editor } = makeEditor({ initialText: 'one\ntwo', paddingX: 2 }, true);
  editor.handleInput('h');
  expect(editor.getCursor()).toEqual({ line: 1, col: 2 });
  expect(editor.render(30).join('')).not.toContain(CURSOR_MARKER);
  editor.focused = true;

  const rows = editor.render(30);
  const caretRow = rows[2] ?? '';
  expect(caretRow).toContain(CURSOR_MARKER);
  expect(caretRow).not.toContain('\x1b[7m');
  expect(caretRow).not.toContain('\x1b_pi:fc\x07');
  expect(visibleWidth(caretRow.split(CURSOR_MARKER)[0] ?? '')).toBe(4);
  expect(rows.filter(row => row.includes(CURSOR_MARKER))).toHaveLength(1);
  editor.focused = false;
  expect(editor.render(30).join('')).not.toContain(CURSOR_MARKER);
});

it('hands off the hardware cursor shape on blur and disposal', () => {
  const { editor, writes } = makeEditor({ initialMode: 'insert' }, true);
  expect(writes).toEqual([]);
  editor.focused = true;
  editor.focused = false;
  expect(writes).toEqual(['\x1b[6 q', '\x1b[0 q']);

  editor.setMode('normal');
  editor.setMode('insert');
  expect(writes).toHaveLength(2);
  editor.focused = true;
  editor.dispose();
  expect(writes).toEqual(['\x1b[6 q', '\x1b[0 q', '\x1b[6 q', '\x1b[0 q']);
  writes.length = 0;
  editor.focused = false;
  editor.focused = true;
  expect(writes).toEqual([]);
});

it('does not dispatch configured app, editor, or external actions or use Space as a leader', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'mini-vim-editor-'));
  try {
    const file = PathUtil.findExtensionConfig({ type: 'project', cwd }).path;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(
      file,
      JSON.stringify({
        keybinds: { '<leader>m': 'app.model.select', '<leader>t': 'pi.vimKeys.altScreenMode', '<leader>b': 'pi.vimKeys.event:mini-test' },
      }),
    );

    const resolved = resolveVimConfig({ cwd, agentDir: cwd });
    expect(resolved.errors).toEqual([]);
    const onModeChange = mock((_mode: VimMode) => {});
    const onChange = mock((_text: string) => {});
    const onSubmit = mock((_text: string) => {});
    const { editor } = makeEditor(
      { initialText: 'note', cursor: 'start', onModeChange, onChange, onSubmit },
      false,
      toVimEngineConfig(resolved.config),
    );
    const cursor = editor.getCursor();
    for (const key of ['m', 't', 'b']) {
      editor.handleInput(' ');
      expect(editor.modeLabel).not.toContain('<leader>');
      editor.handleInput(key);
    }

    expect(editor.getText()).toBe('note');
    expect(editor.getCursor()).toEqual(cursor);
    expect(editor.getMode()).toBe('normal');
    expect(onChange).not.toHaveBeenCalled();
    expect(onModeChange).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();

    // Insert mode exercises the pi-tui Editor fallback, not CustomEditor app actions.
    editor.setMode('insert');
    expect(() => editor.handleInput('\x03')).not.toThrow();
    expect(() => editor.handleInput('\x04')).not.toThrow();
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
