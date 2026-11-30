import type { Theme } from '@earendil-works/pi-coding-agent';
import { Editor, getKeybindings, type TUI } from '@earendil-works/pi-tui';
import { getEditorInternals } from '../editor/types';
import type { LineMode, VimEngineConfig } from '../engine/types';
import { VimEngine } from '../engine/vim-engine';
import type { VimMode } from '../types';
import { getSelectionStyle, toEditorTheme } from './mini-theme';
import type { CommonOptions } from './types';

export abstract class MiniVimControl extends Editor {
  protected readonly engine: VimEngine;
  private readonly trimOnSubmit: boolean;
  private readonly clearOnSubmit: boolean;

  constructor(tui: TUI, theme: Theme, config: VimEngineConfig, options: CommonOptions, lineMode: LineMode) {
    super(tui, toEditorTheme(theme));

    this.trimOnSubmit = options.submit?.trim ?? false;
    this.clearOnSubmit = options.submit?.clear ?? false;
    // Disable Editor's built-in submit, including its backslash/Enter workaround.
    this.disableSubmit = true;

    let onModeChange: ((mode: VimMode) => void) | undefined;

    this.engine = new VimEngine({
      editor: this,
      tui,
      fallback: data => this.handleEditorInput(data),
      submit: () => this.submitText(),
      lineMode,
      config,
      onModeChange: mode => onModeChange?.(mode),
      getSelectionStyle: text => getSelectionStyle(theme, text),
      isFocused: () => this.focused,
      notifyChange: text => this.onChange?.(text),
      requestRender: () => tui.requestRender(),
      isHardwareCursorEnabled: () => tui.getShowHardwareCursor(),
    });

    this.engine.installFocusHandoff();

    if (options.initialText !== undefined) super.setText(options.initialText);
    if (options.cursor === 'start') {
      const { state } = getEditorInternals(this);
      if (state) {
        state.cursorLine = 0;
        state.cursorCol = 0;
      }
    }
    this.onChange = options.onChange;
    this.onSubmit = options.onSubmit;
    if (options.initialMode === 'insert') this.setMode('insert');
    onModeChange = options.onModeChange;
  }

  override handleInput(data: string): boolean {
    const mode = this.getMode();
    const kb = getKeybindings();
    // Like pi-tui's Editor, the newline binding wins in insert mode: raw LF can match both Ctrl+J and Enter.
    const isInsertNewLine = mode === 'insert' && kb.matches(data, 'tui.input.newLine');
    if ((mode === 'normal' || mode === 'insert') && !isInsertNewLine && kb.matches(data, 'tui.input.submit')) {
      this.submitText();
      return true;
    }
    return this.engine.handleInput(data);
  }

  handleEscape(): boolean {
    return this.handleInput('\x1b');
  }

  getMode(): VimMode {
    return this.engine.getMode();
  }

  setMode(mode: 'normal' | 'insert'): boolean {
    return this.engine.setMode(mode);
  }

  get modeLabel(): string {
    return this.engine.modeLabel;
  }

  dispose(): void {
    this.engine.hardwareCursor.restore();
  }

  protected handleEditorInput(data: string): void {
    super.handleInput(data);
  }

  private submitText(): void {
    const text = this.getExpandedText();
    if (this.clearOnSubmit) this.setText('');
    this.onSubmit?.(this.trimOnSubmit ? text.trim() : text);
  }
}
