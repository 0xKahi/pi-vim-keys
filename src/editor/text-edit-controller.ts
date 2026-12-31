import type { Editor } from '@earendil-works/pi-tui';
import type { EditorAnchoredRange, EditorCoordinate } from './editor-compass-controller';
import { clamp, comparePositions, firstGrapheme, lastGraphemeStart, resetCursorMemory, segmentGraphemes } from './editor-helpers';
import { type EditorHostServices, type EditorInternals, type EditorState, getEditorInternals } from './types';

export type NewLineDirection = 'up' | 'down';
export type DeleteDirection = 'forward' | 'backward';
export type PasteDirection = 'forward' | 'backward';
export type RegisterType = 'character' | 'line';

type DeleteOptions = {
  saveToRegister?: boolean;
};

type RegisterEntry = {
  type: RegisterType;
  lines: string[];
};

type EditorSnapshot = {
  state: EditorState;
  /** Absent when the runtime did not provide paste metadata (fallback path). */
  pastes?: Map<number, string>;
  pasteCounter?: number;
};

type RedoEntry = {
  before: EditorSnapshot;
  after: EditorSnapshot;
};

export type SurroundOpts = {
  type: 'around' | 'inside';
  open: string;
  close: string;
};

/**
 * Text editing helper for Pi's Editor/CustomEditor.
 *
 * Pi keeps cursor writes and atomic editing primitives internal today. Like the
 * movement controller, this keeps those implementation details contained in one
 * small utility so modal-editor commands can stay declarative.
 */
export class TextEditController {
  private readonly fallbackUndoStack: EditorSnapshot[] = [];
  private redoStack: RedoEntry[] = [];
  private register?: RegisterEntry;
  private sessionActive = false;
  private sessionStarted = false;

  constructor(
    private readonly editor: Editor,
    private readonly host: EditorHostServices,
    private readonly options: { lineMode?: 'single' | 'multi' } = {},
  ) {}

  delete(direction: DeleteDirection, opts: DeleteOptions = { saveToRegister: true }): boolean {
    return direction === 'forward' ? this.deleteForward(opts) : this.deleteBackward(opts);
  }

  deleteRange(range: EditorAnchoredRange | undefined, opts: DeleteOptions = { saveToRegister: true }): boolean {
    if (!range) return false;

    const state = this.getState();
    if (!state) return false;

    this.normalizeState(state);
    if (opts.saveToRegister) {
      this.yankRangeToRegister(range, state);
    }

    if (range.type === 'line') {
      return this.deleteLineSpan(range.start.line, range.end.line, state);
    }

    return this.deleteCharacterSpan(range.start, range.end, state);
  }

  yankRange(range: EditorAnchoredRange | undefined): boolean {
    if (!range) return false;

    const state = this.getState();
    if (!state) return false;

    this.normalizeState(state);
    return this.yankRangeToRegister(range, state);
  }

  yankLine(): boolean {
    const state = this.getState();
    if (!state) return false;

    this.normalizeState(state);
    const line = state.lines[state.cursorLine] ?? '';
    this.setRegister({ type: 'line', lines: [line] });
    return true;
  }

  deleteLine(): boolean {
    const state = this.getState();
    if (!state) return false;

    this.normalizeState(state);

    if (state.lines.length === 1) {
      if ((state.lines[0] ?? '') === '' && state.cursorCol === 0) return false;

      this.setRegister({ type: 'line', lines: [state.lines[0] ?? ''] });
      this.startEdit();
      state.lines = [''];
      state.cursorLine = 0;
      this.setCursorCol(0);
      this.finishEdit();
      return true;
    }

    const oldCol = state.cursorCol;
    this.setRegister({ type: 'line', lines: [state.lines[state.cursorLine] ?? ''] });
    this.startEdit();
    state.lines.splice(state.cursorLine, 1);
    state.cursorLine = clamp(state.cursorLine, 0, state.lines.length - 1);
    this.setCursorCol(Math.min(oldCol, (state.lines[state.cursorLine] ?? '').length));
    this.finishEdit();
    return true;
  }

  surround(range: EditorAnchoredRange | undefined, { type, open, close }: SurroundOpts): boolean {
    if (!range) return false;

    const state = this.getState();
    if (!state) return false;

    this.normalizeState(state);

    // Resolve the span to character coordinates. Line ranges wrap the full
    // span (col 0 of the first line to the end of the last line).
    let openAt: EditorCoordinate;
    let closeAt: EditorCoordinate;

    if (range.type === 'line') {
      const startLine = clamp(Math.floor(range.start.line), 0, state.lines.length - 1);
      const endLine = clamp(Math.floor(range.end.line), 0, state.lines.length - 1);
      const from = Math.min(startLine, endLine);
      const to = Math.max(startLine, endLine);
      openAt = { line: from, col: 0 };
      closeAt = { line: to, col: (state.lines[to] ?? '').length };
    } else {
      // `end` is exclusive, so it already points just past the selection.
      const ordered = this.orderCoordinates(range.start, range.end);
      openAt = { line: ordered.start.line, col: ordered.start.col };
      closeAt = { line: ordered.end.line, col: ordered.end.col };
    }

    // `inside` keeps the first and last graphemes outside the wrapping pair.
    if (type === 'inside') {
      openAt = this.nextGraphemeCoordinate(openAt, state);
      closeAt = this.previousGraphemeCoordinate(closeAt, state);
    }

    // Nothing left to wrap (e.g. `inside` on a one/two grapheme selection).
    if (comparePositions(openAt, closeAt) > 0) return false;

    this.startEdit();
    // Insert the closing string first so the opening insertion offsets stay valid.
    this.insertStringAt(closeAt, close, state);
    this.insertStringAt(openAt, open, state);
    state.cursorLine = openAt.line;
    this.setCursorCol(openAt.col);
    this.finishEdit();
    return true;
  }

  paste(direction: PasteDirection): boolean {
    if (!this.register) return false;

    const singleLine = this.options.lineMode === 'single';
    if (this.register.type === 'line' && !singleLine) return this.pasteLinewiseRegister(direction);
    const text = this.register.lines.join('\n');
    return this.pasteText(singleLine ? text.replace(/\r\n|[\r\n]/g, ' ') : text, direction);
  }

  /** Independent of any ongoing replace session; never move the cursor or visual anchor. */
  appendPrompt(text: string): boolean {
    const internal = this.getInternal();
    const state = internal.state;
    const clean = text.replace(/\r\n?/g, '\n');
    if (!state?.lines.length || !clean.trim() || /\p{Cc}/u.test(clean.replace(/[\n\t]/g, ''))) return false;

    const draft = this.editor.getExpandedText();
    const separator = draft && !draft.endsWith('\n') && !clean.startsWith('\n') ? '\n' : '';
    const lines = (state.lines.join('\n') + separator + clean).split('\n');
    const previous = state.lines;
    try {
      this.pushUndoSnapshot();
    } catch {
      return false;
    }
    try {
      internal.cancelAutocomplete?.();
      state.lines = lines;
      this.notifyChange();
    } catch {
      state.lines = previous;
      this.popUndoSnapshot();
      return false;
    }
    this.clearRedoStack();
    this.sessionStarted = false;
    internal.historyIndex = -1;
    this.resetCursorState();
    return true;
  }

  newLine(direction: NewLineDirection): boolean {
    const state = this.getState();
    if (!state) return false;

    this.normalizeState(state);
    this.startEdit();

    const insertAt = direction === 'up' ? state.cursorLine : state.cursorLine + 1;
    state.lines.splice(insertAt, 0, '');
    state.cursorLine = insertAt;
    this.setCursorCol(0);
    this.finishEdit();
    return true;
  }

  beginEditSession(): void {
    this.sessionActive = true;
    this.sessionStarted = false;
  }

  endEditSession(): void {
    this.sessionActive = false;
  }

  hasSessionEdits(): boolean {
    return this.sessionStarted;
  }

  replaceAtCursor(char: string): boolean {
    const state = this.getState();
    if (!state) return false;

    this.normalizeState(state);
    const line = state.lines[state.cursorLine] ?? '';
    if (state.cursorCol >= line.length) return false;

    const current = firstGrapheme(this.editor, line.slice(state.cursorCol));
    if (!current) return false;

    const end = state.cursorCol + current.length;

    this.startEdit();
    state.lines[state.cursorLine] = line.slice(0, state.cursorCol) + char + line.slice(end);
    this.finishEdit();
    return true;
  }

  overwriteAtCursor(char: string): boolean {
    const state = this.getState();
    if (!state) return false;

    this.normalizeState(state);
    const line = state.lines[state.cursorLine] ?? '';

    this.startEdit();
    if (state.cursorCol >= line.length) {
      state.lines[state.cursorLine] = line + char;
    } else {
      const current = firstGrapheme(this.editor, line.slice(state.cursorCol));
      const end = state.cursorCol + (current.length || char.length);
      state.lines[state.cursorLine] = line.slice(0, state.cursorCol) + char + line.slice(end);
    }
    this.setCursorCol(state.cursorCol + char.length);
    this.finishEdit();
    return true;
  }

  restoreFromOriginal(entryCol: number, originalLine: string): boolean {
    const state = this.getState();
    if (!state) return false;

    this.normalizeState(state);

    if (state.cursorCol <= entryCol) {
      if (state.cursorCol === 0) return false;

      const previous = this.previousGraphemeCoordinate({ line: state.cursorLine, col: state.cursorCol }, state);
      this.setCursorCol(previous.col);
      this.finishEdit();
      return true;
    }

    const line = state.lines[state.cursorLine] ?? '';
    const keptGraphemes = [...segmentGraphemes(this.editor, line.slice(entryCol, state.cursorCol))].slice(0, -1);
    const newTyped = keptGraphemes.map(grapheme => grapheme.segment).join('');

    const originalGraphemes = [...segmentGraphemes(this.editor, originalLine.slice(entryCol))];
    let consumed = 0;
    for (let index = 0; index < keptGraphemes.length && index < originalGraphemes.length; index++) {
      consumed += originalGraphemes[index]?.segment.length ?? 0;
    }

    const newLine = originalLine.slice(0, entryCol) + newTyped + originalLine.slice(entryCol + consumed);

    this.startEdit();
    state.lines[state.cursorLine] = newLine;
    this.setCursorCol(entryCol + newTyped.length);
    this.finishEdit();
    return true;
  }

  undo(): boolean {
    const state = this.getState();
    if (!state) return false;

    const snapshot = this.popUndoSnapshot();
    if (!snapshot) return false;

    const current = this.captureSnapshot();
    if (!current) return false;

    this.redoStack.push({ before: this.cloneSnapshot(snapshot), after: current });
    this.applySnapshot(snapshot);
    return true;
  }

  redo(): boolean {
    const state = this.getState();
    if (!state) return false;

    const entry = this.redoStack.pop();
    if (!entry) return false;

    if (!this.linesEqual(state, entry.before.state) || !this.metadataEqual(this.captureSnapshot(), entry.before)) return false;

    this.pushUndoSnapshot();
    this.applySnapshot(entry.after);
    return true;
  }

  private pasteText(text: string, direction: PasteDirection): boolean {
    const state = this.getState();
    if (!state || !text) return false;

    this.normalizeState(state);

    const insertion = this.getPasteInsertionCoordinate(state, direction);

    this.startEdit();
    state.cursorLine = insertion.line;
    this.setCursorCol(insertion.col);

    const end = this.insertTextAtCursor(text, state);
    this.setCursorToLastInsertedGrapheme(end, state);
    this.finishEdit();
    return true;
  }

  private yankRangeToRegister(range: EditorAnchoredRange, state: EditorState): boolean {
    if (range.type === 'line') {
      const lines = this.getLineSpanLines(range.start.line, range.end.line, state);
      this.setRegister({ type: 'line', lines });
      return true;
    }

    const lines = this.getCharacterSpanLines(range.start, range.end, state);
    if (!lines) return false;

    this.setRegister({ type: 'character', lines });
    return true;
  }

  private pasteLinewiseRegister(direction: PasteDirection): boolean {
    const state = this.getState();
    if (!state || !this.register || this.register.type !== 'line') return false;

    this.normalizeState(state);
    const lines = [...this.register.lines];
    if (lines.length === 0) return false;

    const insertAt = direction === 'backward' ? state.cursorLine : state.cursorLine + 1;

    this.startEdit();
    state.lines.splice(insertAt, 0, ...lines);
    state.cursorLine = insertAt;
    this.setCursorCol(0);
    this.finishEdit();
    return true;
  }

  private insertStringAt(coord: EditorCoordinate, text: string, state: EditorState): void {
    const line = state.lines[coord.line] ?? '';
    state.lines[coord.line] = line.slice(0, coord.col) + text + line.slice(coord.col);
  }

  private nextGraphemeCoordinate(coord: EditorCoordinate, state: EditorState): EditorCoordinate {
    const line = state.lines[coord.line] ?? '';
    const afterCursor = line.slice(coord.col);
    const grapheme = firstGrapheme(this.editor, afterCursor);
    return { line: coord.line, col: coord.col + grapheme.length };
  }

  private previousGraphemeCoordinate(coord: EditorCoordinate, state: EditorState): EditorCoordinate {
    const line = state.lines[coord.line] ?? '';
    const beforeCursor = line.slice(0, coord.col);
    return { line: coord.line, col: lastGraphemeStart(this.editor, beforeCursor) };
  }

  private orderCoordinates(a: EditorCoordinate, b: EditorCoordinate): { start: EditorCoordinate; end: EditorCoordinate } {
    return comparePositions(a, b) <= 0 ? { start: a, end: b } : { start: b, end: a };
  }

  private setRegister(entry: RegisterEntry): void {
    this.register = { type: entry.type, lines: [...entry.lines] };
  }

  private getLineSpanLines(startLine: number, endLine: number, state: EditorState): string[] {
    const normalizedStartLine = clamp(Math.floor(startLine), 0, state.lines.length - 1);
    const normalizedEndLine = clamp(Math.floor(endLine), 0, state.lines.length - 1);
    const from = Math.min(normalizedStartLine, normalizedEndLine);
    const to = Math.max(normalizedStartLine, normalizedEndLine);
    return state.lines.slice(from, to + 1);
  }

  private getCharacterSpanLines(start: EditorCoordinate, end: EditorCoordinate, state: EditorState): string[] | undefined {
    if (start.line > end.line || (start.line === end.line && start.col >= end.col)) return undefined;

    if (start.line === end.line) {
      return [(state.lines[start.line] ?? '').slice(start.col, end.col)];
    }

    const parts: string[] = [(state.lines[start.line] ?? '').slice(start.col)];

    for (let line = start.line + 1; line < end.line; line++) {
      parts.push(state.lines[line] ?? '');
    }

    parts.push((state.lines[end.line] ?? '').slice(0, end.col));
    return parts;
  }

  private getPasteInsertionCoordinate(state: EditorState, direction: PasteDirection): EditorCoordinate {
    if (direction === 'backward') return { line: state.cursorLine, col: state.cursorCol };

    const line = state.lines[state.cursorLine] ?? '';
    if (line.length === 0 || state.cursorCol >= line.length) return { line: state.cursorLine, col: line.length };

    const afterCursor = line.slice(state.cursorCol);
    const grapheme = firstGrapheme(this.editor, afterCursor);
    return {
      line: state.cursorLine,
      col: state.cursorCol + grapheme.length,
    };
  }

  private insertTextAtCursor(text: string, state: EditorState): EditorCoordinate {
    const insertedLines = text.split('\n');
    const startLine = state.cursorLine;
    const currentLine = state.lines[startLine] ?? '';
    const beforeCursor = currentLine.slice(0, state.cursorCol);
    const afterCursor = currentLine.slice(state.cursorCol);

    if (insertedLines.length === 1) {
      state.lines[startLine] = beforeCursor + text + afterCursor;
      this.setCursorCol(state.cursorCol + text.length);
      return { line: state.cursorLine, col: state.cursorCol };
    }

    const lastInsertedLine = insertedLines[insertedLines.length - 1] ?? '';
    state.lines = [
      ...state.lines.slice(0, startLine),
      beforeCursor + (insertedLines[0] ?? ''),
      ...insertedLines.slice(1, -1),
      lastInsertedLine + afterCursor,
      ...state.lines.slice(startLine + 1),
    ];
    state.cursorLine = startLine + insertedLines.length - 1;
    this.setCursorCol(lastInsertedLine.length);
    return { line: state.cursorLine, col: state.cursorCol };
  }

  private setCursorToLastInsertedGrapheme(end: EditorCoordinate, state: EditorState): void {
    state.cursorLine = end.line;
    this.setCursorCol(end.col);

    if (end.col === 0) return;

    const line = state.lines[end.line] ?? '';
    const beforeCursor = line.slice(0, end.col);
    this.setCursorCol(lastGraphemeStart(this.editor, beforeCursor));
  }

  private deleteLineSpan(startLine: number, endLine: number, state: EditorState): boolean {
    const normalizedStartLine = clamp(Math.floor(startLine), 0, state.lines.length - 1);
    const normalizedEndLine = clamp(Math.floor(endLine), 0, state.lines.length - 1);
    const deleteFrom = Math.min(normalizedStartLine, normalizedEndLine);
    const deleteTo = Math.max(normalizedStartLine, normalizedEndLine);
    const deleteCount = deleteTo - deleteFrom + 1;

    if (state.lines.length === 1 && (state.lines[0] ?? '') === '' && state.cursorCol === 0) return false;

    this.startEdit();

    if (deleteCount >= state.lines.length) {
      state.lines = [''];
      state.cursorLine = 0;
      this.setCursorCol(0);
      this.finishEdit();
      return true;
    }

    state.lines.splice(deleteFrom, deleteCount);
    state.cursorLine = clamp(deleteFrom, 0, state.lines.length - 1);
    this.setCursorCol(0);
    this.finishEdit();
    return true;
  }

  private deleteCharacterSpan(start: EditorCoordinate, end: EditorCoordinate, state: EditorState): boolean {
    if (start.line > end.line || (start.line === end.line && start.col >= end.col)) return false;

    this.startEdit();

    if (start.line === end.line) {
      const line = state.lines[start.line] ?? '';
      state.lines[start.line] = line.slice(0, start.col) + line.slice(end.col);
      state.cursorLine = start.line;
      this.setCursorCol(start.col);
      this.finishEdit();
      return true;
    }

    const startLine = state.lines[start.line] ?? '';
    const endLine = state.lines[end.line] ?? '';
    state.lines[start.line] = startLine.slice(0, start.col) + endLine.slice(end.col);
    state.lines.splice(start.line + 1, end.line - start.line);
    state.cursorLine = start.line;
    this.setCursorCol(start.col);
    this.finishEdit();
    return true;
  }

  private deleteBackward(opts: DeleteOptions): boolean {
    const state = this.getState();
    if (!state) return false;

    this.normalizeState(state);
    const line = state.lines[state.cursorLine] ?? '';

    if (state.cursorCol > 0) {
      const beforeCursor = line.slice(0, state.cursorCol);
      const deleteFrom = lastGraphemeStart(this.editor, beforeCursor);

      if (opts.saveToRegister) this.setRegister({ type: 'character', lines: [line.slice(deleteFrom, state.cursorCol)] });
      this.startEdit();
      state.lines[state.cursorLine] = line.slice(0, deleteFrom) + line.slice(state.cursorCol);
      this.setCursorCol(deleteFrom);
      this.finishEdit();
      return true;
    }

    if (state.cursorLine === 0) return false;

    if (opts.saveToRegister) this.setRegister({ type: 'character', lines: ['', ''] });
    this.startEdit();
    const currentLine = state.lines[state.cursorLine] ?? '';
    const previousLine = state.lines[state.cursorLine - 1] ?? '';
    state.lines[state.cursorLine - 1] = previousLine + currentLine;
    state.lines.splice(state.cursorLine, 1);
    state.cursorLine--;
    this.setCursorCol(previousLine.length);
    this.finishEdit();
    return true;
  }

  private deleteForward(opts: DeleteOptions): boolean {
    const state = this.getState();
    if (!state) return false;

    this.normalizeState(state);
    const line = state.lines[state.cursorLine] ?? '';

    if (state.cursorCol < line.length) {
      const afterCursor = line.slice(state.cursorCol);
      const deleteTo = state.cursorCol + firstGrapheme(this.editor, afterCursor).length;

      if (opts.saveToRegister) this.setRegister({ type: 'character', lines: [line.slice(state.cursorCol, deleteTo)] });
      this.startEdit();
      state.lines[state.cursorLine] = line.slice(0, state.cursorCol) + line.slice(deleteTo);
      this.finishEdit();
      return true;
    }

    if (state.cursorLine >= state.lines.length - 1) return false;

    if (opts.saveToRegister) this.setRegister({ type: 'character', lines: ['', ''] });
    this.startEdit();
    const nextLine = state.lines[state.cursorLine + 1] ?? '';
    state.lines[state.cursorLine] = line + nextLine;
    state.lines.splice(state.cursorLine + 1, 1);
    this.finishEdit();
    return true;
  }

  private startEdit(): void {
    if (this.sessionActive && this.sessionStarted) return;

    const internal = this.getInternal();
    internal.cancelAutocomplete?.();
    internal.historyIndex = -1;
    internal.lastAction = null;
    this.clearRedoStack();
    this.pushUndoSnapshot();

    if (this.sessionActive) this.sessionStarted = true;
  }

  private finishEdit(): void {
    this.resetCursorState();
    this.notifyChange();
  }

  private applySnapshot(snapshot: EditorSnapshot): void {
    const state = this.getState();
    if (!state) return;

    const next = this.cloneState(snapshot.state);
    state.lines = next.lines;
    state.cursorLine = next.cursorLine;
    state.cursorCol = next.cursorCol;
    this.normalizeState(state);

    const internal = this.getInternal();
    if (snapshot.pastes !== undefined) internal.pastes = new Map(snapshot.pastes);
    if (snapshot.pasteCounter !== undefined) internal.pasteCounter = snapshot.pasteCounter;

    this.resetCursorState();
    this.notifyChange();
  }

  private pushUndoSnapshot(): void {
    const state = this.getState();
    if (!state) return;

    const internal = this.getInternal();
    if (typeof internal.pushUndoSnapshot === 'function') {
      internal.pushUndoSnapshot();
      return;
    }

    const snapshot = this.captureSnapshot();
    if (!snapshot) return;

    if (internal.undoStack) {
      internal.undoStack.push(snapshot);
      return;
    }

    this.fallbackUndoStack.push(snapshot);
  }

  private popUndoSnapshot(): EditorSnapshot | undefined {
    const undoStack = this.getInternal().undoStack;
    if (undoStack) return this.unwrapUndoEntry(undoStack.pop());

    const snapshot = this.fallbackUndoStack.pop();
    return snapshot ? this.cloneSnapshot(snapshot) : undefined;
  }

  /**
   * Pi's undo stack historically stored raw EditorState entries, but newer
   * pi-tui versions wrap them as { state, pastes, pasteCounter }. Accept both.
   */
  private unwrapUndoEntry(entry: unknown): EditorSnapshot | undefined {
    if (!entry || typeof entry !== 'object') return undefined;

    const raw = entry as { lines?: unknown; state?: EditorState; pastes?: Map<number, string>; pasteCounter?: number };
    if (Array.isArray(raw.lines)) return { state: this.cloneState(entry as EditorState) };

    if (raw.state && Array.isArray(raw.state.lines)) {
      return {
        state: this.cloneState(raw.state),
        pastes: raw.pastes instanceof Map ? new Map(raw.pastes) : undefined,
        pasteCounter: typeof raw.pasteCounter === 'number' ? raw.pasteCounter : undefined,
      };
    }

    return undefined;
  }

  private clearRedoStack(): void {
    this.redoStack = [];
  }

  private notifyChange(): void {
    this.host.notifyChange(this.editor.getText());
    this.host.requestRender();
  }

  private resetCursorState(): void {
    resetCursorMemory(this.getInternal());
  }

  private setCursorCol(col: number): void {
    const state = this.getState();
    if (!state) return;

    const line = state.lines[state.cursorLine] ?? '';
    state.cursorCol = clamp(Math.floor(col), 0, line.length);
    this.resetCursorState();
  }

  private normalizeState(state: EditorState): void {
    if (state.lines.length === 0) state.lines = [''];

    state.cursorLine = clamp(Math.floor(state.cursorLine), 0, state.lines.length - 1);
    const line = state.lines[state.cursorLine] ?? '';
    state.cursorCol = clamp(Math.floor(state.cursorCol), 0, line.length);
  }

  private getState(): EditorState | undefined {
    return this.getInternal().state;
  }

  private getInternal(): EditorInternals {
    return getEditorInternals(this.editor);
  }

  private captureSnapshot(): EditorSnapshot | undefined {
    const internal = this.getInternal();
    const state = internal.state;
    if (!state) return undefined;

    return {
      state: this.cloneState(state),
      pastes: internal.pastes instanceof Map ? new Map(internal.pastes) : undefined,
      pasteCounter: typeof internal.pasteCounter === 'number' ? internal.pasteCounter : undefined,
    };
  }

  private cloneSnapshot(snapshot: EditorSnapshot): EditorSnapshot {
    return {
      state: this.cloneState(snapshot.state),
      pastes: snapshot.pastes === undefined ? undefined : new Map(snapshot.pastes),
      pasteCounter: snapshot.pasteCounter,
    };
  }

  private cloneState(state: EditorState): EditorState {
    return {
      lines: [...state.lines],
      cursorLine: state.cursorLine,
      cursorCol: state.cursorCol,
    };
  }

  private metadataEqual(current: EditorSnapshot | undefined, before: EditorSnapshot): boolean {
    if (!current) return false;

    if (current.pasteCounter !== undefined && before.pasteCounter !== undefined && current.pasteCounter !== before.pasteCounter) return false;
    if (current.pastes !== undefined && before.pastes !== undefined) {
      if (current.pastes.size !== before.pastes.size) return false;
      for (const [key, value] of current.pastes) {
        if (before.pastes.get(key) !== value) return false;
      }
    }

    return true;
  }

  private linesEqual(a: EditorState, b: EditorState): boolean {
    if (a.lines.length !== b.lines.length) return false;

    return a.lines.every((line, index) => line === b.lines[index]);
  }
}
