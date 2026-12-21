import { expect, it } from 'bun:test';
import type { Theme } from '@earendil-works/pi-coding-agent';
import {
  type EditorTheme,
  KeybindingsManager,
  stripTerminalSequences,
  type Terminal,
  TUI_KEYBINDINGS,
  TuiAltScreen,
  TuiMainScreen,
} from '@earendil-works/pi-tui';
import { resolveVimConfig, toVimEngineConfig } from '../src/config/resolve-vim-config';
import { ConfigLoader } from '../src/config-loader';
import { MiniVimEditor, MiniVimInput } from '../src/mini';
import { VimModalEditor } from '../src/vim-modal-editor';

class Screen extends TuiAltScreen {
  frame() {
    this.doRender();
  }
}

function terminalStub() {
  let receive = (_data: string) => {};
  const writes: string[] = [];
  const terminal = {
    rows: 12,
    columns: 40,
    write(data: string) {
      writes.push(data);
    },
    hideCursor() {},
    showCursor() {},
    start(onInput: typeof receive) {
      receive = onInput;
    },
    stop() {},
  } as unknown as Terminal;
  return { terminal, writes, send: (data: string) => receive(data) };
}

const theme = { fg: (_: string, text: string) => text, bg: (_: string, text: string) => text } as unknown as Theme;
const editorTheme = { borderColor: (text: string) => text, selectList: {} } as EditorTheme;

for (const kind of ['main', 'editor', 'input']) {
  for (const enabled of [true, false]) {
    it(`routes fullscreen terminal events to ${kind} with mouse=${enabled}`, () => {
      const { terminal, send } = terminalStub();
      const copied: string[] = [];
      const tui = new Screen(terminal, false, undefined, {
        mouse: true,
        copyOnSelect: true,
        copySelection: async text => {
          copied.push(text);
          return true;
        },
      });
      const mini = toVimEngineConfig(resolveVimConfig({ overrides: { mouse: enabled } }).config);
      const config = new ConfigLoader();
      Object.defineProperty(config, 'mouse', { value: enabled });
      const keys = new KeybindingsManager(TUI_KEYBINDINGS);
      const control =
        kind === 'input'
          ? new MiniVimInput(tui, theme, mini)
          : kind === 'editor'
            ? new MiniVimEditor(tui, theme, mini, { border: false })
            : new VimModalEditor(tui, editorTheme, keys as unknown as ConstructorParameters<typeof VimModalEditor>[2], {
                config,
                getTheme: () => theme,
                emitEvent() {},
                runCommand() {},
              });
      control.setText('alpha beta!');
      tui.setLayoutRoot(control);
      tui.start();
      try {
        tui.frame();
        const row = tui.getScreenLines().findIndex(s => stripTerminalSequences(s).includes('alpha beta!')) + 1;
        expect(row).toBeGreaterThan(0);
        const event = (x: number, button = 0, release = false) => send(`\x1b[<${button};${x + 1};${row}${release ? 'm' : 'M'}`);
        event(6);
        event(9, 32);
        event(9, 0, true);
        if (!enabled) {
          expect(copied.length).toBe(1);
          expect(control.getText()).toBe('alpha beta!');
          return;
        }
        expect(copied).toEqual([]);
        expect(control.focused).toBe(true);
        send('d');
        expect(control.getText()).toBe('alpha !');
        const click = (x: number) => {
          event(x);
          event(x, 0, true);
        };
        tui.frame();
        click(2);
        click(2);
        send('d');
        expect(control.getText()).toBe(' !');
        tui.frame();
        click(1);
        click(1);
        click(1);
        send('d');
        expect(control.getText()).toBe('');
        expect(copied).toEqual([]);
      } finally {
        tui.stop();
        if ('dispose' in control) control.dispose();
        else control.cleanup();
      }
    });
  }
}

it('leaves terminal selection enabled on the regular screen', () => {
  const { terminal, writes } = terminalStub();
  const tui = new TuiMainScreen(terminal);
  tui.addChild(new MiniVimInput(tui, theme, toVimEngineConfig(resolveVimConfig({}).config)));
  tui.start();
  tui.stop();
  expect(writes.join('')).not.toMatch(/\[\?100[0236]h/);
});
