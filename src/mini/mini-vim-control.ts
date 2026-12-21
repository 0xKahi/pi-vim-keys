import type { Theme } from '@earendil-works/pi-coding-agent';
import { Editor, getKeybindings, type KeyId, matchesKey, type TUI, type TuiMouseEvent, type TuiMouseEventResult } from '@earendil-works/pi-tui';
import { getEditorInternals } from '../editor/types';
import type { LineMode, VimEngineConfig } from '../engine/types';
import { VimEngine } from '../engine/vim-engine';
import type { PendingKey } from '../key-sequencer';
import type { VimMode } from '../types';
import { partitionVimKeybinds } from '../utils/partition-keybinds';
import { getSelectionStyle, toEditorTheme } from './mini-theme';
import type { CommonOptions, MiniVimKeybindHandler } from './types';

export abstract class MiniVimControl extends Editor {
  protected readonly engine: VimEngine;
  private readonly mouseEnabled: boolean;
  private readonly trimOnSubmit: boolean;
  private readonly clearOnSubmit: boolean;
  private readonly leaderKeybinds: Map<string, MiniVimKeybindHandler>;
  private readonly directKeybinds: Map<string, MiniVimKeybindHandler>;

  constructor(
    tui: TUI,
    theme: Theme,
    config: VimEngineConfig,
    options: CommonOptions,
    private readonly lineMode: LineMode,
  ) {
    super(tui, toEditorTheme(theme));

    this.mouseEnabled = config.mouse ?? true;
    this.trimOnSubmit = options.submit?.trim ?? false;
    this.clearOnSubmit = options.submit?.clear ?? false;
    // Disable Editor's built-in submit, including its backslash/Enter workaround.
    this.disableSubmit = true;

    const partitioned = options.keybinds ? partitionVimKeybinds(options.keybinds, { validate: true }) : undefined;
    this.leaderKeybinds = partitioned?.leaderMap ?? new Map();
    this.directKeybinds = partitioned?.directMap ?? new Map();

    let onModeChange: ((mode: VimMode) => void) | undefined;

    this.engine = new VimEngine({
      editor: this,
      tui,
      fallback: data => this.handleEditorInput(data),
      submit: () => this.submitText(),
      lineMode,
      config,
      leaderSequences: partitioned?.leaderSequences,
      onAction: this.leaderKeybinds.size > 0 || this.directKeybinds.size > 0 ? (key, opts) => this.handleCustomKeybind(key, opts) : undefined,
      interceptNormalSequence: options.interceptNormalSequence,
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

  override handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    if (this.mouseEnabled) {
      const result = this.engine.mouse.handle(event);
      if (result) return result;
    }
    return super.handleMouse(event);
  }

  override setText(text: string): void {
    this.engine.mouse.reset();
    super.setText(text);
  }

  override handleInput(data: string): boolean {
    const mode = this.getMode();
    if (mode === 'normal' && this.engine.getPendingKey() === null) {
      const handler = this.findDirectKeybind(data);
      if (handler) return handler() !== false;
    }
    const kb = getKeybindings();
    // Like pi-tui's Editor, the newline binding wins in insert mode: raw LF can match both Ctrl+J and Enter.
    const isNewLine = kb.matches(data, 'tui.input.newLine');
    if (this.lineMode === 'single' && isNewLine) return true;
    const isInsertNewLine = mode === 'insert' && isNewLine;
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

  getPendingKey(): PendingKey | null {
    return this.engine.getPendingKey();
  }

  setMode(mode: 'normal' | 'insert'): boolean {
    return this.engine.setMode(mode);
  }

  get modeLabel(): string {
    return this.engine.modeLabel;
  }

  dispose(): void {
    this.engine.mouse.reset();
    this.engine.uninstallFocusHandoff();
    this.engine.hardwareCursor.restore();
  }

  protected handleEditorInput(data: string): void {
    super.handleInput(data);
  }

  protected findDirectKeybind(data: string): MiniVimKeybindHandler | undefined {
    for (const [keybind, handler] of this.directKeybinds) {
      if (matchesKey(data, keybind as KeyId)) return handler;
    }
    return undefined;
  }

  private handleCustomKeybind(key: string, opts: { leader: boolean; raw?: string }): boolean {
    if (opts.leader) {
      const handler = this.leaderKeybinds.get(key);
      if (!handler) return false;
      return handler() !== false;
    }
    if (opts.raw !== undefined) {
      const handler = this.findDirectKeybind(opts.raw);
      return handler ? handler() !== false : false;
    }
    const handler = this.directKeybinds.get(key);
    if (!handler) return false;
    return handler() !== false;
  }

  private submitText(): void {
    this.engine.resetPendingSequences();
    const text = this.getExpandedText();
    if (this.clearOnSubmit) this.setText('');
    this.onSubmit?.(this.trimOnSubmit ? text.trim() : text);
  }
}
