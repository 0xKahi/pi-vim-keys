import type { Theme } from '@earendil-works/pi-coding-agent';
import { CURSOR_MARKER, renderFakeCursor, sliceByColumn, type TUI, truncateToWidth, visibleWidth } from '@earendil-works/pi-tui';
import type { EditorRange } from '../editor/editor-compass-controller';
import { cellOffset } from '../editor/mouse-controller';
import { getEditorInternals } from '../editor/types';
import type { VimEngineConfig } from '../engine/types';
import type { VimMode } from '../types';
import { crayon } from '../utils/crayon.util';
import { getSelectionStyle } from './mini-theme';
import { MiniVimControl } from './mini-vim-control';
import type { MiniVimInputOptions, MiniVimModePrefixLabels } from './types';

export type { MiniVimInputOptions } from './types';

const PASTE_START = '\x1b[200~';
const PASTE_END = '\x1b[201~';
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const DEFAULT_MODE_PREFIX: Required<MiniVimModePrefixLabels> = { normal: 'N', insert: 'I', visual: 'V', visualLine: 'L', replace: 'R' };

function singleLine(text: string): string {
  return text.replace(/\r\n|\r|\n/g, ' ');
}

function singleLinePaste(text: string): string {
  // pi-tui decodes Ctrl+J/Ctrl+M CSI-u sequences inside pastes into line breaks.
  // biome-ignore lint/suspicious/noControlCharactersInRegex: the sequence starts with a literal Escape.
  return singleLine(text.replace(/\x1b\[0*(74|77|106|109);5u/g, (_, code) => (Number(code) % 32 === 10 ? '\n' : '\r')));
}

export class MiniVimInput extends MiniVimControl {
  private readonly placeholder: string;
  private readonly modePrefix: Required<MiniVimModePrefixLabels> | undefined;
  private readonly renderedModePrefixes = new Map<VimMode, string>();
  private pendingPaste: string | undefined;

  constructor(
    tui: TUI,
    private readonly piTheme: Theme,
    private readonly vimConfig: VimEngineConfig,
    options: MiniVimInputOptions = {},
  ) {
    super(
      tui,
      piTheme,
      vimConfig,
      {
        ...options,
        ...(options.initialText !== undefined && { initialText: singleLine(options.initialText) }),
      },
      'single',
    );
    this.placeholder = singleLine(options.placeholder ?? '');
    const { modePrefix } = options;
    this.modePrefix = modePrefix ? { ...DEFAULT_MODE_PREFIX, ...(modePrefix === true ? {} : modePrefix) } : undefined;
  }

  getValue(): string {
    return this.getText();
  }

  setValue(value: string): void {
    this.pendingPaste = undefined;
    const { col } = this.getCursor();
    const onChange = this.onChange;
    this.onChange = undefined;
    try {
      this.setText(value);
      const { state } = getEditorInternals(this);
      if (state) state.cursorCol = Math.min(col, this.getValue().length);
    } finally {
      this.onChange = onChange;
    }
  }

  override dispose(): void {
    this.pendingPaste = undefined;
    super.dispose();
  }

  override setText(text: string): void {
    super.setText(singleLine(text));
  }

  override insertTextAtCursor(text: string): void {
    super.insertTextAtCursor(singleLine(text));
  }

  override handleInput(data: string): boolean {
    if (this.pendingPaste === undefined) {
      if (this.getMode() !== 'insert' || !data.startsWith(PASTE_START)) {
        return super.handleInput(data);
      }
      this.pendingPaste = '';
      data = data.slice(PASTE_START.length);
    }

    // Keep paste chunks away from submit/remap checks, and normalize CRLF even
    // when its two bytes (or the closing delimiter) arrive in different chunks.
    const prevLen = this.pendingPaste.length;
    this.pendingPaste += data;
    const end = this.pendingPaste.indexOf(PASTE_END, Math.max(0, prevLen - PASTE_END.length));
    if (end === -1) return true;

    const content = singleLinePaste(this.pendingPaste.slice(0, end));
    const remaining = this.pendingPaste.slice(end + PASTE_END.length);
    this.pendingPaste = undefined;
    const handled = super.handleInput(PASTE_START + content + PASTE_END);
    if (remaining) return this.handleInput(remaining) || handled;
    return handled;
  }

  protected override handleEditorInput(data: string): void {
    if (!data.startsWith(PASTE_START)) {
      // Editor also accepts legacy newline sequences independently of keybindings.
      if (data.includes('\n') || data.includes('\r') || data === '\x1b[13;2~') return;
    }
    super.handleEditorInput(data);
  }

  override render(width: number): string[] {
    width = Math.max(1, width);
    const prefix = this.renderModePrefix();
    const prefixWidth = visibleWidth(prefix);
    // Drop the prefix rather than the caret when there is no room for both.
    if (prefixWidth === 0 || width <= prefixWidth) return [this.renderValue(width)];
    return [prefix + this.renderValue(width - prefixWidth, prefixWidth)];
  }

  private renderModePrefix(): string {
    if (!this.modePrefix) return '';
    const mode = this.getMode();
    const cached = this.renderedModePrefixes.get(mode);
    if (cached !== undefined) return cached;
    const letter = singleLine(mode === 'altScreen' ? '' : this.modePrefix[mode]);
    const prefix = letter ? `${crayon.colorize(letter, { fg: this.vimConfig.getModeColors(mode) })} ` : '';
    this.renderedModePrefixes.set(mode, prefix);
    return prefix;
  }

  private renderValue(width: number, prefixWidth = 0): string {
    this.engine.mouse.hitTest = undefined;
    const value = this.getValue();
    if (!value && this.placeholder) {
      const text = truncateToWidth(this.placeholder, width, '');
      const first = graphemes.segment(text).containing(0)?.segment ?? '';
      const caret = this.piTheme.fg('dim', first || ' ');
      const tail = this.piTheme.fg('dim', text.slice(first.length));
      return this.pad(this.renderCaret(caret) + tail, width);
    }

    const col = this.getCursor().col;
    const grapheme = graphemes.segment(value).containing(col);
    const cursor = grapheme?.index ?? value.length;
    const current = grapheme?.segment ?? '';
    const before = value.slice(0, cursor);
    const caretCol = visibleWidth(before);
    const currentWidth = visibleWidth(current);
    const canShowCurrent = currentWidth > 0 && currentWidth <= width;
    const displayCaret = canShowCurrent ? current : ' ';
    const caretWidth = canShowCurrent ? currentWidth : 1;
    const endCol = visibleWidth(value) + (current ? 0 : caretWidth);
    const startCol = Math.min(Math.max(0, caretCol - Math.floor(width / 2)), Math.max(0, endCol - width));
    const leftBudget = Math.min(width - caretWidth, caretCol - startCol);
    const left = sliceByColumn(before, caretCol - leftBudget, leftBudget, true);
    const rightStart = cursor + current.length;
    const right = truncateToWidth(value.slice(rightStart), width - caretWidth - visibleWidth(left), '');
    const start = cursor - left.length;
    const visible = left + current + right;
    this.engine.mouse.hitTest = (x, y, captured) => {
      if (!captured && (y !== 0 || x < prefixWidth || x >= prefixWidth + width)) return;
      const offset = cellOffset(this, visible, Math.max(0, x - prefixWidth), start + visible.length === value.length);
      return { line: 0, col: start + offset };
    };
    const selected = this.engine.getVisualSelectionRange()?.ranges[0];
    const row =
      this.styleSelection(left, start, selected) +
      this.renderCaret(this.styleSelection(displayCaret, cursor, selected)) +
      this.styleSelection(right, rightStart, selected);
    return this.pad(row, width);
  }

  private styleSelection(text: string, offset: number, range?: EditorRange): string {
    if (!range) return text;
    const start = Math.max(0, range.startCol - offset);
    const end = Math.min(text.length, range.endCol - offset);
    if (start >= end) return text;
    return text.slice(0, start) + getSelectionStyle(this.piTheme, text.slice(start, end)) + text.slice(end);
  }

  private renderCaret(text: string): string {
    if (!this.focused) return text;
    return CURSOR_MARKER + (this.tui.getShowHardwareCursor() ? text : renderFakeCursor(text));
  }

  private pad(text: string, width: number): string {
    return text + ' '.repeat(Math.max(0, width - visibleWidth(text)));
  }
}
