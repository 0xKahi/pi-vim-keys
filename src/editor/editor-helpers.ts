import type { Editor } from '@earendil-works/pi-tui';
import type { EditorCoordinate } from './editor-compass-controller';
import { type EditorInternals, getEditorInternals } from './types';

export const SMALL_WORD_PATTERN = /[\p{L}\p{N}_]+/gu;

const fallbackSegmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export function segmentGraphemes(editor: Editor, text: string): Iterable<Intl.SegmentData> {
  const internal = getEditorInternals(editor);
  return internal.segment?.(text, 'grapheme') ?? fallbackSegmenter.segment(text);
}

export function firstGrapheme(editor: Editor, text: string): string {
  for (const segment of segmentGraphemes(editor, text)) return segment.segment;
  return '';
}

export function lastGraphemeStart(editor: Editor, text: string): number {
  let index = 0;
  for (const segment of segmentGraphemes(editor, text)) index = segment.index;
  return index;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function comparePositions(a: EditorCoordinate, b: EditorCoordinate): number {
  return a.line - b.line || a.col - b.col;
}

export function resetCursorMemory(internal: EditorInternals): void {
  internal.lastAction = null;
  internal.preferredVisualCol = null;
  internal.snappedFromCursorCol = null;
}
