import { describe, expect, it, spyOn } from 'bun:test';
import { Editor, type EditorTheme, TuiMainScreen, visibleWidth } from '@earendil-works/pi-tui';
import type { EditorAnchoredRange } from '../src/editor/editor-compass-controller';
import { getEditorInternals } from '../src/editor/types';
import { VisualHighlightRenderer } from '../src/editor/visual-highlight-renderer';
import { crayon } from '../src/utils/crayon.util';

/**
 * These are drift tripwires, not behaviour tests. They construct a REAL pi-tui
 * Editor and assert that VisualHighlightRenderer's layout math still matches
 * what the editor actually renders. If a pi-tui upgrade changes the wrap width
 * rule, padding, or viewport sizing, these go red instead of the highlight
 * silently sliding off the text at runtime.
 */

const WRAPPING_TEXT = ['short line', 'a fairly long line that should wrap across several visual rows because it keeps going and going', 'tail'].join(
  '\n',
);

const EDITOR_THEME: EditorTheme = {
  borderColor: (str: string) => str,
  selectList: {} as EditorTheme['selectList'],
};

function makeEditor(text: string, paddingX: number, rows = 30): Editor {
  const terminal = { rows, columns: 200, write() {}, on() {}, off() {}, hideCursor() {}, showCursor() {} };
  const tui = new TuiMainScreen(terminal as unknown as ConstructorParameters<typeof TuiMainScreen>[0], false);
  const editor = new Editor(tui, EDITOR_THEME, { paddingX });
  editor.setText(text);
  return editor;
}

// White-box access: these are drift tripwires, so reaching into private layout
// helpers is intentional.
type RendererInternals = {
  buildLayoutLines(width: number, scrollOffset: number, visibleRowCount: number): Array<{ logicalLine: number; text: string }>;
  getEditorLayout(width: number): { contentWidth: number; layoutWidth: number; paddingX: number };
  getVisibleTextRowCount(lines: string[]): number;
};

function internals(renderer: VisualHighlightRenderer): RendererInternals {
  return renderer as unknown as RendererInternals;
}

function editorLastWidth(editor: Editor): number {
  return (editor as unknown as { lastWidth: number }).lastWidth;
}

function renderer(editor: Editor): VisualHighlightRenderer {
  return new VisualHighlightRenderer(editor, {
    isFocused: () => editor.focused,
    notifyChange: () => {},
    requestRender: () => {},
    isHardwareCursorEnabled: () => false,
  });
}

const WIDTHS = [10, 20, 40, 80, 120];
const PADDINGS = [0, 1, 2];

describe('VisualHighlightRenderer layout drift', () => {
  for (const paddingX of PADDINGS) {
    for (const width of WIDTHS) {
      it(`wrap width matches editor.lastWidth (width=${width}, paddingX=${paddingX})`, () => {
        const editor = makeEditor(WRAPPING_TEXT, paddingX);
        editor.render(width); // sets editor.lastWidth, exactly as super.render() does in production

        const layout = internals(renderer(editor)).getEditorLayout(width);

        expect(layout.layoutWidth).toBe(editorLastWidth(editor));
        expect(layout.paddingX * 2 + layout.contentWidth).toBe(width);
      });

      it(`visible row count matches editor's drawn text rows (width=${width}, paddingX=${paddingX})`, () => {
        const editor = makeEditor(WRAPPING_TEXT, paddingX);
        const rendered = editor.render(width);

        // No autocomplete is ever triggered here, so the editor emits exactly
        // [top border, ...text rows, bottom border]; text rows = length - 2.
        const expectedTextRows = rendered.length - 2;

        expect(internals(renderer(editor)).getVisibleTextRowCount(rendered)).toBe(expectedTextRows);
      });

      it(`every rendered row is exactly width wide (width=${width}, paddingX=${paddingX})`, () => {
        const rendered = makeEditor(WRAPPING_TEXT, paddingX).render(width);

        for (const line of rendered) {
          expect(visibleWidth(crayon.stripAnsi(line))).toBe(width);
        }
      });
    }
  }
});

describe('VisualHighlightRenderer viewport walk', () => {
  it('stops before inspecting lines below the viewport', () => {
    const editor = makeEditor('first\nsecond\nthird', 0);
    const lines = ['first', 'second', 'third'];
    Object.defineProperty(lines, 2, {
      get: () => {
        throw new Error('read below viewport');
      },
    });
    const getLines = spyOn(editor, 'getLines').mockReturnValue(lines);
    try {
      expect(
        internals(renderer(editor))
          .buildLayoutLines(20, 0, 2)
          .map(row => row.text),
      ).toEqual(['first', 'second']);
    } finally {
      getLines.mockRestore();
    }
  });

  it('skips wrapped rows and emits only the requested window', () => {
    const editor = makeEditor('abcdefghij\ntail', 0);
    expect(
      internals(renderer(editor))
        .buildLayoutLines(4, 1, 2)
        .map(row => row.text),
    ).toEqual(['efgh', 'ij']);
  });

  it('preserves empty buffers and clamps offsets beyond the final row', () => {
    const editor = makeEditor('', 0);
    expect(
      internals(renderer(editor))
        .buildLayoutLines(10, 0, 2)
        .map(row => row.text),
    ).toEqual(['']);
    editor.setText('first\nlast');
    expect(
      internals(renderer(editor))
        .buildLayoutLines(10, 99, 2)
        .map(row => row.text),
    ).toEqual(['last']);
  });

  it('uses the matching range when the selection starts after line zero', () => {
    const editor = makeEditor('zero\none\ntwo', 0);
    const state = getEditorInternals(editor).state;
    if (!state) throw new Error('missing editor state');
    state.cursorLine = 0;
    const lines = editor.render(20);
    renderer(editor).render({
      lines,
      width: 20,
      scrollOffset: 0,
      range: {
        ranges: [
          { line: 1, startCol: 0, endCol: 3 },
          { line: 2, startCol: 0, endCol: 3 },
        ],
      } as EditorAnchoredRange,
      style: text => `⟦${text}⟧`,
    });
    expect(lines[1]).not.toContain('⟦');
    expect(lines[2]).toContain('⟦one⟧');
    expect(lines[3]).toContain('⟦two⟧');
  });
});

describe('VisualHighlightRenderer overlay', () => {
  it('does not highlight trailing padding for visual-line ranges', () => {
    const editor = makeEditor('hello\nworld', 1);
    const lines = editor.render(40);

    const range = {
      type: 'line',
      ranges: [{ line: 0, startCol: 0, endCol: 5 }],
    } as unknown as EditorAnchoredRange;

    renderer(editor).render({
      lines,
      width: 40,
      range,
      scrollOffset: 0,
      style: (text: string) => `⟦${text}⟧`,
    });

    const selectedRow = lines[1] ?? '';
    expect(selectedRow).toContain('⟦hello⟧');
    expect(selectedRow.match(/⟦/g)?.length).toBe(1);
  });

  for (const paddingX of PADDINGS) {
    for (const width of WIDTHS) {
      it(`preserves row width after highlighting (width=${width}, paddingX=${paddingX})`, () => {
        const editor = makeEditor(WRAPPING_TEXT, paddingX);
        const lines = editor.render(width);

        // Select the entire first logical line; renderer only reads type + ranges.
        const firstLineLength = editor.getLines()[0]?.length ?? 0;
        const range = {
          type: 'cursor',
          ranges: [{ line: 0, startCol: 0, endCol: firstLineLength }],
        } as unknown as EditorAnchoredRange;

        renderer(editor).render({
          lines,
          width,
          range,
          scrollOffset: 0,
          style: (text: string) => text, // identity style keeps widths exact
        });

        for (const line of lines) {
          expect(visibleWidth(crayon.stripAnsi(line))).toBe(width);
        }
      });
    }
  }
});
