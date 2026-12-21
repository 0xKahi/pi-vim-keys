import type { Theme } from '@earendil-works/pi-coding-agent';
import type { TUI } from '@earendil-works/pi-tui';
import type { VimEngineConfig } from '../engine/types';
import { MiniVimControl } from './mini-vim-control';
import type { MiniVimEditorOptions } from './types';

export type { MiniVimEditorOptions } from './types';

export class MiniVimEditor extends MiniVimControl {
  private readonly showBorder: boolean;
  private readonly showModeLabel: boolean;
  private topHiddenLineCount = 0;

  constructor(tui: TUI, theme: Theme, config: VimEngineConfig, options: MiniVimEditorOptions = {}) {
    super(tui, theme, config, options, 'multi');
    this.showBorder = options.border ?? true;
    this.showModeLabel = options.modeLabel !== 'none';
    if (options.paddingX !== undefined) this.setPaddingX(options.paddingX);
  }

  override render(width: number): string[] {
    this.topHiddenLineCount = 0;
    const lines = super.render(width);
    if (lines.length === 0) return lines;
    this.engine.hardwareCursor.stripFakeCursor(lines);

    // Keep a recognizable border for the visual overlay even when Pi's scroll
    // indicator or our mode label takes up the full width of the bottom row.
    const bottom = lines.length - 1;
    const border = lines[bottom] ?? '';
    lines[bottom] = '─';
    this.engine.renderVisualHighlight(lines, width, this.topHiddenLineCount, this.showBorder);
    if (!this.showBorder) return lines.slice(1, bottom);
    lines[bottom] = this.showModeLabel ? this.engine.renderModeOnBorder(border, width) : border;
    return lines;
  }

  protected override renderTopBorder(width: number, hiddenLineCount: number): string {
    this.topHiddenLineCount = hiddenLineCount;
    return super.renderTopBorder(width, hiddenLineCount);
  }
}
