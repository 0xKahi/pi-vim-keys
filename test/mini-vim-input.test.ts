import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import type { Theme } from '@earendil-works/pi-coding-agent';
import {
  CURSOR_MARKER,
  getKeybindings,
  KeybindingsManager,
  renderFakeCursor,
  setKeybindings,
  stripTerminalSequences,
  TUI_KEYBINDINGS,
  TuiMainScreen,
  visibleWidth,
} from '@earendil-works/pi-tui';
import type { VimEngineConfig } from '../src/engine/types';
import { MiniVimInput, type MiniVimInputOptions } from '../src/mini/mini-vim-input';
import type { VimMode } from '../src/types';
import { mouse } from './helpers/mouse';

const selection = '\x1b[48;2;80;80;80m';
const dim = '\x1b[2m';
const theme = {
  bg: (color: string, text: string) => (color === 'selectedBg' ? `${selection}${text}\x1b[49m` : text),
  fg: (color: string, text: string) => (color === 'dim' ? `${dim}${text}\x1b[22m` : text),
} as unknown as Theme;
const config: VimEngineConfig = {
  toNormalModeSequence: { leader: 'escape', sequences: [], timeout: 200 },
  getModeColors: () => '#72F6B2',
};

function makeInput(options?: MiniVimInputOptions, hardwareCursor = false, engineConfig = config) {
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
  return { input: new MiniVimInput(tui, theme, engineConfig, options), writes };
}

it('maps the visible word past the scrolled prefix and changes the full hidden line', () => {
  const { input } = makeInput({ initialText: 'hidden alpha beta', modePrefix: true });
  expect(stripTerminalSequences(input.render(9)[0] ?? '')).toContain('beta');
  expect(input.handleMouse(mouse('press', 0, 0))).toBeUndefined();
  input.handleMouse(mouse('click', 5, 0, 2));
  expect(input.getMode()).toBe('visual');
  input.handleInput('d');
  expect(input.getValue()).toBe('hidden alpha ');
  input.render(9);
  input.handleMouse(mouse('click', 5, 0, 3));
  expect(input.getMode()).toBe('visualLine');
  input.handleInput('c');
  input.handleInput('X');
  expect(input.getValue()).toBe('X');
});

it('ignores placeholders and uses visible cells when the prefix is dropped', () => {
  const { input } = makeInput({ placeholder: 'type here', modePrefix: true });
  input.render(20);
  expect(input.handleMouse(mouse('press', 3, 0))).toBeUndefined();
  input.setValue('界e\u0301');
  input.render(2);
  input.handleMouse(mouse('click', 1, 0));
  expect(input.getCursor().col).toBe(0);
  input.render(10);
  input.handleMouse(mouse('click', 4, 0));
  expect(input.getCursor().col).toBe(1);
});

let originalKeybindings: ReturnType<typeof getKeybindings>;
beforeEach(() => {
  originalKeybindings = getKeybindings();
  setKeybindings(new KeybindingsManager(TUI_KEYBINDINGS));
});
afterEach(() => {
  setKeybindings(originalKeybindings);
});

it('prefills a name without firing onChange and places the caret at the end', () => {
  const onChange = mock((_text: string) => {});
  const { input } = makeInput({ initialText: 'alice', onChange });
  expect(input.getValue()).toBe('alice');
  expect(input.getCursor()).toEqual({ line: 0, col: 5 });
  expect(input.getMode()).toBe('normal');
  expect(onChange).not.toHaveBeenCalled();
});

it('types and reads values in a modal and notifies host-driven mode changes', () => {
  const onChange = mock((_text: string) => {});
  const onModeChange = mock((_mode: VimMode) => {});
  const { input } = makeInput({ onChange, onModeChange });
  input.setMode('insert');
  expect(onModeChange).toHaveBeenCalledWith('insert');
  for (const key of 'alice') input.handleInput(key);
  expect(input.getValue()).toBe('alice');
  expect(onChange).toHaveBeenLastCalledWith('alice');
});

it('normalizes programmatic values without notifying and clamps the existing caret like Input', () => {
  const onChange = mock((_text: string) => {});
  const { input } = makeInput({ initialText: 'a\r\nb', onChange });
  expect(input.getValue()).toBe('a b');
  input.setValue('steve\rsmith\njr');
  expect(input.getValue()).toBe('steve smith jr');
  expect(input.getCursor()).toEqual({ line: 0, col: 3 });
  input.setValue('s');
  expect(input.getCursor()).toEqual({ line: 0, col: 1 });
  expect(onChange).not.toHaveBeenCalled();
  input.setText('n\nr');
  input.insertTextAtCursor('\ns');
  expect(input.getText()).toBe('n r s');
  expect(onChange).toHaveBeenLastCalledWith('n r s');
});

it('discards an incomplete paste when setting a fresh value', () => {
  const { input } = makeInput({ initialMode: 'insert', initialText: 'old' });
  expect(input.handleInput('\x1b[200~unfinished')).toBe(true);
  input.setValue('fresh');
  expect(input.handleInput('!')).toBe(true);
  expect(input.getValue()).toBe('fre!sh');
});

it('flattens line breaks within a bracketed paste', () => {
  const { input } = makeInput({ initialMode: 'insert' });
  expect(input.handleInput('\x1b[200~a\nb\x1b[201~')).toBe(true);
  expect(input.getValue()).toBe('a b');
  expect(input.getExpandedText()).toBe('a b');
});

it('flattens chunked and CSI-u-encoded newlines before Editor creates a large paste marker', () => {
  const onSubmit = mock((_text: string) => {});
  const { input } = makeInput({ initialMode: 'insert', onSubmit });
  const prefix = 'a'.repeat(1200);
  for (const chunk of [`\x1b[200~${prefix}`, '\r', '\nb', '\x1b[106;5u', 'c', '\x1b[20', '1~']) {
    expect(input.handleInput(chunk)).toBe(true);
  }
  expect(input.getValue()).toContain('[paste #');
  expect(input.getValue()).not.toMatch(/[\r\n]/);
  expect(input.getExpandedText()).toBe(`${prefix} b c`);
  expect(onSubmit).not.toHaveBeenCalled();
  input.handleInput('\r');
  expect(onSubmit).toHaveBeenCalledWith(`${prefix} b c`);
});

it('consumes newline keys without changing text or submitting in insert mode', () => {
  const onSubmit = mock((_text: string) => {});
  const onChange = mock((_text: string) => {});
  const { input } = makeInput({ initialMode: 'insert', initialText: 'note', onSubmit, onChange });
  for (const key of ['\x1b[13;2u', '\n', '\x1b\r', '\x1b[13;2~']) expect(input.handleInput(key)).toBe(true);
  setKeybindings(new KeybindingsManager(TUI_KEYBINDINGS, { 'tui.input.newLine': 'ctrl+s' }));
  expect(input.handleInput('\x13')).toBe(true);
  expect(input.getValue()).toBe('note');
  expect(onSubmit).not.toHaveBeenCalled();
  expect(onChange).not.toHaveBeenCalled();
});

it('runs the normal-mode Ctrl+J keybind for raw LF and CSI-u without inserting or submitting', () => {
  setKeybindings(new KeybindingsManager(TUI_KEYBINDINGS, { 'tui.input.newLine': 'ctrl+j' }));
  const handler = mock(() => {});
  const onSubmit = mock((_text: string) => {});
  const { input } = makeInput({ initialText: 'note', onSubmit, keybinds: { 'ctrl+j': handler } });
  expect(input.handleInput('\n')).toBe(true);
  expect(handler).toHaveBeenCalledTimes(1);
  expect(input.handleInput('\x1b[106;5u')).toBe(true);
  expect(handler).toHaveBeenCalledTimes(2);
  expect(input.getValue()).toBe('note');
  expect(onSubmit).not.toHaveBeenCalled();
});

it('still consumes raw LF without a normal-mode Ctrl+J keybind or while in insert mode', () => {
  const handler = mock(() => {});
  const onSubmit = mock((_text: string) => {});
  const { input: unbound } = makeInput({ initialText: 'note', onSubmit });
  const { input: inserting } = makeInput({ initialText: 'note', initialMode: 'insert', onSubmit, keybinds: { 'ctrl+j': handler } });

  for (const input of [unbound, inserting]) {
    expect(input.handleInput('\n')).toBe(true);
    expect(input.getValue()).toBe('note');
  }
  expect(handler).not.toHaveBeenCalled();
  expect(onSubmit).not.toHaveBeenCalled();
});

it.each(['normal', 'insert'] as const)('submits untrimmed text from %s mode without clearing', initialMode => {
  const onSubmit = mock((_text: string) => {});
  const { input } = makeInput({ initialMode, initialText: '  note  ', onSubmit });
  expect(input.handleInput('\r')).toBe(true);
  expect(onSubmit).toHaveBeenCalledWith('  note  ');
  expect(input.getValue()).toBe('  note  ');
});

it('can trim and clear on submit', () => {
  const onSubmit = mock((_text: string) => {});
  const onChange = mock((_text: string) => {});
  const { input } = makeInput({ initialText: '  note  ', submit: { trim: true, clear: true }, onSubmit, onChange });
  input.handleInput('\r');
  expect(onSubmit).toHaveBeenCalledWith('note');
  expect(input.getValue()).toBe('');
  expect(onChange).toHaveBeenCalledWith('');
});

it.each([1, 2, 40])('renders a single padded row at width %i with the caret visible at start, middle, and end', width => {
  const { input } = makeInput({ initialText: '0123456789'.repeat(15), cursor: 'start' });
  input.focused = true;
  function assertRow() {
    const rows = input.render(width);
    expect(rows).toHaveLength(1);
    const row = rows[0] ?? '';
    expect(visibleWidth(row)).toBe(width);
    expect(row).toContain(CURSOR_MARKER);
    expect(visibleWidth(row.split(CURSOR_MARKER)[0] ?? '')).toBeLessThan(width);
    expect(row).not.toContain('─');
    return row;
  }
  expect(stripTerminalSequences(assertRow())).toStartWith('0');
  for (let col = 0; col < 73; col++) input.handleInput('l');
  expect(input.getCursor().col).toBe(73);
  expect(assertRow()).toContain(CURSOR_MARKER + renderFakeCursor('3'));
  input.handleInput('$');
  const end = assertRow();
  if (width > 1) expect(end).toContain(`9${CURSOR_MARKER}`);
  input.focused = false;
  const unfocused = input.render(width)[0] ?? '';
  expect(unfocused).not.toContain(CURSOR_MARKER);
  expect(unfocused).not.toContain(renderFakeCursor(' '));
});

it('does not split wide or combined graphemes at the caret', () => {
  const { input } = makeInput({ initialText: '界e\u0301😀z', cursor: 'start' }, true);
  input.focused = true;
  expect(input.render(1)).toEqual([`${CURSOR_MARKER} `]);
  expect(input.render(2)).toEqual([`${CURSOR_MARKER}界`]);
  input.handleInput('l');
  expect(input.render(1)).toEqual([`${CURSOR_MARKER}e\u0301`]);
  input.handleInput('l');
  expect(input.render(2)).toEqual([`${CURSOR_MARKER}😀`]);
});

it('shows a dim placeholder only while empty', () => {
  const { input } = makeInput({ placeholder: 'Your name' });
  const row = input.render(40)[0] ?? '';
  expect(row).toContain(dim);
  expect(stripTerminalSequences(row).trimEnd()).toBe('Your name');
  expect(row).not.toContain(CURSOR_MARKER);
  input.focused = true;
  expect(input.render(2)[0]).toContain(CURSOR_MARKER);
  input.setValue('alice');
  expect(stripTerminalSequences(input.render(40)[0] ?? '').trimEnd()).toBe('alice');
});

it('applies the theme selection background to the visible slice', () => {
  const { input } = makeInput({ initialText: '0123456789', cursor: 'start' }, true);
  input.focused = true;
  input.handleInput('v');
  for (let col = 0; col < 8; col++) input.handleInput('l');
  const row = input.render(4)[0] ?? '';
  expect(stripTerminalSequences(row)).toBe('6789');
  expect(row).toContain(`${selection}67\x1b[49m${CURSOR_MARKER}${selection}8\x1b[49m9`);
});

it('preserves state when blurred and restores the hardware cursor on blur and disposal', () => {
  const { input, writes } = makeInput({ initialText: 'draft', initialMode: 'insert' }, true);
  expect(writes).toEqual([]);
  input.focused = true;
  input.handleInput('\x1b[D');
  const caret = input.getCursor();
  input.focused = false;
  expect(writes).toEqual(['\x1b[6 q', '\x1b[0 q']);
  input.focused = true;
  expect(input.getValue()).toBe('draft');
  expect(input.getCursor()).toEqual(caret);
  expect(input.getMode()).toBe('insert');
  input.dispose();
  expect(writes).toEqual(['\x1b[6 q', '\x1b[0 q', '\x1b[6 q', '\x1b[0 q']);
});

it('uses the shared engine single-line policy for modal fall-through and edits', () => {
  const { input } = makeInput({ initialText: 'word', cursor: 'start' });
  for (const key of ['j', 'k', '\x1b[A', '\x1b[B']) expect(input.handleInput(key)).toBe(false);
  for (const key of ['o', 'O']) input.handleInput(key);
  expect(input.getMode()).toBe('normal');
  expect(input.getValue()).toBe('word');
  for (const key of 'yyp') input.handleInput(key);
  expect(input.getValue()).toBe('wwordord');
  for (const key of 'dd') input.handleInput(key);
  expect(input.getValue()).toBe('');
  input.setMode('insert');
  for (const key of ['\x1b[A', '\x1b[B']) expect(input.handleInput(key)).toBe(false);
  expect(input.handleInput('j')).toBe(true);
  expect(input.getValue()).toBe('j');
  expect(input.handleEscape()).toBe(true);
  expect(input.handleEscape()).toBe(false);
});

const modeColors: Record<VimMode, string> = {
  normal: '#55BBF9',
  insert: '#72F6B2',
  visual: '#D498F8',
  visualLine: '#D498F9',
  replace: '#FDF980',
  altScreen: '#ED7892',
};
const coloredConfig: VimEngineConfig = { ...config, getModeColors: mode => modeColors[mode] };
const prefixOf = (input: MiniVimInput, width = 20) => stripTerminalSequences(input.render(width)[0] ?? '').slice(0, 2);

it('has no mode prefix by default', () => {
  const { input } = makeInput({ initialText: 'abc' });
  expect(stripTerminalSequences(input.render(10)[0] ?? '').startsWith('abc')).toBe(true);
});

it('shows a mode letter prefix that follows the Vim mode, colored with the mode color', () => {
  const { input } = makeInput({ initialText: 'word', cursor: 'start', modePrefix: true }, false, coloredConfig);
  const cases: [string | null, VimMode, string][] = [
    [null, 'normal', 'N '],
    ['v', 'visual', 'V '],
    ['V', 'visualLine', 'L '],
    ['\x1b', 'normal', 'N '],
    ['R', 'replace', 'R '],
    ['\x1b', 'normal', 'N '],
    ['i', 'insert', 'I '],
  ];
  for (const [key, mode, prefix] of cases) {
    if (key) input.handleInput(key);
    expect(input.getMode()).toBe(mode);
    const row = input.render(20)[0] ?? '';
    expect(prefixOf(input)).toBe(prefix);
    const [r, g, b] = [1, 3, 5].map(i => Number.parseInt(modeColors[mode].slice(i, i + 2), 16));
    expect(row.startsWith(`\x1b[38;2;${r};${g};${b}m${prefix[0]}\x1b[39m `)).toBe(true);
    expect(visibleWidth(row)).toBe(20);
  }
});

it('caches rendered prefixes separately for each mode', () => {
  const getModeColors = mock(config.getModeColors);
  const { input } = makeInput({ modePrefix: true }, false, { ...config, getModeColors });
  input.render(20);
  input.render(20);
  expect(getModeColors).toHaveBeenCalledTimes(1);
  input.setMode('insert');
  input.render(20);
  input.render(20);
  expect(getModeColors).toHaveBeenCalledTimes(2);
  input.setMode('normal');
  input.render(20);
  expect(getModeColors).toHaveBeenCalledTimes(2);
});

it('accepts custom prefix letters and falls back to defaults for omitted modes', () => {
  const { input } = makeInput({ modePrefix: { normal: '>', insert: '+' } });
  expect(prefixOf(input)).toBe('> ');
  input.setMode('insert');
  expect(prefixOf(input)).toBe('+ ');
  input.handleInput('\x1b');
  input.handleInput('v');
  expect(prefixOf(input)).toBe('V ');
});

it('keeps the caret visible after the prefix and drops the prefix when width is too small', () => {
  const { input } = makeInput({ initialText: '0123456789'.repeat(5), modePrefix: true });
  input.focused = true;
  for (const width of [1, 2, 3, 10, 40]) {
    const rows = input.render(width);
    expect(rows).toHaveLength(1);
    const row = rows[0] ?? '';
    expect(visibleWidth(row)).toBeLessThanOrEqual(width);
    expect(row).toContain(CURSOR_MARKER);
    expect(stripTerminalSequences(row).startsWith('N ')).toBe(width > 2);
  }
  expect(stripTerminalSequences(input.render(10)[0] ?? '')).toBe('N 3456789 ');
});

it('shows the prefix before the placeholder', () => {
  const { input } = makeInput({ placeholder: 'Name', modePrefix: true, initialMode: 'insert' });
  expect(stripTerminalSequences(input.render(10)[0] ?? '')).toBe('I Name    ');
});
