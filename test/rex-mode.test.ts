import { describe, expect, it, mock, spyOn } from 'bun:test';
import type { Theme } from '@earendil-works/pi-coding-agent';
import { type EditorTheme, KeybindingsManager, setKeybindings, type TUI, TUI_KEYBINDINGS } from '@earendil-works/pi-tui';
import { ConfigLoader } from '../src/config-loader';
import { REX_PASTE_TIMEOUT_MS, RexModeController, type RexModeControllerOptions } from '../src/rex-mode/rex-mode-controller';
import { type PiVimKeysConfig, PiVimKeysConfigSchema } from '../src/schemas/config.schema';
import { VimModalEditor } from '../src/vim-modal-editor';

const editorTheme: EditorTheme = {
  borderColor: text => text,
  selectList: {} as EditorTheme['selectList'],
};
const theme = { fg: (_name: string, text: string) => text } as unknown as Theme;
const imagePath = '/tmp/image.png';
const bracketedPaste = `\x1b[200~${imagePath}\x1b[201~`;

function makeEditor() {
  const config = new ConfigLoader();
  const internals = config as unknown as { config: PiVimKeysConfig; initializeAppKeybindingMaps(): void };
  internals.config = PiVimKeysConfigSchema.parse({
    keybinds: {
      '<leader>r': 'pi.vimKeys.toggleRexMode',
      '<leader>p': 'pi.vimKeys.rexPaste',
      '<leader>v': 'app.clipboard.pasteImage',
    },
  });
  internals.initializeAppKeybindingMaps();

  const tui = {
    terminal: { rows: 25, columns: 80, write() {} },
    getShowHardwareCursor: () => true,
    requestRender() {},
  } as unknown as TUI;
  const keybindings = new KeybindingsManager({
    ...TUI_KEYBINDINGS,
    'app.clipboard.pasteImage': { defaultKeys: 'ctrl+v', description: 'Paste from clipboard' },
  });
  setKeybindings(keybindings);

  let timeout: (() => void) | undefined;
  const runRex = mock(async () => ({ exitCode: 0, stderr: '' }));
  const notify = mock<RexModeControllerOptions['notify']>(() => {});
  const rexMode = new RexModeController({
    available: true,
    alwaysShowStatus: false,
    setStatus() {},
    notify,
    getTheme: () => theme,
    runRex,
    timers: {
      setInterval: () => 1 as unknown as ReturnType<typeof setInterval>,
      clearInterval() {},
      setTimeout: (callback, ms) => {
        expect(ms).toBe(REX_PASTE_TIMEOUT_MS);
        timeout = callback;
        return 2 as unknown as ReturnType<typeof setTimeout>;
      },
      clearTimeout: () => {
        timeout = undefined;
      },
    },
  });
  const emitEvent = mock(() => {});
  const editor = new VimModalEditor(tui, editorTheme, keybindings as unknown as ConstructorParameters<typeof VimModalEditor>[2], {
    config,
    getTheme: () => theme,
    emitEvent,
    runCommand: () => {},
    rexMode,
  });
  const onPasteImage = mock(() => {});
  editor.onPasteImage = onPasteImage;
  editor.setText('before');
  editor.focused = true;

  const leader = (key: string) => {
    editor.handleInput(' ');
    editor.handleInput(key);
  };
  const requestRexPaste = () => {
    leader('r');
    leader('p');
  };
  return { editor, rexMode, runRex, notify, emitEvent, onPasteImage, leader, requestRexPaste, expire: () => timeout?.() };
}

describe('rex-mode editor integration', () => {
  it('toggles with the configured action without editing or emitting an event', () => {
    const { editor, rexMode, emitEvent, leader, notify } = makeEditor();
    const cursor = editor.getCursor();
    leader('r');
    expect(rexMode.isEnabled()).toBe(true);
    leader('r');
    expect(rexMode.isEnabled()).toBe(false);
    expect(notify.mock.calls).toEqual([
      ['rex-mode on', 'info'],
      ['rex-mode off', 'info'],
    ]);
    expect(editor.getText()).toBe('before');
    expect(editor.getCursor()).toEqual(cursor);
    expect(editor.modeLabel).toBe(' NORMAL ');
    expect(emitEvent).not.toHaveBeenCalled();
  });

  it('requests a Rex paste when enabled without native paste or event emission', () => {
    const { rexMode, runRex, notify, onPasteImage, emitEvent, requestRexPaste } = makeEditor();
    requestRexPaste();
    expect(rexMode.isPending()).toBe(true);
    expect(notify).toHaveBeenCalledWith('Rex paste started (esc to cancel)', 'info');
    expect(runRex).toHaveBeenCalledTimes(1);
    expect(onPasteImage).not.toHaveBeenCalled();
    expect(emitEvent).not.toHaveBeenCalled();
  });

  it('falls back to native paste when off without running Rex or emitting an event', () => {
    const { rexMode, runRex, onPasteImage, emitEvent, leader } = makeEditor();
    leader('p');
    expect(onPasteImage).toHaveBeenCalledTimes(1);
    expect(runRex).not.toHaveBeenCalled();
    expect(rexMode.isPending()).toBe(false);
    expect(emitEvent).not.toHaveBeenCalled();
  });

  it('inserts the pending paste in normal mode and clamps the end-of-line cursor', () => {
    const { editor, rexMode, requestRexPaste } = makeEditor();
    requestRexPaste();
    editor.handleInput(bracketedPaste);
    expect(editor.getText()).toBe(`before ${imagePath}`);
    expect(editor.getCursor()).toEqual({ line: 0, col: editor.getText().length - 1 });
    expect(editor.modeLabel).toBe(' NORMAL ');
    expect(rexMode.isPending()).toBe(false);
  });

  it('ignores edits, mode changes, and leader bindings while pending', () => {
    const { editor, rexMode, onPasteImage, leader, requestRexPaste } = makeEditor();
    editor.handleInput('0');
    const cursor = editor.getCursor();
    requestRexPaste();

    editor.handleInput('x');
    editor.handleInput('i');
    leader('v');
    expect(editor.getText()).toBe('before');
    expect(editor.getCursor()).toEqual(cursor);
    expect(editor.modeLabel).toBe(' NORMAL ');
    expect(onPasteImage).not.toHaveBeenCalled();
    expect(rexMode.isPending()).toBe(true);
  });

  it('cancels with escape, notifies, and unlocks input without a stale leader chord', () => {
    const { editor, rexMode, notify, onPasteImage, requestRexPaste } = makeEditor();
    requestRexPaste();
    editor.handleInput(' ');
    editor.handleInput('\x1b');

    expect(rexMode.isPending()).toBe(false);
    expect(notify).toHaveBeenLastCalledWith('Rex paste cancelled', 'info');
    expect(editor.modeLabel).toBe(' NORMAL ');
    editor.handleInput('v');
    expect(editor.modeLabel).toBe(' VISUAL ');
    expect(onPasteImage).not.toHaveBeenCalled();
  });

  it('discards a late normal-mode paste after escape cancels the request', () => {
    const { editor, requestRexPaste } = makeEditor();
    requestRexPaste();
    editor.handleInput('\x1b');
    editor.handleInput(bracketedPaste);
    expect(editor.getText()).toBe('before');
    expect(editor.modeLabel).toBe(' NORMAL ');
  });

  it('undoes a Rex paste using the normal-mode undo command', () => {
    const { editor, requestRexPaste } = makeEditor();
    const cursor = editor.getCursor();
    requestRexPaste();
    editor.handleInput(bracketedPaste);
    expect(editor.getText()).toBe(`before ${imagePath}`);
    editor.handleInput('u');
    expect(editor.getText()).toBe('before');
    expect(editor.getCursor()).toEqual(cursor);
  });

  it('discards a stray normal-mode paste while enabled but not pending', () => {
    const { editor, rexMode, leader } = makeEditor();
    leader('r');
    editor.handleInput(bracketedPaste);
    expect(editor.getText()).toBe('before');
    expect(editor.modeLabel).toBe(' NORMAL ');
    expect(rexMode.isPending()).toBe(false);
  });

  it('discards a late normal-mode paste after the pending request times out', () => {
    const { editor, rexMode, requestRexPaste, expire } = makeEditor();
    requestRexPaste();
    expect(rexMode.isPending()).toBe(true);
    expire();
    expect(rexMode.isPending()).toBe(false);
    editor.handleInput(bracketedPaste);
    expect(editor.getText()).toBe('before');
  });

  it('keeps the app clipboard action and insert-mode ctrl+v native when Rex is enabled', () => {
    const { editor, rexMode, runRex, onPasteImage, leader } = makeEditor();
    const requestPaste = spyOn(rexMode, 'requestPaste');
    leader('r');
    leader('v');
    expect(onPasteImage).toHaveBeenCalledTimes(1);
    editor.handleInput('i');
    editor.handleInput('\x16');
    expect(onPasteImage).toHaveBeenCalledTimes(2);
    expect(requestPaste).not.toHaveBeenCalled();
    expect(runRex).not.toHaveBeenCalled();
    expect(rexMode.isPending()).toBe(false);
  });
});
