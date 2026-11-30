import { expect, it } from 'bun:test';
import type { Theme } from '@earendil-works/pi-coding-agent';
import { getSelectionStyle, toEditorTheme } from '../src/mini/mini-theme';

it('derives editor styling from the supplied Pi theme', () => {
  const theme = {
    fg: (color: string, text: string) => `fg(${color}):${text}`,
    bg: (color: string, text: string) => `bg(${color}):${text}`,
  } as unknown as Theme;
  const editorTheme = toEditorTheme(theme);

  expect(editorTheme.borderColor('──')).toBe('fg(borderMuted):──');
  expect(editorTheme.selectList.selectedText('item')).toBe('fg(accent):item');
  expect(editorTheme.selectList.description('hint')).toBe('fg(muted):hint');
  expect(getSelectionStyle(theme, 'selection')).toBe('bg(selectedBg):selection');
});
