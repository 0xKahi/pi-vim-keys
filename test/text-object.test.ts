import { describe, expect, it } from 'bun:test';
import { findTextObject, type TextObjectFamily, type TextObjectScope } from '../src/editor/text-object';

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** Resolves at the `|` marker and returns the exact selected text. */
function select(marked: string, family: TextObjectFamily, scope: TextObjectScope): string | undefined {
  const before = marked.slice(0, marked.indexOf('|')).split('\n');
  const cursor = { line: before.length - 1, col: before.at(-1)?.length ?? 0 };
  const lines = marked.replace('|', '').split('\n');
  const span = findTextObject(lines, cursor, { family, scope }, text => segmenter.segment(text));
  if (!span) return undefined;
  const { start, end } = span;
  if (start.line === end.line) return lines[start.line]?.slice(start.col, end.col);
  return [lines[start.line]?.slice(start.col), ...lines.slice(start.line + 1, end.line), lines[end.line]?.slice(0, end.col)].join('\n');
}

describe('bracket text objects', () => {
  it.each([
    ["fn(['|x'])", "'x'", "['x']"],
    ['fn([x|], {y})', 'x', '[x]'],
    ['fn(|[x], {y})', 'x', '[x]'],
    ['fn([x]|, {y})', '[x], {y}', '([x], {y})'],
    ['fn|([x], {y})', '[x], {y}', '([x], {y})'],
    ['fn([x], {y}|)', '[x], {y}', '([x], {y})'],
    ['{a\n|x\nb}', 'a\nx\nb', '{a\nx\nb}'],
    ['{\n  |x\n}', '\n  x\n', '{\n  x\n}'],
    ['( |a )', ' a ', '( a )'],
  ])('encloses %j', (marked, inside, around) => {
    expect(select(marked, 'bracket', 'inside')).toBe(inside);
    expect(select(marked, 'bracket', 'around')).toBe(around);
  });

  it.each([
    ['|fn(a) + g(b)', 'a'],
    ['fn(a)| + g(b)', 'b'],
    ['|fn((a), b)', '(a), b'],
    ['|fn(a,\nb)', 'a,\nb'],
    ['{|a (b)}', 'a (b)'],
  ])('looks forward only when nothing encloses %j', (marked, inside) => {
    expect(select(marked, 'bracket', 'inside')).toBe(inside);
  });

  it.each(['|a\n(b)', '(a)\n|b', '(a)|', '<|a>', '|a <b>', '|'])('finds nothing for %j', marked => {
    expect(select(marked, 'bracket', 'around')).toBeUndefined();
  });

  it.each(['(|a', '|a)', '(|a]', '([|a)]', '([a|)]', '|x ([a)]', '(|a [b)', '{ |hi :( }'])('rejects malformed %j', marked => {
    expect(select(marked, 'bracket', 'around')).toBeUndefined();
  });

  it.each([
    ['{ |hi :) }', '{ hi :) }'],
    ['{ ([)] |x }', '{ ([)] x }'],
    ['[ (|a)', '(a)'],
    [') (|a)', '(a)'],
  ])('keeps complete pairs near malformed text in %j', (marked, around) => {
    expect(select(marked, 'bracket', 'around')).toBe(around);
  });

  it.each(['fn(|) (a)', '|fn() (a)', '(a, |[])'])('does not fall back from the empty pair in %j', marked => {
    expect(select(marked, 'bracket', 'inside')).toBeUndefined();
    expect(select(marked, 'bracket', 'around')).toMatch(/^(\(\)|\[\])$/);
  });

  it('treats a lone line break as content', () => {
    expect(select('{|\n}', 'bracket', 'inside')).toBe('\n');
  });
});

describe('quote text objects', () => {
  it.each(['"', "'", '`'])('matches %s on either delimiter and inside', quote => {
    for (const marked of [`a |${quote}b c${quote}`, `a ${quote}b| c${quote}`, `a ${quote}b c|${quote}`, `|a ${quote}b c${quote}`]) {
      expect(select(marked, 'quote', 'inside')).toBe('b c');
      expect(select(marked, 'quote', 'around')).toBe(`${quote}b c${quote}`);
    }
  });

  it.each([
    [String.raw`"|a\"b"`, String.raw`a\"b`],
    [String.raw`"|a\\" b"`, String.raw`a\\`],
    [String.raw`"|a\\\"b"`, String.raw`a\\\"b`],
    [String.raw`|x \"a "b"`, 'b'],
  ])('honors the escape run in %j', (marked, inside) => {
    expect(select(marked, 'quote', 'inside')).toBe(inside);
  });

  it.each([
    ['"a \'|b\' c"', 'b'],
    ['"a \'b\' |c"', "a 'b' c"],
    ['"a" |b "c"', 'c'],
    ['"a\n"|b"', 'b'],
  ])('chooses the innermost or next pair in %j', (marked, inside) => {
    expect(select(marked, 'quote', 'inside')).toBe(inside);
  });

  it.each(['"|a\nb"', '|a\n"b"', '"a"|', "|it's", '"a|\''])('finds nothing for %j', marked => {
    expect(select(marked, 'quote', 'around')).toBeUndefined();
  });

  it('does not fall back from an empty pair', () => {
    expect(select('|"" "next"', 'quote', 'inside')).toBeUndefined();
    expect(select('|"" "next"', 'quote', 'around')).toBe('""');
  });
});
