import { afterEach, beforeEach, expect, it } from 'bun:test';
import type { Theme } from '@earendil-works/pi-coding-agent';
import { type EditorTheme, getKeybindings, KeybindingsManager, setKeybindings, TUI_KEYBINDINGS, TuiMainScreen } from '@earendil-works/pi-tui';
import { ConfigLoader } from '../src/config-loader';
import type { VimEngineConfig } from '../src/engine/types';
import { MiniVimEditor } from '../src/mini/mini-vim-editor';
import { MiniVimInput } from '../src/mini/mini-vim-input';
import { VimModalEditor } from '../src/vim-modal-editor';

const identity = (text: string) => text;
const editorTheme = { borderColor: identity, selectList: {} } as EditorTheme;
const theme = { bg: (_name: string, text: string) => text, fg: (_name: string, text: string) => text } as unknown as Theme;
const config: VimEngineConfig = {
  toNormalModeSequence: { leader: 'escape', sequences: [], timeout: 200 },
  getModeColors: () => '#72F6B2',
};

function makeControls(text: string) {
  const terminal = { rows: 8, columns: 120, write() {}, on() {}, off() {}, hideCursor() {}, showCursor() {} };
  const tui = new TuiMainScreen(terminal as unknown as ConstructorParameters<typeof TuiMainScreen>[0], false);
  const keybindings = getKeybindings() as unknown as ConstructorParameters<typeof VimModalEditor>[2];
  const main = new VimModalEditor(tui, editorTheme, keybindings, {
    config: new ConfigLoader(),
    getTheme: () => theme,
    emitEvent: () => {},
    runCommand: () => {},
  });
  main.setText(text);
  return {
    main,
    editor: new MiniVimEditor(tui, theme, config, { initialText: text }),
    input: new MiniVimInput(tui, theme, config, { initialText: text }),
  };
}

let originalKeybindings: ReturnType<typeof getKeybindings>;
beforeEach(() => {
  originalKeybindings = getKeybindings();
  setKeybindings(new KeybindingsManager(TUI_KEYBINDINGS));
});
afterEach(() => {
  setKeybindings(originalKeybindings);
});

it.each([
  ["fn(['x'])", 'fx', 'vib', "'x'"],
  ["fn(['x'])", 'fx', 'vab', "['x']"],
  ["fn(['x'])", 'fx', 'viq', 'x'],
  ["fn(['x'])", 'fx', 'vaq', "'x'"],
  ['call(a, "b c")', '', 'vib', 'a, "b c"'],
  ['call(a, "b c")', '', 'vab', '(a, "b c")'],
  ['call(a, "b c")', '', 'viq', 'b c'],
  ['call(a, "b c")', '', 'vaq', '"b c"'],
])('selects the same text from %j after %s%s in every control', (text, motion, keys, selected) => {
  for (const [name, control] of Object.entries(makeControls(text))) {
    for (const key of `0${motion}${keys}y$p`) control.handleInput(key);
    expect(`${name}: ${control.getText()}`).toBe(`${name}: ${text}${selected}`);
  }
});
