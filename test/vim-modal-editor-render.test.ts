import { describe, expect, it, spyOn } from 'bun:test';
import type { Theme } from '@earendil-works/pi-coding-agent';
import {
  CURSOR_MARKER,
  type EditorTheme,
  KeybindingsManager,
  setKeybindings,
  TUI_KEYBINDINGS,
  TuiAltScreen,
  TuiMainScreen,
  visibleWidth,
} from '@earendil-works/pi-tui';
import { ConfigLoader } from '../src/config-loader';
import { crayon } from '../src/utils/crayon.util';
import { VimModalEditor } from '../src/vim-modal-editor';
import { mouse } from './helpers/mouse';

const editorTheme: EditorTheme = {
  borderColor: (text: string) => text,
  selectList: {
    selectedPrefix: text => text,
    selectedText: text => text,
    description: text => text,
    scrollInfo: text => text,
    noMatch: text => text,
  },
};
const theme = {
  bg: (_name: string, text: string) => `\x1b[48;2;80;80;80m${text}\x1b[49m`,
  fg: (_name: string, text: string) => `\x1b[37m${text}\x1b[39m`,
} as unknown as Theme;

function makeEditor(text = 'one\ntwo\nthree', hardwareCursor = false, config = new ConfigLoader()) {
  const terminal = { rows: 8, columns: 120, write() {}, on() {}, off() {}, hideCursor() {}, showCursor() {} };
  const tui = new TuiMainScreen(terminal as unknown as ConstructorParameters<typeof TuiMainScreen>[0], hardwareCursor);
  const keybindings = new KeybindingsManager(TUI_KEYBINDINGS);
  setKeybindings(keybindings);
  const editor = new VimModalEditor(tui, editorTheme, keybindings as unknown as ConstructorParameters<typeof VimModalEditor>[2], {
    config,
    getTheme: () => theme,
    emitEvent: () => {},
    runCommand: () => {},
  });
  editor.setText(text);
  editor.focused = true;
  return { editor, tui };
}

function plain(line: string): string {
  return crayon.stripAnsi(line);
}

function assertWidth(lines: string[], width: number): void {
  for (const line of lines) expect(visibleWidth(plain(line))).toBe(width);
}

function bottom(editor: VimModalEditor, width: number): string {
  const lines = editor.render(width);
  return plain(lines[lines.length - 1] ?? '');
}

describe('VimModalEditor mouse', () => {
  it('captures, focuses and renders a reverse drag that survives release and keyboard extension', () => {
    const { editor, tui } = makeEditor('alpha beta!');
    const render = spyOn(tui, 'requestRender');
    editor.render(30);
    expect(editor.handleMouse(mouse('press', 9, 1))).toMatchObject({ capture: true, focus: true });
    editor.handleMouse(mouse('drag', 6, 1));
    expect(render).toHaveBeenCalled();
    editor.handleMouse(mouse('release', 6, 1));
    expect(editor.render(30)[1]).toContain('48;2;80;80;80m');
    expect(editor.getCursor().col).toBe(6);
    editor.handleInput('h');
    editor.handleInput('d');
    expect(editor.getText()).toBe('alpha!');
  });

  it('uses the visual register for yank and change', () => {
    const { editor } = makeEditor('alpha beta!');
    editor.render(30);
    editor.handleMouse(mouse('click', 7, 1, 2));
    editor.handleInput('y');
    editor.handleInput('$');
    editor.handleInput('p');
    expect(editor.getText()).toBe('alpha beta!beta');
    editor.render(30);
    editor.handleMouse(mouse('click', 1, 1, 2));
    editor.handleInput('c');
    editor.handleInput('X');
    expect(editor.getText()).toBe('X beta!beta');
  });

  it('leaves other buttons, wheel and disabled gestures to Pi', () => {
    const { editor } = makeEditor('alpha');
    editor.render(30);
    expect(editor.handleMouse({ ...mouse('press', 0, 1), button: 'right' })).toBeUndefined();
    expect(editor.handleMouse(mouse('wheel', 0, 1))).toBeUndefined();
    Object.defineProperty(editor.config, 'mouse', { value: false });
    expect(editor.handleMouse(mouse('press', 1, 1))).toBeUndefined();
    expect(editor.handleMouse(mouse('drag', 3, 1))).toBeUndefined();
    editor.handleMouse(mouse('click', 2, 1, 2));
    expect(editor.getCursor().col).toBe(2);
  });

  it('ignores padding without moving past the line end or invalidating replace restore', () => {
    const { editor } = makeEditor('abc\ndef');
    editor.setPaddingX(2);
    editor.render(30);
    editor.handleMouse(mouse('click', 2, 1));
    editor.handleMouse(mouse('click', 28, 1));
    expect(editor.getCursor()).toEqual({ line: 0, col: 0 });
    editor.handleInput('R');
    editor.handleMouse(mouse('click', 0, 2));
    editor.handleInput('X');
    editor.handleInput('\x7f');
    expect(editor.getText()).toBe('abc\ndef');
    expect(editor.getCursor()).toEqual({ line: 0, col: 0 });
  });

  it('drops stale presses on replacement and cleanup', () => {
    const { editor } = makeEditor('abc');
    for (const reset of [() => editor.setText('new'), () => editor.cleanup()]) {
      editor.render(30);
      editor.handleMouse(mouse('press', 0, 1));
      reset();
      expect(editor.handleMouse(mouse('drag', 1, 1))).toBeUndefined();
    }
  });
});

describe('VimModalEditor render integration', () => {
  it('appends without changing focus, mode, selection or border', () => {
    for (const focused of [true, false]) {
      for (const key of ['', 'i', 'v', 'V', 'R']) {
        const { editor } = makeEditor('draft', true);
        editor.handleInput('0');
        if (key) editor.handleInput(key);
        if (key === 'v') editor.handleInput('l');
        editor.focused = focused;
        const before = editor.render(40);
        const cursor = editor.getCursor();
        const mode = editor.modeLabel;
        expect(editor.appendNvimPrompt('A')).toBe(true);
        expect(editor.getText()).toBe('draft\nA');
        expect(editor.getCursor()).toEqual(cursor);
        expect(editor.modeLabel).toBe(mode);
        expect(editor.focused).toBe(focused);
        expect(editor.render(40).slice(0, 2)).toEqual(before.slice(0, 2));
      }
    }
  });

  it('keeps native scroll indicators after appending offscreen', () => {
    const { editor } = makeEditor(Array.from({ length: 40 }, (_, i) => `row ${i}`).join('\n'));
    for (let i = 0; i < 15; i++) editor.handleInput('k');
    editor.handleInput('v');
    editor.handleInput('j');
    for (const width of [10, 20, 80]) {
      const before = editor.render(width);
      expect(editor.appendNvimPrompt('note')).toBe(true);
      const after = editor.render(width);
      expect(after.slice(0, -1)).toEqual(before.slice(0, -1));
      expect(plain(after[0] ?? '')).toContain('↑');
      if (width >= 20) expect(plain(after.at(-1) ?? '')).toContain('↓');
      assertWidth(after, width);
    }
  });

  it('renders ALT-S on the bottom border without adding rows or moving the cursor marker', () => {
    const config = new ConfigLoader();
    (config as unknown as { config: { keybinds: Record<string, string> } }).config.keybinds = {
      'ctrl+w': 'pi.vimKeys.altScreenMode',
    };
    (config as unknown as { initializeAppKeybindingMaps(): void }).initializeAppKeybindingMaps();
    const { editor, tui } = makeEditor('cursor', true, config);
    const before = editor.render(80);
    Object.setPrototypeOf(tui, TuiAltScreen.prototype);
    editor.handleInput('\x17');
    const during = editor.render(80);
    expect(editor.handleMouse(mouse('press', 1, 1))).toBeUndefined();
    expect(during.length).toBe(before.length);
    expect(during[0]).toBe(before[0]);
    expect(plain(during.at(-1) ?? '')).toContain(' ALT-S ');
    expect(during.some(line => plain(line).includes('leave alt-screen mode'))).toBe(false);
    const markerRow = before.findIndex(line => line.includes(CURSOR_MARKER));
    expect(markerRow).toBeGreaterThanOrEqual(0);
    expect(during[markerRow]).toBe(before[markerRow]);
    expect(during[markerRow]).not.toContain('\x1b[7m');
    assertWidth(during, 80);
    editor.handleInput(' ');
    expect(bottom(editor, 80)).toContain(' ALT-S <leader>_ ');
    editor.handleInput('\x1b');
    expect(editor.render(80)).toEqual(before);
  });

  it('uses the default and overridden alt-screen label color', () => {
    for (const color of ['#ED7892', '#123456']) {
      const config = new ConfigLoader();
      (config as unknown as { config: { keybinds: Record<string, string> } }).config.keybinds = { 'ctrl+w': 'pi.vimKeys.altScreenMode' };
      (config as unknown as { initializeAppKeybindingMaps(): void }).initializeAppKeybindingMaps();
      if (color !== '#ED7892') {
        (config as unknown as { config: { colors: { altScreen: string } } }).config.colors.altScreen = color;
      }
      const { editor, tui } = makeEditor('cursor', false, config);
      Object.setPrototypeOf(tui, TuiAltScreen.prototype);
      editor.handleInput('\x17');
      expect(editor.config.getModeColors('altScreen')).toBe(color);
      const expected = crayon.reverseVideo(crayon.colorize(' ALT-S ', { fg: color }));
      expect(editor.render(40).at(-1) ?? '').toContain(expected);
      for (const width of [10, 20]) assertWidth(editor.render(width), width);
    }
  });

  for (const key of ['', 'i', 'v', 'V', 'R']) {
    it(`renders no indicator row in other modes (entry ${key || 'normal'})`, () => {
      const { editor } = makeEditor();
      if (key) editor.handleInput(key);
      expect(editor.render(80).some(line => plain(line).includes('leave alt-screen mode'))).toBe(false);
    });
  }

  it('puts every mode label on the Pi bottom border', () => {
    const { editor } = makeEditor();
    expect(bottom(editor, 40)).toContain(plain(editor.modeLabel));
    editor.handleInput('i');
    expect(bottom(editor, 40)).toContain(plain(editor.modeLabel));
    editor.handleInput('\x1b');
    editor.handleInput('v');
    expect(bottom(editor, 40)).toContain(plain(editor.modeLabel));
    editor.handleInput('V');
    expect(bottom(editor, 40)).toContain(plain(editor.modeLabel));
  });

  it('shows pending normal-mode chords beside the mode label', () => {
    const { editor } = makeEditor();
    editor.handleInput('d');
    const border = bottom(editor, 40);
    expect(border).toContain(plain(editor.modeLabel));
    expect(border).toContain('d');
  });

  it('shows the REPLACE label on the bottom border in replace mode', () => {
    const { editor } = makeEditor();
    editor.handleInput('R');

    expect(bottom(editor, 40)).toContain('REPLACE');
    expect(editor.modeLabel).toContain('REPLACE');
  });

  it('shows the replace operator pending hint beside the mode label', () => {
    const { editor } = makeEditor();
    editor.handleInput('r');

    const border = bottom(editor, 40);
    expect(border).toContain('r_');
    expect(border).toContain(plain(editor.modeLabel));
  });

  it('renders the REPLACE label with the configured replace color', () => {
    const config = new ConfigLoader();
    const customColor = '#123456';
    (config as unknown as { config: { colors: { replace: string } } }).config.colors.replace = customColor;
    const { editor } = makeEditor('one\ntwo\nthree', false, config);
    expect(editor.config.getModeColors('replace')).toBe(customColor);

    editor.handleInput('R');

    const expected = crayon.reverseVideo(crayon.colorize(' REPLACE ', { fg: customColor }));
    const lines = editor.render(40);
    expect(lines[lines.length - 1] ?? '').toContain(expected);
  });

  it('retains Pi scroll indicators alongside the mode label', () => {
    const { editor } = makeEditor(Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n'));
    for (let i = 0; i < 15; i++) editor.handleInput('k');
    const lines = editor.render(20).map(plain);
    expect(lines[0]).toContain('↑');
    expect(lines.at(-1)).toContain('↓');
    expect(lines.at(-1)).toContain(plain(editor.modeLabel));
  });

  for (const padding of [0, 1, 2]) {
    for (const width of [10, 20, 40, 80, 120]) {
      it(`preserves exact row widths (${width}, padding ${padding})`, () => {
        const { editor } = makeEditor('short\na longer line that wraps across rows\ntail');
        editor.setPaddingX(padding);
        assertWidth(editor.render(width), width);
      });
    }
  }

  it('keeps visual highlights aligned after scrolling and width changes', () => {
    const { editor } = makeEditor(Array.from({ length: 40 }, (_, i) => `row ${i}`).join('\n'));
    for (let i = 0; i < 15; i++) editor.handleInput('k');
    editor.handleInput('v');
    editor.handleInput('j');
    const narrow = editor.render(20);
    const selected = narrow.filter(line => line.includes('\x1b[48;2;80;80;80m'));
    expect(selected.length).toBeGreaterThan(0);
    const wide = editor.render(100);
    expect(wide.filter(line => line.includes('\x1b[48;2;80;80;80m')).length).toBeGreaterThan(0);
    assertWidth(wide, 100);
  });

  it('keeps autocomplete rows and bottom mode border correctly sized', async () => {
    const { editor } = makeEditor('h');
    editor.setAutocompleteProvider({
      triggerCharacters: ['h'],
      async getSuggestions() {
        return {
          items: [
            { value: 'hello', label: 'hello' },
            { value: 'hi', label: 'hi' },
          ],
          prefix: 'h',
        };
      },
      shouldTriggerFileCompletion: () => true,
      applyCompletion(lines) {
        return { lines, cursorLine: 0, cursorCol: 1 };
      },
    });
    editor.handleInput('i');
    editor.handleInput('\t');
    await new Promise(resolve => setTimeout(resolve, 25));
    const lines = editor.render(40);
    expect(editor.isShowingAutocomplete()).toBe(true);
    expect(editor.handleMouse(mouse('press', 1, 3))).toMatchObject({ handled: true, focus: true });
    editor.handleMouse(mouse('release', 1, 3));
    editor.handleMouse(mouse('click', 1, 3));
    expect(editor.isShowingAutocomplete()).toBe(false);
    expect(lines.some(line => plain(line).includes(plain(editor.modeLabel)))).toBe(true);
    assertWidth(lines, 40);
  });

  it('highlights visual and visual-line selections without line padding artifacts', () => {
    const { editor } = makeEditor('alpha\nbeta\ngamma');
    editor.handleInput('k');
    editor.handleInput('v');
    editor.handleInput('j');
    const visual = editor.render(40);
    expect(visual.map(plain).join('\n')).toContain('alpha');
    expect(visual.some(line => line.includes('\x1b[48;2;80;80;80m'))).toBe(true);

    editor.handleInput('\x1b');
    editor.handleInput('V');
    const line = editor.render(40).find(row => plain(row).includes('gamma')) ?? '';
    expect(line.split('\x1b[48;2;80;80;80m').length - 1).toBe(1);
  });

  it('strips the fake cursor only when hardware cursor is enabled', () => {
    const hardware = makeEditor('cursor', true).editor;
    const fake = makeEditor('cursor', false).editor;
    hardware.focused = true;
    fake.focused = true;
    const hardwareLines = hardware.render(30);
    const fakeLines = fake.render(30);
    const hardwareCursorLine = hardwareLines.find(line => line.includes(CURSOR_MARKER)) ?? '';
    const fakeCursorLine = fakeLines.find(line => line.includes(CURSOR_MARKER)) ?? '';
    expect(hardwareCursorLine).toContain(CURSOR_MARKER);
    expect(hardwareCursorLine).not.toContain('\x1b[7m');
    expect(fakeCursorLine).toContain(CURSOR_MARKER);
    // Newer Pi versions defer fake-cursor styling to the TUI compositor.
    expect(fakeCursorLine.includes('\x1b[7m') || fakeCursorLine.includes('\x1b_pi:fc\x07')).toBe(true);
  });
});
