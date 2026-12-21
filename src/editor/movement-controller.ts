import type { Editor } from '@earendil-works/pi-tui';
import { clamp, firstGrapheme, lastGraphemeStart, resetCursorMemory, SMALL_WORD_PATTERN } from './editor-helpers';
import { type EditorHostServices, getEditorInternals } from './types';

export type BasicDirection = 'left' | 'right' | 'up' | 'down';
export type JumpPos = 'start' | 'end';
export type JumpDirection = 'forward' | 'backward';
export type LeapType = 'line' | 'page';

export type JumpWordOptions = {
  pos: JumpPos;
  includePunctuation: boolean;
};

type Position = {
  line: number;
  col: number;
};

/**
 * Vim-style cursor movement helper for Pi's Editor/CustomEditor.
 *
 * Pi exposes cursor reads publicly, but cursor writes are currently internal to
 * the editor implementation. Keeping that implementation detail contained here
 * keeps the modal editor small and gives us one place to update if Pi exposes a
 * public cursor setter later.
 */
export class MovementController {
  // Render requests come from the injected host service; cursor writes stay on the contained adapter,
  // rather than being simulated by sending input back through handleInput.
  constructor(
    private readonly editor: Editor,
    private readonly host: EditorHostServices,
  ) {}

  move(direction: BasicDirection): boolean {
    const before = this.getCursor();

    switch (direction) {
      case 'left':
        this.callNativeMove(0, -1);
        break;
      case 'right':
        this.callNativeMove(0, 1);
        break;
      case 'up':
        this.callNativeMove(-1, 0);
        break;
      case 'down':
        this.callNativeMove(1, 0);
        break;
    }

    return this.finishIfMoved(before);
  }

  jumpWord(direction: JumpDirection, opts: JumpWordOptions): boolean {
    const before = this.getCursor();
    const target = this.findWordTarget(before, direction, opts);

    if (!target) return false;
    this.setCursor(target);
    return this.finishIfMoved(before);
  }

  leap(to: JumpPos, type: LeapType): boolean {
    const before = this.getCursor();
    if (type === 'line') {
      const currentLine = getEditorInternals(this.editor).state?.lines[before.line] ?? '';
      this.setCursor({ line: before.line, col: to === 'start' ? 0 : currentLine.length });
      return this.finishIfMoved(before);
    }

    const lines = this.getLines();
    const targetLine = to === 'start' ? 0 : lines.length - 1;
    this.setCursor({ line: targetLine, col: before.col });
    return this.finishIfMoved(before);
  }

  findChar(direction: JumpDirection, char: string): boolean {
    if (char.length === 0) return false;

    const needle = firstGrapheme(this.editor, char);
    if (!needle) return false;

    const before = this.getCursor();
    const lines = this.getLines();
    const isForward = direction === 'forward';
    const step = isForward ? 1 : -1;
    const end = isForward ? lines.length : -1;

    for (let line = before.line; line !== end; line += step) {
      const text = lines[line] ?? '';
      const searchFrom = line === before.line ? (isForward ? before.col + 1 : before.col - 1) : undefined;
      if (!isForward && searchFrom !== undefined && searchFrom < 0) continue;
      const col = isForward ? text.indexOf(needle, searchFrom) : text.lastIndexOf(needle, searchFrom);

      if (col !== -1) {
        this.setCursor({ line, col });
        return this.finishIfMoved(before);
      }
    }

    return false;
  }

  private callNativeMove(deltaLine: number, deltaCol: number): void {
    const internal = getEditorInternals(this.editor);

    if (typeof internal.moveCursor === 'function') {
      internal.moveCursor(deltaLine, deltaCol);
      return;
    }

    const cursor = this.getCursor();
    this.setCursor({ line: cursor.line + deltaLine, col: cursor.col + deltaCol });
  }

  private findWordTarget(cursor: Position, direction: JumpDirection, opts: JumpWordOptions): Position | undefined {
    const lines = this.getLines();
    const step = direction === 'forward' ? 1 : -1;
    const matcher = opts.includePunctuation ? /\S+/g : SMALL_WORD_PATTERN;

    for (let line = cursor.line; line >= 0 && line < lines.length; line += step) {
      const text = lines[line] ?? '';
      let previousMatch: { start: number; text: string; col?: number } | undefined;
      for (const match of text.matchAll(matcher)) {
        const start = match.index;
        if (direction === 'backward') {
          if (line === cursor.line) {
            if (start >= cursor.col) break;
            if (opts.pos === 'end' && start + match[0].length > cursor.col) {
              const col = start + lastGraphemeStart(this.editor, match[0]);
              if (col >= cursor.col) break;
              previousMatch = { start, text: match[0], col };
              continue;
            }
          }
          previousMatch = { start, text: match[0] };
          continue;
        }
        if (opts.pos === 'start') {
          if (line > cursor.line || start > cursor.col) return { line, col: start };
          continue;
        }
        if (line === cursor.line && start + match[0].length <= cursor.col) continue;
        const col = start + lastGraphemeStart(this.editor, match[0]);
        if (line > cursor.line || col > cursor.col) return { line, col };
      }
      if (previousMatch) {
        const col =
          previousMatch.col ??
          (opts.pos === 'start' ? previousMatch.start : previousMatch.start + lastGraphemeStart(this.editor, previousMatch.text));
        return { line, col };
      }
    }

    return undefined;
  }

  private getCursor(): Position {
    return this.editor.getCursor();
  }

  private getLines(): string[] {
    return this.editor.getLines();
  }

  /** Places the cursor at a clamped position without requesting a render. */
  moveTo(position: Position): void {
    this.setCursor(position);
  }

  private setCursor(position: Position): void {
    const internal = getEditorInternals(this.editor);
    const state = internal.state;
    if (!state) return;

    const maxLine = Math.max(0, state.lines.length - 1);
    const line = clamp(Math.floor(position.line), 0, maxLine);
    const lineText = state.lines[line] ?? '';
    const col = clamp(Math.floor(position.col), 0, lineText.length);

    resetCursorMemory(internal);
    state.cursorLine = line;
    state.cursorCol = col;
  }

  private finishIfMoved(before: Position): boolean {
    const after = this.getCursor();
    const moved = before.line !== after.line || before.col !== after.col;
    if (moved) this.requestRender();
    return moved;
  }

  private requestRender(): void {
    this.host.requestRender();
  }
}
