import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import type { Theme } from '@earendil-works/pi-coding-agent';
import { type EditorTheme, getKeybindings, KeybindingsManager, setKeybindings, type TUI, TUI_KEYBINDINGS } from '@earendil-works/pi-tui';
import { ConfigLoader } from '../src/config-loader';
import { PiVimKeysConfigSchema } from '../src/schemas/config.schema';
import { VimModalEditor } from '../src/vim-modal-editor';

const identity = (text: string) => text;
const editorTheme: EditorTheme = {
  borderColor: identity,
  selectList: { selectedPrefix: identity, selectedText: identity, description: identity, scrollInfo: identity, noMatch: identity },
};

function makeEditor(keybindings = new KeybindingsManager(TUI_KEYBINDINGS), hardwareCursor = false, config = new ConfigLoader()) {
  const writes: string[] = [];
  const tui = {
    terminal: { rows: 24, columns: 80, write: (text: string) => writes.push(text) },
    getShowHardwareCursor: () => hardwareCursor,
    requestRender: () => {},
  } as unknown as TUI;
  setKeybindings(keybindings);
  const emitEvent = mock(() => {});
  const runCommand = mock((_target: string) => {});
  const editor = new VimModalEditor(tui, editorTheme, keybindings as ConstructorParameters<typeof VimModalEditor>[2], {
    config,
    getTheme: () => ({ bg: (_name: string, text: string) => text }) as Theme,
    emitEvent,
    runCommand,
  });
  return { editor, writes, tui, emitEvent, runCommand };
}

let previousKeybindings: KeybindingsManager;
beforeEach(() => {
  previousKeybindings = getKeybindings();
});
afterEach(() => {
  setKeybindings(previousKeybindings);
});

describe('normal-mode submit', () => {
  it('submits with Enter by default', () => {
    const { editor } = makeEditor();
    editor.setText('prompt');
    editor.onSubmit = mock(() => {});

    expect(editor.modeLabel).toBe(' NORMAL ');
    editor.handleInput('\r');

    expect(editor.onSubmit).toHaveBeenCalledTimes(1);
    expect(editor.onSubmit).toHaveBeenCalledWith('prompt');
  });

  it('submits with the configured key instead of Enter', () => {
    const { editor } = makeEditor(new KeybindingsManager(TUI_KEYBINDINGS, { 'tui.input.submit': 'ctrl+s' }));
    editor.setText('remapped prompt');
    editor.onSubmit = mock(() => {});

    expect(editor.modeLabel).toBe(' NORMAL ');
    editor.handleInput('\r');
    expect(editor.onSubmit).not.toHaveBeenCalled();
    editor.handleInput('\x13');

    expect(editor.onSubmit).toHaveBeenCalledTimes(1);
    expect(editor.onSubmit).toHaveBeenCalledWith('remapped prompt');
  });
});

describe('command keybind dispatch', () => {
  const target = 'pi.vimKeys.command:mcp login';
  class CommandConfig extends ConfigLoader {
    override get defaultConfig() {
      return PiVimKeysConfigSchema.parse({ keybinds: { 'ctrl+e': target, '<leader>m': target } });
    }
  }

  it.each([
    ['direct', ['\x05']],
    ['leader', [' ', 'm']],
  ])('runs a %s command binding in normal mode without changing the editor or emitting an event', (_binding, keys) => {
    const { editor, emitEvent, runCommand } = makeEditor(undefined, false, new CommandConfig());
    editor.setText('keep this draft');
    editor.handleInput('0');
    const cursor = editor.getCursor();

    for (const key of keys) editor.handleInput(key);

    expect(runCommand).toHaveBeenCalledTimes(1);
    expect(runCommand).toHaveBeenCalledWith(target);
    expect(emitEvent).not.toHaveBeenCalled();
    expect(editor.getText()).toBe('keep this draft');
    expect(editor.getCursor()).toEqual(cursor);
    expect(editor.modeLabel).toBe(' NORMAL ');
  });

  it('does not dispatch command bindings in insert mode', () => {
    const { editor, emitEvent, runCommand } = makeEditor(undefined, false, new CommandConfig());
    editor.handleInput('i');
    editor.handleInput('\x05');
    editor.handleInput(' ');
    editor.handleInput('m');

    expect(runCommand).not.toHaveBeenCalled();
    expect(emitEvent).not.toHaveBeenCalled();
    expect(editor.getText()).toBe(' m');
    expect(editor.modeLabel).toBe(' INSERT ');
  });
});

describe('insert-mode Escape', () => {
  function makeInterruptibleEditor(config?: ConfigLoader) {
    const keybindings = new KeybindingsManager({ ...TUI_KEYBINDINGS, 'app.interrupt': { defaultKeys: 'escape' } });
    const { editor } = makeEditor(keybindings, false, config);
    editor.onEscape = mock(() => {});
    editor.handleInput('i');
    expect(editor.modeLabel).toBe(' INSERT ');
    return editor;
  }

  it('still reaches CustomEditor with a kj remap', () => {
    const editor = makeInterruptibleEditor(
      new (class extends ConfigLoader {
        override get toNormalModeSequence(): ConfigLoader['toNormalModeSequence'] {
          return { ...super.toNormalModeSequence, leader: 'k', sequences: ['j'] };
        }
      })(),
    );

    editor.handleInput('\x1b');

    expect(editor.onEscape).toHaveBeenCalledTimes(1);
    expect(editor.modeLabel).toBe(' INSERT ');
  });

  it('leaves insert without invoking CustomEditor when Escape is the remap', () => {
    const editor = makeInterruptibleEditor();

    editor.handleInput('\x1b');

    expect(editor.onEscape).not.toHaveBeenCalled();
    expect(editor.modeLabel).toBe(' NORMAL ');
  });
});

it('main editor reclaims its cursor shape', () => {
  const { editor, writes, tui } = makeEditor(undefined, true);

  editor.focused = true;
  expect(editor.focused).toBe(true);
  editor.focused = false;
  expect(editor.focused).toBe(false);
  tui.terminal.write('\x1b[6 q');
  editor.focused = true;
  expect(editor.focused).toBe(true);

  expect(writes).toEqual(['\x1b[2 q', '\x1b[0 q', '\x1b[6 q', '\x1b[2 q']);
});
