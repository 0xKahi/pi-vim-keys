import { describe, expect, it, mock, spyOn } from 'bun:test';
import type { Theme } from '@earendil-works/pi-coding-agent';
import { Editor, type EditorTheme, KeybindingsManager, setKeybindings, TUI_KEYBINDINGS, TuiMainScreen } from '@earendil-works/pi-tui';
import { ConfigLoader } from '../src/config-loader';
import { EditorCompassController } from '../src/editor/editor-compass-controller';
import { TextEditController } from '../src/editor/text-edit-controller';
import { getEditorInternals } from '../src/editor/types';
import type { RexModeController } from '../src/rex-mode/rex-mode-controller';
import { VimModalEditor } from '../src/vim-modal-editor';

const EDITOR_THEME: EditorTheme = {
  borderColor: (str: string) => str,
  selectList: {} as EditorTheme['selectList'],
};

function makeEditor(text = ''): Editor {
  const terminal = { rows: 30, columns: 200, write() {}, on() {}, off() {}, hideCursor() {}, showCursor() {} };
  const tui = new TuiMainScreen(terminal as unknown as ConstructorParameters<typeof TuiMainScreen>[0], false);
  const editor = new Editor(tui, EDITOR_THEME);
  editor.setText(text);
  return editor;
}

function makeController(editor: Editor): TextEditController {
  return new TextEditController(editor, {
    isFocused: () => editor.focused,
    notifyChange: () => {},
    requestRender: () => {},
    isHardwareCursorEnabled: () => false,
  });
}

function paste(editor: Editor, text: string): void {
  editor.handleInput(`\x1b[200~${text}\x1b[201~`);
}

const firstPaste = Array.from({ length: 12 }, (_, index) => `first paste line ${index}`).join('\n');
const secondPaste = Array.from({ length: 12 }, (_, index) => `second paste line ${index}`).join('\n');

function makeModalEditor(text = '', rexMode?: RexModeController): VimModalEditor {
  const terminal = { rows: 30, columns: 200, write() {}, on() {}, off() {}, hideCursor() {}, showCursor() {} };
  const tui = new TuiMainScreen(terminal as unknown as ConstructorParameters<typeof TuiMainScreen>[0], false);
  const keybindings = new KeybindingsManager(TUI_KEYBINDINGS);
  setKeybindings(keybindings);
  const editor = new VimModalEditor(tui, EDITOR_THEME, keybindings as unknown as ConstructorParameters<typeof VimModalEditor>[2], {
    config: new ConfigLoader(),
    getTheme: () => ({}) as Theme,
    emitEvent: () => {},
    runCommand: () => {},
    rexMode,
  });
  editor.setText(text);
  return editor;
}

describe('Neovim append transaction', () => {
  for (const draft of ['', 'Review', 'Review\n', 'Review\n\n']) {
    it(`separates nonempty sections for ${JSON.stringify(draft)} without submitting`, () => {
      const editor = makeModalEditor(draft);
      const submit = mock();
      editor.onSubmit = submit;
      const cursor = editor.getCursor();
      const mode = editor.modeLabel;
      expect(editor.appendNvimPrompt('A\n\nB')).toBe(true);
      const expected = `${draft + (draft === 'Review' ? '\n' : '')}A\n\nB`;
      expect(editor.getExpandedText()).toBe(expected);
      expect(editor.modeLabel).toBe(mode);
      editor.handleInput('u');
      expect(editor.getText()).toBe(draft);
      expect(editor.getCursor()).toEqual(cursor);
      editor.handleInput('U');
      expect(editor.getExpandedText()).toBe(expected);
      expect(submit).not.toHaveBeenCalled();
    });
  }

  it('preserves a leading newline, tabs and internal line breaks and rejects terminal controls', () => {
    const editor = makeModalEditor('draft');
    expect(editor.appendNvimPrompt('\nA\tB\r\nC\rD界😀')).toBe(true);
    expect(editor.appendNvimPrompt('bad\x1b[2J')).toBe(false);
    expect(editor.getExpandedText()).toBe('draft\nA\tB\nC\nD界😀');
    editor.handleInput('u');
    expect(editor.getText()).toBe('draft');
  });

  it('keeps existing large markers and restores the original cursor in one undo', () => {
    const editor = makeModalEditor('Review');
    editor.handleInput('i');
    paste(editor, firstPaste);
    editor.handleInput('\x1b');
    editor.handleInput('0');
    const before = { text: editor.getText(), expanded: editor.getExpandedText(), cursor: editor.getCursor() };
    const notes = `A\n\n${secondPaste}`;
    expect(editor.appendNvimPrompt(notes)).toBe(true);
    expect(editor.getText()).toContain(before.text);
    const after = { text: editor.getText(), expanded: editor.getExpandedText(), cursor: editor.getCursor() };
    expect(after.expanded).toBe(`${before.expanded}\n${notes}`);
    expect(after.cursor).toEqual(before.cursor);
    expect(editor.appendNvimPrompt('last')).toBe(true);
    expect(editor.getExpandedText()).toBe(`${after.expanded}\nlast`);
    editor.handleInput('u');
    expect(editor.getExpandedText()).toBe(after.expanded);
    editor.handleInput('U');
    expect(editor.getExpandedText()).toBe(`${after.expanded}\nlast`);
    editor.handleInput('u');
    for (let cycle = 0; cycle < 3; cycle++) {
      editor.handleInput('u');
      expect({ text: editor.getText(), expanded: editor.getExpandedText(), cursor: editor.getCursor() }).toEqual(before);
      editor.handleInput('U');
      expect({ text: editor.getText(), expanded: editor.getExpandedText(), cursor: editor.getCursor() }).toEqual(after);
    }
  });

  it('leaves draft, cursor and redo unchanged on empty or failed append', () => {
    const editor = makeModalEditor('abc');
    editor.handleInput('0');
    editor.handleInput('x');
    editor.handleInput('u');
    const cursor = editor.getCursor();
    for (const text of ['', '  ', '\x01']) expect(editor.appendNvimPrompt(text)).toBe(false);
    const internal = getEditorInternals(editor);
    internal.historyIndex = 2;
    const cancel = spyOn(internal, 'cancelAutocomplete');
    const push = spyOn(internal.undoStack as NonNullable<typeof internal.undoStack>, 'push');
    const snapshot = spyOn(internal, 'pushUndoSnapshot').mockImplementation(() => {
      throw new Error('failed snapshot');
    });
    expect(editor.appendNvimPrompt('A')).toBe(false);
    expect(cancel).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(internal.historyIndex).toBe(2);
    snapshot.mockRestore();
    cancel.mockRestore();
    push.mockRestore();
    expect(editor.getText()).toBe('abc');
    expect(editor.getCursor()).toEqual(cursor);
    editor.handleInput('U');
    expect(editor.getText()).toBe('bc');
  });

  it('removes the snapshot if autocomplete cancellation fails', () => {
    const editor = makeModalEditor('abc');
    editor.handleInput('0');
    editor.handleInput('x');
    const internal = getEditorInternals(editor);
    internal.historyIndex = 2;
    const cancel = spyOn(internal, 'cancelAutocomplete').mockImplementation(() => {
      throw new Error('failed cancel');
    });
    expect(editor.appendNvimPrompt('A')).toBe(false);
    expect(internal.historyIndex).toBe(2);
    expect(editor.getText()).toBe('bc');
    cancel.mockRestore();
    editor.handleInput('u');
    expect(editor.getText()).toBe('abc');
  });

  for (const draft of ['', 'Review\n']) {
    it('restores a note appended on the active replace line after Backspace', () => {
      const editor = makeModalEditor(draft);
      editor.handleInput('R');
      expect(editor.appendNvimPrompt('note\nmore')).toBe(true);
      editor.handleInput('X');
      expect(editor.getText()).toBe(`${draft}Xote\nmore`);
      editor.handleInput('\x7f');
      expect(editor.getText()).toBe(`${draft}note\nmore`);
    });
  }

  it('invalidates redo after a successful append', () => {
    const editor = makeModalEditor('abc');
    editor.handleInput('0');
    editor.handleInput('x');
    editor.handleInput('u');
    expect(editor.appendNvimPrompt('A')).toBe(true);
    editor.handleInput('U');
    expect(editor.getText()).toBe('abc\nA');
    editor.handleInput('u');
    expect(editor.getText()).toBe('abc');
  });

  it('rolls back a failed change notification without consuming redo', () => {
    const editor = makeModalEditor('abc');
    editor.handleInput('0');
    editor.handleInput('x');
    editor.handleInput('u');
    editor.onChange = () => {
      throw new Error('change failed');
    };
    expect(editor.appendNvimPrompt(firstPaste)).toBe(false);
    expect(editor.getText()).toBe('abc');
    editor.onChange = undefined;
    editor.handleInput('U');
    expect(editor.getText()).toBe('bc');
  });

  it('rejects append during a pending Rex paste without consuming its lock', () => {
    const completePaste = mock();
    const cancelPaste = mock();
    const editor = makeModalEditor('draft', { isPending: () => true, completePaste, cancelPaste } as unknown as RexModeController);
    const cursor = editor.getCursor();
    expect(editor.appendNvimPrompt('A')).toBe(false);
    expect(editor.getText()).toBe('draft');
    expect(editor.getCursor()).toEqual(cursor);
    expect(completePaste).not.toHaveBeenCalled();
    expect(cancelPaste).not.toHaveBeenCalled();
  });
});

describe('paste-aware undo and redo', () => {
  it('selects a paste marker atomically in visual mode', () => {
    const editor = makeEditor();
    paste(editor, firstPaste);
    const marker = editor.getText();
    expect(marker).toContain('[paste #');
    const compass = new EditorCompassController(editor);
    compass.anchor('cursor', { line: 0, col: 0 });
    const range = compass.getAnchoredRange({ line: 0, col: 0 });
    expect(range?.ranges).toEqual([{ line: 0, startCol: 0, endCol: marker.length }]);
    expect(makeController(editor).deleteRange(range)).toBe(true);
    expect(editor.getText()).toBe('');
  });

  it('undoes a large multiline paste completely', () => {
    const editor = makeEditor('before');
    const controller = makeController(editor);
    const beforeCursor = editor.getCursor();
    paste(editor, firstPaste);
    const pastedText = editor.getText();
    const pastedCursor = editor.getCursor();

    expect(pastedText).toContain('[paste #');
    expect(editor.getExpandedText()).toContain(firstPaste);
    expect(controller.undo()).toBe(true);
    expect(editor.getText()).toBe('before');
    expect(editor.getCursor()).toEqual(beforeCursor);
    expect(editor.getExpandedText()).not.toContain(firstPaste);
    expect(controller.redo()).toBe(true);
    expect(editor.getText()).toBe(pastedText);
    expect(editor.getCursor()).toEqual(pastedCursor);
    expect(editor.getExpandedText()).toContain(firstPaste);
  });

  it('keeps two paste states isolated while traversing history', () => {
    const editor = makeEditor('start');
    const controller = makeController(editor);
    paste(editor, firstPaste);
    const firstBuffer = editor.getText();
    paste(editor, secondPaste);
    const bothExpanded = editor.getExpandedText();

    expect(bothExpanded).toContain(firstPaste);
    expect(bothExpanded).toContain(secondPaste);
    expect(controller.undo()).toBe(true);
    expect(editor.getExpandedText()).toContain(firstPaste);
    expect(editor.getExpandedText()).not.toContain(secondPaste);
    expect(controller.undo()).toBe(true);
    expect(editor.getExpandedText()).not.toContain(firstPaste);
    expect(editor.getText()).toBe('start');
    expect(controller.redo()).toBe(true);
    expect(editor.getText()).toBe(firstBuffer);
    expect(editor.getExpandedText()).toContain(firstPaste);
    expect(controller.redo()).toBe(true);
    expect(editor.getExpandedText()).toBe(bothExpanded);
  });

  it('survives repeated paste undo and redo cycles', () => {
    const editor = makeEditor('start');
    const controller = makeController(editor);
    paste(editor, firstPaste);
    const expected = { text: editor.getText(), expanded: editor.getExpandedText(), cursor: editor.getCursor() };

    for (let cycle = 0; cycle < 3; cycle++) {
      expect(controller.undo()).toBe(true);
      expect(editor.getText()).toBe('start');
      expect(controller.redo()).toBe(true);
      expect({ text: editor.getText(), expanded: editor.getExpandedText(), cursor: editor.getCursor() }).toEqual(expected);
    }
  });

  it('makes a paste after undo independent', () => {
    const editor = makeEditor('start');
    const controller = makeController(editor);
    paste(editor, firstPaste);
    expect(controller.undo()).toBe(true);
    paste(editor, secondPaste);
    expect(editor.getExpandedText()).toContain(secondPaste);
    expect(editor.getExpandedText()).not.toContain(firstPaste);
    expect(controller.undo()).toBe(true);
    expect(editor.getText()).toBe('start');
  });

  it('makes a paste after redo independent and preserves both contents', () => {
    const editor = makeEditor('start');
    const controller = makeController(editor);
    paste(editor, firstPaste);
    expect(controller.undo()).toBe(true);
    expect(controller.redo()).toBe(true);
    paste(editor, secondPaste);
    expect(editor.getExpandedText()).toContain(firstPaste);
    expect(editor.getExpandedText()).toContain(secondPaste);
  });

  it('retains plain-text undo redo and invalidates redo after a new edit', () => {
    const editor = makeEditor('abc');
    const controller = makeController(editor);
    const state = getEditorInternals(editor).state;
    if (!state) throw new Error('missing editor state');
    state.cursorCol = 0;
    expect(controller.delete('forward')).toBe(true);
    expect(editor.getText()).toBe('bc');
    expect(controller.undo()).toBe(true);
    expect(editor.getText()).toBe('abc');
    expect(controller.redo()).toBe(true);
    expect(editor.getText()).toBe('bc');
    expect(controller.undo()).toBe(true);
    expect(controller.delete('forward')).toBe(true);
    expect(controller.redo()).toBe(false);
  });
});
