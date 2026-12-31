import { getKeybindings, parseKey, truncateToWidth, visibleWidth } from '@earendil-works/pi-tui';
import { EditorCompassController, type EditorCoordinate } from '../editor/editor-compass-controller';
import { clamp, lastGraphemeStart, SMALL_WORD_PATTERN, segmentGraphemes } from '../editor/editor-helpers';
import { HardwareCursorController } from '../editor/hardware-cursor-controller';
import { MouseController } from '../editor/mouse-controller';
import { MovementController } from '../editor/movement-controller';
import { TextEditController } from '../editor/text-edit-controller';
import { findTextObject, type TextObjectFamily } from '../editor/text-object';
import { getEditorInternals } from '../editor/types';
import { VisualHighlightRenderer } from '../editor/visual-highlight-renderer';
import { KeySequencer, type PendingKey } from '../key-sequencer';
import { MultiCharKeySequence } from '../key-sequencer/strategies/multi-char-sequence';
import { PrintableCharKeySequence } from '../key-sequencer/strategies/printable-char-sequence';
import { SchemaBasedKeySequence } from '../key-sequencer/strategies/schema-based-sequence';
import { TimeBasedKeySequence } from '../key-sequencer/strategies/time-based-sequence';
import { CharOnlyKeySchema } from '../schemas/key.schema';
import { SurroundPairs, type VimMode } from '../types';
import { crayon } from '../utils/crayon.util';
import { keyToPrintableChar } from '../utils/printable-char.util';
import { formatModeLabel, isVisualMode } from '../utils/vim-mode.util';
import type { NormalSequenceLeader, VimEngineHost } from './types';

type ReplaceSession = {
  entryCol: number;
  originalLine: string;
};

type CharSearchLeaderKey = 'f' | 'F';
type ParsedKey = ReturnType<typeof parseKey>;

const TextObjectFamilies: Record<string, TextObjectFamily> = { b: 'bracket', q: 'quote' };

function isNormalSequenceLeader(leader: PendingKey['leader']): leader is NormalSequenceLeader {
  return leader === 'g' || leader === 'd' || leader === 'y' || leader === 'f' || leader === 'F' || leader === 'r';
}

export class VimEngine {
  private mode: VimMode = 'normal';
  private readonly keySequences: Record<Exclude<VimMode, 'altScreen' | 'replace'>, KeySequencer> = {
    normal: new KeySequencer(),
    insert: new KeySequencer(),
    visual: new KeySequencer(),
    visualLine: new KeySequencer(),
  };
  private readonly movement: MovementController;
  private readonly textEdit: TextEditController;
  private readonly compass: EditorCompassController;
  private readonly visualHighlight: VisualHighlightRenderer;
  readonly hardwareCursor: HardwareCursorController;
  readonly mouse: MouseController;
  private focusHandoffInstalled = false;
  private replaceSession: ReplaceSession | null = null;
  private lastCharSearch: { leader: CharSearchLeaderKey; char: string } | null = null;

  constructor(private readonly host: VimEngineHost) {
    const { editor, tui } = host;
    // Pi assumes a top border and moves the cursor on any click in rows 1..N,
    // including padding. Keep rejected hits on those rows out of its fallback.
    const layout = getEditorInternals(editor);
    this.mouse = new MouseController(this, y => y > 0 && y <= (layout.renderedVisibleLineCount ?? 0));
    this.movement = new MovementController(editor, host);
    this.textEdit = new TextEditController(editor, host, { lineMode: host.lineMode });
    this.compass = new EditorCompassController(editor);
    this.visualHighlight = new VisualHighlightRenderer(editor, host);
    this.hardwareCursor = new HardwareCursorController(tui);
    this.keySequences.insert.register(new TimeBasedKeySequence(host.config.toNormalModeSequence));
    this.registerNormalModeSequences();
    this.registerVisualSequences(this.keySequences.visual);
    this.registerVisualSequences(this.keySequences.visualLine);
    this.registerTextObjectSequences(this.keySequences.visual);
    if (host.isFocused()) this.hardwareCursor.apply(this.mode);
  }

  getMode(): VimMode {
    return this.mode;
  }

  getPendingKey(): PendingKey | null {
    if (this.mode === 'altScreen' || this.mode === 'replace') return null;
    return this.keySequences[this.mode].pendingKey;
  }

  get modeLabel(): string {
    return formatModeLabel(this.mode, this.getPendingKey() ?? undefined);
  }

  setMode(mode: VimMode): boolean {
    const previous = this.mode;
    if (previous === mode) return false;

    if (mode === 'replace' && !this.beginReplaceSession()) return false;

    if (isVisualMode(previous)) this.compass.clearAnchor();
    if (isVisualMode(mode)) this.compass.anchor(mode === 'visualLine' ? 'line' : 'cursor');

    if (previous === 'altScreen' || mode === 'altScreen') {
      this.resetPendingSequences();
    }

    if (previous === 'replace') {
      this.textEdit.endEditSession();
      this.replaceSession = null;
    }

    this.mode = mode;
    if (this.host.isFocused()) this.hardwareCursor.apply(mode);
    this.host.onModeChange?.(mode);
    this.host.requestRender();
    return true;
  }

  /**
   * True means Vim consumed this key, even when a command is a no-op. Pending
   * and completed built-in chords, submit, and accepted host actions count as handled. Insert
   * forwards text editing to the host; replace consumes even ignored keys.
   * False lets the owner handle unused keys once. Single-line controls leave
   * vertical navigation to the owner, and Escape is consumed only to apply
   * the insert remap, leave visual/replace mode, or cancel a normal chord.
   */
  handleInput(data: string): boolean {
    const parsed = parseKey(data);
    switch (this.mode) {
      case 'insert':
        return this.handleInsertMode(data, parsed);
      case 'normal':
        return this.handleNormalMode(data, parsed);
      case 'visual':
        return this.handleVisualMode(data, parsed, this.keySequences.visual);
      case 'visualLine':
        return this.handleVisualMode(data, parsed, this.keySequences.visualLine);
      case 'replace':
        return this.handleReplaceMode(parsed);
      case 'altScreen':
        return false;
    }
  }

  handleEscape(): boolean {
    return this.handleInput('\x1b');
  }

  installFocusHandoff(): void {
    if (this.focusHandoffInstalled) return;
    // Editor initializes an own class field, which would shadow a prototype accessor.
    let focused = this.host.editor.focused;
    Object.defineProperty(this.host.editor, 'focused', {
      configurable: true,
      enumerable: true,
      get: () => focused,
      set: (value: boolean) => {
        if (value === focused) return;
        focused = value;
        if (focused) {
          this.hardwareCursor.invalidate();
          this.hardwareCursor.apply(this.mode);
        } else {
          this.hardwareCursor.restore();
        }
      },
    });
    this.focusHandoffInstalled = true;
  }

  uninstallFocusHandoff(): void {
    if (!this.focusHandoffInstalled) return;
    const focused = this.host.editor.focused;
    Object.defineProperty(this.host.editor, 'focused', {
      configurable: true,
      enumerable: true,
      writable: true,
      value: focused,
    });
    this.focusHandoffInstalled = false;
  }

  getVisualSelectionRange(): ReturnType<EditorCompassController['getAnchoredRange']> {
    return this.compass.getAnchoredRange();
  }

  moveCursorLeft(): boolean {
    return this.movement.move('left');
  }

  /** Single click: moves the cursor in the current mode; visual modes keep their anchor. */
  mousePlace(position: EditorCoordinate): boolean {
    if (this.mode === 'altScreen') return false;
    this.resetPendingSequences();
    this.placeCursor(this.normalizeMousePosition(position));
    this.host.requestRender();
    return true;
  }

  /** Fresh drag: starts a character-wise visual range anchored at `anchor` with the active end at `end`. */
  mouseSelect(anchor: EditorCoordinate, end: EditorCoordinate): boolean {
    if (this.mode === 'altScreen') return false;
    this.resetPendingSequences();
    return this.selectCharacters(this.normalizeMousePosition(anchor, true), this.normalizeMousePosition(end, true));
  }

  /** Double click: selects the small word (or single grapheme) at `position` in visual mode. */
  mouseWord(position: EditorCoordinate): boolean {
    if (this.mode === 'altScreen') return false;
    this.resetPendingSequences();
    const hit = this.normalizeMousePosition(position, true);
    const text = this.host.editor.getLines()[hit.line] ?? '';
    let start = hit.col;
    let last = hit.col;
    for (const match of text.matchAll(SMALL_WORD_PATTERN)) {
      if (hit.col >= match.index && hit.col < match.index + match[0].length) {
        start = match.index;
        last = match.index + lastGraphemeStart(this.host.editor, match[0]);
        break;
      }
    }
    return this.selectCharacters({ line: hit.line, col: start }, { line: hit.line, col: last });
  }

  /** Triple click: selects the logical line at `position` in visual-line mode. */
  mouseLine(position: EditorCoordinate): boolean {
    if (this.mode === 'altScreen') return false;
    this.resetPendingSequences();
    const hit = this.normalizeMousePosition(position, true);
    this.placeCursor(hit, 'visualLine');
    this.compass.anchor('line', hit);
    this.host.requestRender();
    return true;
  }

  private selectCharacters(anchor: EditorCoordinate, end: EditorCoordinate, lineBreakAt?: EditorCoordinate): boolean {
    this.placeCursor(end, 'visual');
    this.compass.anchor('cursor', anchor, lineBreakAt);
    this.host.requestRender();
    return true;
  }

  /** Switches mode when requested, then moves the cursor, restarting any replace session at the new spot. */
  private placeCursor(position: EditorCoordinate, mode?: VimMode): void {
    const before = this.host.editor.getCursor();
    if (mode && mode !== this.mode) this.setMode(mode);
    this.movement.moveTo(position);
    const after = this.host.editor.getCursor();
    if (this.mode === 'replace' && (after.line !== before.line || after.col !== before.col)) {
      this.beginReplaceSession();
    }
  }

  /** Clamps to the buffer and a grapheme boundary. Only insert/replace may rest past the last grapheme. */
  private normalizeMousePosition(position: EditorCoordinate, forceCharacter = false): EditorCoordinate {
    const lines = this.host.editor.getLines();
    const line = clamp(Math.floor(position.line), 0, Math.max(0, lines.length - 1));
    const text = lines[line] ?? '';
    const col = clamp(Math.floor(position.col), 0, text.length);
    const allowEnd = !forceCharacter && (this.mode === 'insert' || this.mode === 'replace');
    if (col >= text.length) return { line, col: allowEnd ? text.length : lastGraphemeStart(this.host.editor, text) };
    let snapped = 0;
    for (const segment of segmentGraphemes(this.host.editor, text)) {
      if (segment.index > col) break;
      snapped = segment.index;
    }
    return { line, col: snapped };
  }

  renderVisualHighlight(lines: string[], width: number, scrollOffset: number, border = true): void {
    this.mouse.hitTest = this.visualHighlight.render({
      border,
      lines,
      width,
      range: isVisualMode(this.mode) ? this.compass.getAnchoredRange() : undefined,
      style: text => this.host.getSelectionStyle(text),
      scrollOffset,
    });
  }

  appendPrompt(text: string): boolean {
    const state = getEditorInternals(this.host.editor).state;
    const before = state?.lines[state.cursorLine];
    if (!this.textEdit.appendPrompt(text)) return false;
    // Backspace in replace mode restores from the line captured on entry.
    if (this.replaceSession && state && state.lines[state.cursorLine] !== before) this.beginReplaceSession();
    return true;
  }

  renderModeOnBorder(borderLine: string, width: number, modeLabel = this.modeLabel): string {
    const label = crayon.reverseVideo(crayon.colorize(modeLabel, { fg: this.host.config.getModeColors(this.mode) }));
    const labelWidth = visibleWidth(label);
    const borderWidth = Math.max(0, width - labelWidth);

    if (borderWidth === 0) {
      return truncateToWidth(label, width, '');
    }

    return `${truncateToWidth(borderLine, borderWidth, '', true)}${label}`;
  }

  private handleInsertMode(data: string, parsed: ParsedKey): boolean {
    const { leader, sequences } = this.host.config.toNormalModeSequence;
    if (parsed === 'escape' && (leader !== 'escape' || sequences.length > 0)) return false;
    if (this.isSingleLineVerticalArrow(parsed)) return false;
    const { result } = this.keySequences.insert.match(data, parsed);

    if (result === 'completed') {
      if (sequences.length > 0) {
        // The first key of a remap such as `kj` was already inserted.
        this.textEdit.delete('backward', { saveToRegister: false });
      }
      // Move back to mimic Vim's cursor, unless we are at the start of the line.
      if (this.host.editor.getCursor().col > 0) {
        this.movement.move('left');
      }
      this.setMode('normal');
      return true;
    }

    this.host.fallback(data);
    return true;
  }

  private beginReplaceSession(): boolean {
    const state = getEditorInternals(this.host.editor).state;
    if (!state) return false;
    this.replaceSession = {
      entryCol: state.cursorCol,
      originalLine: state.lines[state.cursorLine] ?? '',
    };
    this.textEdit.beginEditSession();
    return true;
  }

  private handleReplaceMode(parsed: ParsedKey): boolean {
    if (parsed === 'escape') {
      // move back to mimic vim cursor, unless we are at start of line
      if (this.host.editor.getCursor().col > 0) {
        this.movement.move('left');
      }
      this.setMode('normal');
      return true;
    }

    if (parsed === 'backspace') {
      if (this.replaceSession) {
        this.textEdit.restoreFromOriginal(this.replaceSession.entryCol, this.replaceSession.originalLine);
      }
      return true;
    }

    const char = keyToPrintableChar(parsed);
    if (char !== null) this.textEdit.overwriteAtCursor(char);
    return true;
  }

  private handleNormalMode(data: string, parsed: ParsedKey): boolean {
    const sequence = this.keySequences.normal;
    const wasPending = sequence.pendingKey !== null;
    if (parsed === 'escape') {
      if (!wasPending) return false;
      sequence.reset();
      this.host.requestRender();
      return true;
    }
    if (this.isSingleLineVerticalArrow(parsed)) return false;

    const { result, matched } = sequence.match(data, parsed);

    if (result === 'pending') {
      this.host.requestRender();
      return true;
    }

    const cancelled = wasPending && result === 'none' && sequence.pendingKey === null;
    if (result === 'completed' || cancelled) this.host.requestRender();

    if (result === 'completed' && matched) {
      if (this.host.onAction && matched.leader === this.host.leaderSequences?.leader && matched.seqKey) {
        return this.host.onAction(matched.seqKey, { leader: true });
      }

      if (
        matched.seqKey &&
        isNormalSequenceLeader(matched.leader) &&
        this.host.interceptNormalSequence?.({ leader: matched.leader, seqKey: matched.seqKey })
      ) {
        return true;
      }

      if (this.handleSharedSequence(matched)) return true;

      if (matched.leader === 'd' && matched.seqKey === 'd') {
        this.textEdit.deleteLine();
        return true;
      }

      if (matched.leader === 'y' && matched.seqKey === 'y') {
        this.textEdit.yankLine();
        return true;
      }

      if (matched.leader === 'r' && matched.seqKey) {
        this.textEdit.replaceAtCursor(matched.seqKey);
        return true;
      }
    }

    if (this.handleBackToInsertMode(data)) return true;
    if (data === 'v' && this.setMode('visual')) return true;
    if (data === 'V' && this.setMode('visualLine')) return true;
    if (data === 'R') {
      this.setMode('replace');
      return true;
    }
    if (this.handleRepeatCharSearch(data)) return true;
    if (this.handleMovementCommand(data)) return true;
    if (this.handleNormalEditCommands(data)) return true;

    if (getKeybindings().matches(data, 'tui.input.submit')) {
      this.host.submit(data);
      return true;
    }
    if (this.host.onAction?.(parsed ?? '', { leader: false, raw: data })) return true;
    return result === 'completed' || cancelled;
  }

  private handleVisualMode(data: string, parsed: ParsedKey, sequence: KeySequencer): boolean {
    const wasPending = sequence.pendingKey !== null;
    if (parsed === 'escape') sequence.reset();
    const { result, matched } = sequence.match(data, parsed);

    if (result === 'pending') {
      this.host.requestRender();
      return true;
    }

    if (result === 'completed' || (wasPending && sequence.pendingKey === null)) this.host.requestRender();

    if (result === 'completed' && matched) {
      if (this.handleSharedSequence(matched)) return true;

      if (matched.leader === 's' && matched.seqKey) {
        if (this.handleVisualPendingS(matched.seqKey)) return true;
      }

      if ((matched.leader === 'i' || matched.leader === 'a') && matched.seqKey) {
        if (this.handleTextObject(matched.leader, matched.seqKey)) return true;
      }
    }

    if (this.handleEscapeVisualCommand(data, parsed)) return true;
    if (this.handleRepeatCharSearch(data)) return true;
    if (this.handleMovementCommand(data)) return true;
    return this.handleVisualEditCommands(data) || result === 'completed';
  }

  private handleBackToInsertMode(data: string): boolean {
    switch (data) {
      case 'i': {
        this.setMode('insert');
        return true;
      }
      case 'I': {
        this.movement.leap('start', 'line');
        this.setMode('insert');
        return true;
      }
      case 'a': {
        this.movement.move('right');
        this.setMode('insert');
        return true;
      }
      case 'A': {
        this.movement.leap('end', 'line');
        this.setMode('insert');
        return true;
      }
      case 'o':
      case 'O': {
        if (this.host.lineMode === 'multi') {
          this.textEdit.newLine(data === 'o' ? 'down' : 'up');
          this.setMode('insert');
        }
        return true;
      }
      default:
        return false;
    }
  }

  private handleMovementCommand(data: string): boolean {
    switch (data) {
      case 'h':
        this.movement.move('left');
        return true;
      case 'j':
        if (this.host.lineMode === 'single') return false;
        this.movement.move('down');
        return true;
      case 'k':
        if (this.host.lineMode === 'single') return false;
        this.movement.move('up');
        return true;
      case 'l':
        this.movement.move('right');
        return true;
      case 'w':
        this.movement.jumpWord('forward', { pos: 'start', includePunctuation: false });
        return true;
      case 'W':
        this.movement.jumpWord('forward', { pos: 'start', includePunctuation: true });
        return true;
      case 'b':
        this.movement.jumpWord('backward', { pos: 'start', includePunctuation: false });
        return true;
      case 'B':
        this.movement.jumpWord('backward', { pos: 'start', includePunctuation: true });
        return true;
      case 'e':
        this.movement.jumpWord('forward', { pos: 'end', includePunctuation: false });
        return true;
      case 'E':
        this.movement.jumpWord('forward', { pos: 'end', includePunctuation: true });
        return true;
      case '0':
        this.movement.leap('start', 'line');
        return true;
      case '$':
        this.movement.leap('end', 'line');
        return true;
      case 'G':
        this.movement.leap('end', 'page');
        return true;
      default:
        return false;
    }
  }

  private handleNormalEditCommands(data: string): boolean {
    switch (data) {
      case 'x':
      case 'X':
        this.textEdit.delete(data === 'x' ? 'forward' : 'backward');
        return true;
      case 'u':
        this.textEdit.undo();
        return true;
      case 'U':
        this.textEdit.redo();
        return true;
      case 'p':
      case 'P':
        this.textEdit.paste(data === 'p' ? 'forward' : 'backward');
        return true;
      default:
        return false;
    }
  }

  private handleVisualEditCommands(data: string): boolean {
    if (data === 'c') {
      const range = this.compass.getAnchoredRange();
      if (!range) return true;
      this.textEdit.yankRange(range);
      // Delete through the last selected character, not the line break after it.
      this.textEdit.deleteRange({ ...range, type: 'cursor' }, { saveToRegister: false });
      this.movement.moveTo(range.start);
      return this.setMode('insert');
    }

    if (['x', 'd'].includes(data)) {
      const range = this.compass.getAnchoredRange();
      if (!range) return true;
      this.textEdit.deleteRange(range);
      return this.setMode('normal');
    }

    if (data === 'y') {
      const range = this.compass.getAnchoredRange();
      if (!range) return true;
      this.textEdit.yankRange(range);
      return this.setMode('normal');
    }

    if (data === 'p') {
      const range = this.compass.getAnchoredRange();
      if (!range) return true;
      this.textEdit.deleteRange(range, { saveToRegister: false });
      this.textEdit.paste('forward');
      return this.setMode('normal');
    }

    return false;
  }

  private handleEscapeVisualCommand(data: string, parsed: ParsedKey): boolean {
    if (parsed === 'escape') return this.setMode('normal');

    if (this.mode === 'visual') {
      if (data === 'v') return this.setMode('normal');
      if (data === 'V') return this.setMode('visualLine');
    }

    if (this.mode === 'visualLine') {
      if (data === 'v') return this.setMode('visual');
      if (data === 'V') return this.setMode('normal');
    }

    return false;
  }

  private handleSharedSequence(matched: PendingKey): boolean {
    if (!matched.seqKey) return false;
    if (matched.leader === 'f' || matched.leader === 'F') {
      return this.handleCharSearch({ leader: matched.leader, char: matched.seqKey, save: true });
    }
    return matched.leader === 'g' && this.handlePendingG(matched.seqKey);
  }

  private handlePendingG(data: string): boolean {
    if (data === 'g') this.movement.leap('start', 'page');
    else if (data === 'e' || data === 'E') {
      this.movement.jumpWord('backward', { pos: 'end', includePunctuation: data === 'E' });
    } else return false;
    return true;
  }

  private handleVisualPendingS(data: string): boolean {
    const pairs = SurroundPairs[data];
    if (!pairs) return false;
    this.textEdit.surround(this.compass.getAnchoredRange(), pairs);
    return this.setMode('normal');
  }

  /** Replaces the selection with the resolved span; a miss is consumed with the cursor and anchor untouched. */
  private handleTextObject(leader: 'i' | 'a', data: string): boolean {
    const family = TextObjectFamilies[data];
    if (!family) return false;

    const { editor } = this.host;
    const lines = editor.getLines();
    const scope = leader === 'i' ? 'inside' : 'around';
    const span = findTextObject(lines, editor.getCursor(), { family, scope }, text => segmentGraphemes(editor, text));
    if (!span) return true;

    const { start, end } = span;
    if (end.col === 0) {
      // The last selected unit is the line break before `end`, not a character.
      const lineBreakAt = { line: end.line - 1, col: (lines[end.line - 1] ?? '').length };
      return this.selectCharacters(start, lineBreakAt, lineBreakAt);
    }
    const selected = (lines[end.line] ?? '').slice(0, end.col);
    return this.selectCharacters(start, { line: end.line, col: lastGraphemeStart(editor, selected) });
  }

  private handleCharSearch({ leader, char, save }: { leader: CharSearchLeaderKey; char: string; save: boolean }): boolean {
    if (save) this.lastCharSearch = { leader, char };
    this.movement.findChar(leader === 'f' ? 'forward' : 'backward', char);
    return true;
  }

  private handleRepeatCharSearch(data: string): boolean {
    if (data !== ';') return false;
    if (this.lastCharSearch) this.handleCharSearch({ ...this.lastCharSearch, save: false });
    return true;
  }

  private isSingleLineVerticalArrow(key: ReturnType<typeof parseKey>): boolean {
    return this.host.lineMode === 'single' && (key === 'up' || key === 'down');
  }

  resetPendingSequences(): void {
    for (const sequence of Object.values(this.keySequences)) sequence.reset();
  }

  private registerNormalModeSequences(): void {
    if (this.host.onAction && this.host.leaderSequences) {
      this.keySequences.normal.register(new TimeBasedKeySequence(this.host.leaderSequences));
    }
    this.keySequences.normal.register(new SchemaBasedKeySequence({ leader: 'f', schema: CharOnlyKeySchema }));
    this.keySequences.normal.register(new SchemaBasedKeySequence({ leader: 'F', schema: CharOnlyKeySchema }));
    this.keySequences.normal.register(new MultiCharKeySequence({ leader: 'g', sequences: ['g', 'e', 'E'] }));
    this.keySequences.normal.register(new MultiCharKeySequence({ leader: 'd', sequences: ['d'] }));
    this.keySequences.normal.register(new MultiCharKeySequence({ leader: 'y', sequences: ['y'] }));
    this.keySequences.normal.register(new PrintableCharKeySequence({ leader: 'r' }));
  }

  private registerVisualSequences(sequence: KeySequencer): void {
    sequence.register(new SchemaBasedKeySequence({ leader: 'f', schema: CharOnlyKeySchema }));
    sequence.register(new SchemaBasedKeySequence({ leader: 'F', schema: CharOnlyKeySchema }));
    sequence.register(new MultiCharKeySequence({ leader: 'g', sequences: ['g', 'e', 'E'] }));
    sequence.register(new MultiCharKeySequence({ leader: 's', sequences: Object.keys(SurroundPairs) }));
  }

  private registerTextObjectSequences(sequence: KeySequencer): void {
    const sequences = Object.keys(TextObjectFamilies);
    sequence.register(new MultiCharKeySequence({ leader: 'i', sequences }));
    sequence.register(new MultiCharKeySequence({ leader: 'a', sequences }));
  }
}
