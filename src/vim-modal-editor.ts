import { CustomEditor, type KeybindingsManager, type Theme } from '@earendil-works/pi-coding-agent';
import { type EditorTheme, getKeybindings, matchesKey, type TUI } from '@earendil-works/pi-tui';
import type { ConfigLoader } from './config-loader';
import { DEFAULT_KEY_TIMEOUT, DEFAULT_LEADER_KEY } from './constants';
import { AltScreenController } from './editor/alt-screen-controller';
import { VimEngine } from './engine/vim-engine';
import { KeySequencer } from './key-sequencer';
import { MultiCharKeySequence } from './key-sequencer/strategies/multi-char-sequence';
import { TimeBasedKeySequence } from './key-sequencer/strategies/time-based-sequence';
import type { RexModeController } from './rex-mode/rex-mode-controller';
import { AppKeybindingSchema, CommandKeybindSchema, VimKeysEditorKeybindSchema } from './schemas/keybind.schema';
import type { VimMode } from './types';
import { logKeyInput } from './utils/debug-input.util';
import { formatModeLabel } from './utils/vim-mode.util';

const DEBUG_INPUT = false;

type VimModalEditorOpts = {
  config: ConfigLoader;
  getTheme: () => Theme;
  emitEvent: (channel: string, data: unknown) => void;
  runCommand: (target: string) => void;
  rexMode?: RexModeController;
};

export class VimModalEditor extends CustomEditor {
  readonly config: ConfigLoader;
  private readonly engine: VimEngine;
  private readonly emitEvent: (channel: string, data: unknown) => void;
  private readonly runCommand: (target: string) => void;
  private readonly altScreen: AltScreenController;
  private altScreenSequence = this.createAltScreenSequence();
  private readonly rexMode?: RexModeController;
  // Reset before each super.render, captured by Pi's top-border hook, then passed to the selection overlay.
  private topHiddenLineCount = 0;

  kb: KeybindingsManager;

  constructor(tui: TUI, theme: EditorTheme, keybindings: KeybindingsManager, opts: VimModalEditorOpts) {
    super(tui, theme, keybindings);
    this.kb = keybindings;
    this.config = opts.config;
    this.emitEvent = opts.emitEvent;
    this.runCommand = opts.runCommand;
    this.rexMode = opts.rexMode;
    this.altScreen = new AltScreenController(tui);
    this.engine = new VimEngine({
      editor: this,
      tui,
      fallback: data => super.handleInput(data),
      // Pi's base editor also checks the submit binding, so remapped keys must reach it intact.
      submit: data => super.handleInput(matchesKey(data, 'enter') && getKeybindings().matches('\r', 'tui.input.submit') ? '\r' : data),
      lineMode: 'multi',
      config: this.config,
      onAction: (key, { leader }) => this.handleActionCommands(key, leader),
      leaderSequences: this.config.leaderKeyAppKeySequences,
      getSelectionStyle: text => opts.getTheme().bg('selectedBg', text),
      isFocused: () => this.focused,
      notifyChange: text => this.onChange?.(text),
      requestRender: () => tui.requestRender(),
      isHardwareCursorEnabled: () => tui.getShowHardwareCursor(),
    });

    this.engine.installFocusHandoff();
  }

  get modeLabel(): string {
    if (this.engine.getMode() === 'altScreen') {
      return formatModeLabel('altScreen', this.altScreenSequence.pendingKey ?? undefined);
    }
    return this.engine.modeLabel;
  }

  private setMode(mode: VimMode): void {
    const previous = this.engine.getMode();
    if (previous !== mode && (previous === 'altScreen' || mode === 'altScreen')) {
      this.altScreenSequence = this.createAltScreenSequence();
    }
    this.engine.setMode(mode);
  }

  cleanup(): void {
    this.engine.hardwareCursor.restore();
  }

  override render(width: number): string[] {
    this.topHiddenLineCount = 0;
    const lines = super.render(width);
    this.engine.hardwareCursor.stripFakeCursor(lines);
    this.engine.renderVisualHighlight(lines, width, this.topHiddenLineCount);
    return lines;
  }

  // Pi computes scrolling while rendering this border; capture its hidden rows for the overlay.
  protected override renderTopBorder(width: number, hiddenLineCount: number): string {
    this.topHiddenLineCount = hiddenLineCount;
    return super.renderTopBorder(width, hiddenLineCount);
  }

  // Keep Pi's border rendering intact, then add the modal mode/pending-key label.
  protected override renderBottomBorder(width: number, hiddenLineCount: number): string {
    return this.engine.renderModeOnBorder(super.renderBottomBorder(width, hiddenLineCount), width, this.modeLabel);
  }

  override handleInput(data: string): void {
    if (DEBUG_INPUT) logKeyInput(data, `cursor=${JSON.stringify(this.getCursor())}`);

    if (this.engine.getMode() === 'normal' && this.rexMode?.isPending()) {
      if (data.startsWith('\x1b[200~')) {
        this.rexMode.completePaste();
        super.handleInput(data);
        const { line, col } = this.getCursor();
        const length = this.getLines()[line]?.length ?? 0;
        if (length > 0 && col >= length) this.engine.moveCursorLeft();
      } else if (matchesKey(data, 'escape')) {
        this.rexMode.cancelPaste();
      }
      return;
    }

    const mode = this.engine.getMode();
    if (mode === 'altScreen') this.handleAltScreenMode(data);
    else if (!this.engine.handleInput(data) && mode === 'insert') {
      // A non-remap Escape still belongs to Pi's interrupt handling.
      super.handleInput(data);
    }
  }

  private enterAltScreen(): void {
    if (this.altScreen.isAvailable()) this.setMode('altScreen');
  }

  private handleAltScreenMode(data: string): void {
    if (!this.altScreen.isAvailable()) {
      this.setMode('normal');
      this.engine.handleInput(data);
      return;
    }

    const { result, matched } = this.altScreenSequence.match(data);
    if (result === 'pending') {
      this.tui.requestRender();
      return;
    }
    if (result === 'completed' && matched) {
      if (matched.leader === 'g' && matched.seqKey === 'g') this.altScreen.scrollToTop();
      if (matched.leader === DEFAULT_LEADER_KEY && matched.seqKey === '/') this.altScreen.openSearch();
      return;
    }

    if (matchesKey(data, 'escape')) {
      this.setMode('normal');
      return;
    }
    if (matchesKey(data, 'ctrl+d')) {
      this.altScreen.scrollHalfPage(1);
      return;
    }
    if (matchesKey(data, 'ctrl+u')) {
      this.altScreen.scrollHalfPage(-1);
      return;
    }
    switch (data) {
      case 'j':
        this.altScreen.scrollLines(1);
        break;
      case 'k':
        this.altScreen.scrollLines(-1);
        break;
      case 'G':
        this.altScreen.scrollToBottom();
        break;
      case 'i':
        this.setMode('insert');
        break;
    }
  }

  private handleActionCommands(data: string, leaderKey: boolean): boolean {
    const bind = this.config.getActionKeybindingForKey({ key: data, leaderKey });
    if (!bind) return false;

    const editorBinding = VimKeysEditorKeybindSchema.safeParse(bind);
    if (editorBinding.success) {
      if (editorBinding.data === 'pi.vimKeys.altScreenMode') this.enterAltScreen();
      else if (editorBinding.data === 'pi.vimKeys.toggleRexMode') this.rexMode?.toggle();
      else if (editorBinding.data === 'pi.vimKeys.rexPaste') {
        if (this.rexMode?.isEnabled()) this.rexMode.requestPaste();
        else this.onPasteImage?.();
      }
      return true;
    }

    const commandBinding = CommandKeybindSchema.safeParse(bind);
    if (commandBinding.success) {
      this.runCommand(commandBinding.data);
      return true;
    }

    const { success, data: parsed } = AppKeybindingSchema.safeParse(bind);
    if (success && data) {
      if (parsed === 'app.interrupt') this.onEscape?.();
      else if (parsed === 'app.exit') this.onCtrlD?.();
      else if (parsed === 'app.clipboard.pasteImage') this.onPasteImage?.();
      else this.actionHandlers.get(parsed)?.();
      return true;
    }
    this.emitEvent(bind, '');
    return true;
  }

  private createAltScreenSequence(): KeySequencer {
    const sequence = new KeySequencer();
    sequence.register(new MultiCharKeySequence({ leader: 'g', sequences: ['g'] }));
    sequence.register(new TimeBasedKeySequence({ leader: DEFAULT_LEADER_KEY, sequences: ['/'], timeout: DEFAULT_KEY_TIMEOUT }));
    return sequence;
  }
}
