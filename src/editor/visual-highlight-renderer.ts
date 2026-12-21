import { CURSOR_MARKER, type Editor, visibleWidth } from '@earendil-works/pi-tui';
import { crayon } from '../utils/crayon.util';
import { wordWrapLine } from '../utils/editor/word-wrap.util';
import type { EditorAnchoredRange, EditorRange } from './editor-compass-controller';
import { clamp, firstGrapheme, segmentGraphemes } from './editor-helpers';
import { cellOffset, type HitTest } from './mouse-controller';
import { type EditorHostServices, type EditorInternals, getEditorInternals } from './types';

type HighlightStyle = (text: string) => string;

type RenderVisualHighlightOptions = {
  lines: string[];
  width: number;
  range: EditorAnchoredRange | undefined;
  style: HighlightStyle;
  // Captured by VimModalEditor from Pi's renderTopBorder hook for this render.
  scrollOffset: number;
  border?: boolean;
};

type LayoutLine = {
  logicalLine: number;
  startCol: number;
  endCol: number;
  text: string;
  hasCursor: boolean;
  cursorPos?: number;
};

type EditorLayout = {
  contentWidth: number;
  layoutWidth: number;
  paddingX: number;
};

type RenderEditorTextLineOptions = {
  layout: EditorLayout;
  layoutLine: LayoutLine;
  range: EditorAnchoredRange;
  style: HighlightStyle;
};

type RenderHighlightedTextOptions = {
  layoutLine: LayoutLine;
  range: EditorAnchoredRange;
  style: HighlightStyle;
  cursorPos: number | undefined;
  marker: string;
  useHardwareCursor: boolean;
};

/**
 * Maps between buffer positions and visible cells for selection styling and
 * mouse hits. Both use Pi's last wrap width, visible row count and scroll offset.
 * Styling mutates only text rows, leaving borders and autocomplete to Pi.
 */
export class VisualHighlightRenderer {
  /**
   * Pi's Editor does not currently expose all render state we need. Keep the
   * unsafe view contained here instead of spreading casts through modal-editor.
   */
  private readonly editorInternals: EditorInternals;

  constructor(
    private readonly editor: Editor,
    private readonly host: EditorHostServices,
  ) {
    this.editorInternals = getEditorInternals(editor);
  }

  /** Always return a hit test, even without a visual range. Wrap rows lazily and share them with the overlay. */
  render({ lines, width, range, style, scrollOffset, border = true }: RenderVisualHighlightOptions): HitTest {
    const layout = this.getEditorLayout(width);
    const visibleRowCount = this.editorInternals.renderedVisibleLineCount ?? this.getVisibleTextRowCount(lines);
    const boundedScrollOffset = Math.max(0, Math.floor(scrollOffset));
    // Avoid a second wrapping pass on keyboard-only, non-visual renders.
    let rows: LayoutLine[] | undefined;
    const visibleRows = () => (rows ??= this.buildLayoutLines(layout.layoutWidth, boundedScrollOffset, visibleRowCount));
    const hitTest: HitTest = (x, y, captured) => {
      const row = y - Number(border);
      const column = x - layout.paddingX;
      if (!captured && (row < 0 || row >= visibleRowCount || column < 0 || column >= layout.contentWidth)) return;
      const currentRows = visibleRows();
      const line = currentRows[captured ? clamp(row, 0, currentRows.length - 1) : row];
      if (!line) return;
      const final = line.endCol === this.editor.getLines()[line.logicalLine]?.length;
      const offset = cellOffset(this.editor, line.text, Math.max(0, column), final);
      return { line: line.logicalLine, col: line.startCol + offset };
    };
    if (!range) return hitTest;

    for (const [index, layoutLine] of visibleRows().entries()) {
      const renderedLineIndex = index + 1; // index 0 is the editor's top border
      if (renderedLineIndex >= lines.length) break;

      lines[renderedLineIndex] = this.renderEditorTextLine({
        layout,
        layoutLine,
        range,
        style,
      });
    }
    return hitTest;
  }

  private getEditorLayout(width: number): EditorLayout {
    const maxPadding = Math.max(0, Math.floor((width - 1) / 2));
    const paddingX = Math.min(this.editor.getPaddingX(), maxPadding);
    const contentWidth = Math.max(1, width - paddingX * 2);
    const layoutWidth = this.getLayoutWidth(contentWidth, paddingX);

    return { contentWidth, layoutWidth, paddingX };
  }

  /**
   * Reuse the explicit per-render scroll offset supplied by the modal adapter; Pi's
   * private scroll position is intentionally not read here.
   *
   * Pi's Editor records the wrap width it last rendered with (`lastWidth`).
   * Because `super.render()` runs before this overlay, that value is current,
   * so we reuse it instead of re-deriving Pi's "reserve one column for the
   * cursor when unpadded" rule. We only fall back to the computation when the
   * editor has not rendered at this width yet.
   */
  private getLayoutWidth(contentWidth: number, paddingX: number): number {
    const editorLayoutWidth = this.editorInternals.lastWidth;
    if (typeof editorLayoutWidth === 'number' && editorLayoutWidth > 0) {
      return editorLayoutWidth;
    }

    return Math.max(1, contentWidth - (paddingX ? 0 : 1));
  }

  /**
   * Pi owns wrapping and scrolling, so the number of text rows it actually drew
   * is the source of truth for how many overlay rows to emit. Those rows live
   * between the top border (row 0) and the bottom border, which lets us avoid
   * copying Pi's `maxVisibleLines` viewport formula. The border format is
   * already a load-bearing assumption elsewhere (mode label rendering).
   */
  private getVisibleTextRowCount(lines: string[]): number {
    for (let index = lines.length - 1; index >= 1; index--) {
      const line = lines[index];
      if (line === undefined) continue;
      if (crayon.stripAnsi(line).startsWith('─')) return index - 1;
    }

    return Math.max(0, lines.length - 1);
  }

  private buildLayoutLines(contentWidth: number, boundedScrollOffset: number, visibleRowCount: number): LayoutLine[] {
    if (visibleRowCount <= 0) return [];
    const editorLines = this.editor.getLines();
    const lines = editorLines.length > 0 ? editorLines : [''];
    const cursor = this.editor.getCursor();

    const layoutLines: LayoutLine[] = [];
    let row = 0;

    for (let logicalLine = 0; logicalLine < lines.length && layoutLines.length < visibleRowCount; logicalLine++) {
      const lineText = lines[logicalLine] ?? '';
      const isCurrentLine = logicalLine === cursor.line;

      if (visibleWidth(lineText) <= contentWidth) {
        if (row++ < boundedScrollOffset) continue;
        layoutLines.push({
          logicalLine,
          startCol: 0,
          endCol: lineText.length,
          text: lineText,
          hasCursor: isCurrentLine,
          cursorPos: isCurrentLine ? cursor.col : undefined,
        });
        continue;
      }

      const chunks = wordWrapLine(lineText, contentWidth, [...segmentGraphemes(this.editor, lineText)]);

      for (let chunkIndex = 0; chunkIndex < chunks.length && layoutLines.length < visibleRowCount; chunkIndex++) {
        const chunk = chunks[chunkIndex];
        if (!chunk) continue;
        if (row++ < boundedScrollOffset) continue;

        const isLastChunk = chunkIndex === chunks.length - 1;
        const cursorPos = cursor.col;
        let hasCursor = false;
        let adjustedCursorPos = 0;

        if (isCurrentLine) {
          if (isLastChunk) {
            hasCursor = cursorPos >= chunk.startIndex;
            adjustedCursorPos = cursorPos - chunk.startIndex;
          } else {
            hasCursor = cursorPos >= chunk.startIndex && cursorPos < chunk.endIndex;
            if (hasCursor) {
              adjustedCursorPos = Math.min(cursorPos - chunk.startIndex, chunk.text.length);
            }
          }
        }

        layoutLines.push({
          logicalLine,
          startCol: chunk.startIndex,
          endCol: chunk.endIndex,
          text: chunk.text,
          hasCursor,
          cursorPos: hasCursor ? adjustedCursorPos : undefined,
        });
      }
    }

    // Preserve clamping to the final row when the requested offset exceeds the buffer.
    if (layoutLines.length === 0 && row > 0) return this.buildLayoutLines(contentWidth, row - 1, visibleRowCount);
    return layoutLines;
  }

  private renderEditorTextLine({ layout, layoutLine, range, style }: RenderEditorTextLineOptions): string {
    const leftPadding = ' '.repeat(layout.paddingX);
    const rightPadding = leftPadding;
    const emitCursorMarker = this.isFocused() && !this.editor.isShowingAutocomplete();
    const marker = emitCursorMarker ? CURSOR_MARKER : '';
    const useHardwareCursor = this.usesHardwareCursor();
    const cursorPos = layoutLine.hasCursor ? layoutLine.cursorPos : undefined;
    const cursorAtEnd = cursorPos !== undefined && cursorPos >= layoutLine.text.length;
    let lineVisibleWidth = visibleWidth(layoutLine.text);
    let cursorInPadding = false;

    let displayText = this.renderHighlightedText({
      layoutLine,
      range,
      style,
      cursorPos: cursorAtEnd ? undefined : cursorPos,
      marker,
      useHardwareCursor,
    });

    if (cursorAtEnd) {
      const cursorSpace = useHardwareCursor ? `${marker} ` : `${marker}\x1b[7m \x1b[0m`;

      displayText += cursorSpace;
      lineVisibleWidth++;

      if (lineVisibleWidth > layout.contentWidth && layout.paddingX > 0) {
        cursorInPadding = true;
      }
    }

    const padding = ' '.repeat(Math.max(0, layout.contentWidth - lineVisibleWidth));
    const lineRightPadding = cursorInPadding ? rightPadding.slice(1) : rightPadding;

    return `${leftPadding}${displayText}${padding}${lineRightPadding}`;
  }

  private renderHighlightedText({ layoutLine, range, style, cursorPos, marker, useHardwareCursor }: RenderHighlightedTextOptions): string {
    if (cursorPos === undefined) {
      return this.renderHighlightedSlice(layoutLine, 0, layoutLine.text.length, range, style);
    }

    const before = this.renderHighlightedSlice(layoutLine, 0, cursorPos, range, style);
    const afterCursor = layoutLine.text.slice(cursorPos);
    const cursorGrapheme = firstGrapheme(this.editor, afterCursor);
    const cursorEnd = cursorPos + cursorGrapheme.length;
    const cursor = useHardwareCursor
      ? `${marker}${this.renderHighlightedSlice(layoutLine, cursorPos, cursorEnd, range, style)}`
      : `${marker}\x1b[7m${cursorGrapheme}\x1b[0m`;
    const after = this.renderHighlightedSlice(layoutLine, cursorEnd, layoutLine.text.length, range, style);

    return `${before}${cursor}${after}`;
  }

  private renderHighlightedSlice(
    layoutLine: LayoutLine,
    localStart: number,
    localEnd: number,
    range: EditorAnchoredRange,
    style: HighlightStyle,
  ): string {
    if (localStart >= localEnd) return '';

    const intervals = this.getSelectedLocalIntervals(layoutLine, localStart, localEnd, range.ranges);
    if (intervals.length === 0) return layoutLine.text.slice(localStart, localEnd);

    let result = '';
    let cursor = localStart;

    for (const interval of intervals) {
      if (interval.start > cursor) {
        result += layoutLine.text.slice(cursor, interval.start);
      }

      result += style(layoutLine.text.slice(interval.start, interval.end));
      cursor = interval.end;
    }

    if (cursor < localEnd) {
      result += layoutLine.text.slice(cursor, localEnd);
    }

    return result;
  }

  private getSelectedLocalIntervals(
    layoutLine: LayoutLine,
    localStart: number,
    localEnd: number,
    ranges: EditorRange[],
  ): Array<{ start: number; end: number }> {
    const firstLine = ranges[0]?.line;
    if (firstLine === undefined) return [];
    const candidate = ranges[layoutLine.logicalLine - firstLine];
    if (candidate?.line !== layoutLine.logicalLine) return [];

    const start = Math.max(localStart, candidate.startCol - layoutLine.startCol);
    const end = Math.min(localEnd, candidate.endCol - layoutLine.startCol);
    return start < end ? [{ start, end }] : [];
  }

  private isFocused(): boolean {
    return this.host.isFocused();
  }

  private usesHardwareCursor(): boolean {
    return this.host.isHardwareCursorEnabled();
  }
}
