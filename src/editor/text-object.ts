import type { EditorCoordinate } from './editor-compass-controller';
import { comparePositions } from './editor-helpers';

export type TextObjectFamily = 'bracket' | 'quote';
export type TextObjectScope = 'inside' | 'around';

export type TextObjectOptions = {
  family: TextObjectFamily;
  scope: TextObjectScope;
};

export type TextObjectSpan = {
  start: EditorCoordinate;
  end: EditorCoordinate; // exclusive
};

/** Coordinates of the opening and closing delimiters themselves. */
type DelimiterPair = {
  open: EditorCoordinate;
  close: EditorCoordinate;
};

type SegmentText = (text: string) => Iterable<Intl.SegmentData>;

const CLOSING_BRACKETS: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
const BRACKET_PATTERN = /[()[\]{}]/;
const QUOTE_PATTERN = /["'`]/;

/**
 * Resolves a bracket or quote text object around or after `cursor`.
 *
 * Text is matched literally, without language syntax. Delimiters must be whole
 * segments, so brackets within an atomic paste marker are never matched. The
 * pair is chosen before trimming: an empty inside span yields no result rather
 * than falling back to another pair.
 */
export function findTextObject(
  lines: string[],
  cursor: EditorCoordinate,
  { family, scope }: TextObjectOptions,
  segment: SegmentText,
): TextObjectSpan | undefined {
  const pairs = family === 'bracket' ? findBracketPairs(lines, segment) : findQuotePairs(lines[cursor.line] ?? '', cursor.line, segment);
  const pair = choosePair(pairs, cursor);
  if (!pair) return undefined;

  const { open, close } = pair;
  if (scope === 'around') return { start: open, end: { line: close.line, col: close.col + 1 } };

  const start = { line: open.line, col: open.col + 1 };
  return comparePositions(start, close) < 0 ? { start, end: close } : undefined;
}

/** Prefers the innermost enclosing pair, then the first pair opening later on the cursor line. */
function choosePair(pairs: DelimiterPair[], cursor: EditorCoordinate): DelimiterPair | undefined {
  let enclosing: DelimiterPair | undefined;
  let forward: DelimiterPair | undefined;

  for (const pair of pairs) {
    if (comparePositions(pair.open, cursor) > 0) {
      if (pair.open.line === cursor.line && (!forward || pair.open.col < forward.open.col)) forward = pair;
    } else if (comparePositions(pair.close, cursor) >= 0) {
      if (!enclosing || comparePositions(pair.open, enclosing.open) > 0) enclosing = pair;
    }
  }

  return enclosing ?? forward;
}

function findBracketPairs(lines: string[], segment: SegmentText): DelimiterPair[] {
  const pairs: DelimiterPair[] = [];
  const openers: { closer: string; at: EditorCoordinate }[] = [];

  for (const [line, text] of lines.entries()) {
    if (!BRACKET_PATTERN.test(text)) continue;

    for (const { segment: char, index: col } of segment(text)) {
      if (char.length !== 1 || !BRACKET_PATTERN.test(char)) continue;

      const closer = CLOSING_BRACKETS[char];
      if (closer) {
        openers.push({ closer, at: { line, col } });
        continue;
      }

      const match = openers.findLastIndex(opener => opener.closer === char);
      const opener = openers[match];
      // A closer without any opener is plain text and cannot cross a pair.
      if (!opener) continue;
      // Closing past another opener is mismatched nesting: drop every opener it crosses.
      if (match === openers.length - 1) pairs.push({ open: opener.at, close: { line, col } });
      openers.length = match;
    }
  }

  return pairs;
}

function findQuotePairs(text: string, line: number, segment: SegmentText): DelimiterPair[] {
  const pairs: DelimiterPair[] = [];
  if (!QUOTE_PATTERN.test(text)) return pairs;

  const openers = new Map<string, EditorCoordinate>();
  let escaped = false;

  for (const { segment: char, index: col } of segment(text)) {
    if (char === '\\') {
      escaped = !escaped;
      continue;
    }

    if (!escaped && char.length === 1 && QUOTE_PATTERN.test(char)) {
      const open = openers.get(char);
      if (open) {
        pairs.push({ open, close: { line, col } });
        openers.delete(char);
      } else {
        openers.set(char, { line, col });
      }
    }
    escaped = false;
  }

  return pairs;
}
