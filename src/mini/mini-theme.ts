import type { Theme } from '@earendil-works/pi-coding-agent';
import type { EditorTheme } from '@earendil-works/pi-tui';

export function toEditorTheme(theme: Theme): EditorTheme {
  const accent = (text: string) => theme.fg('accent', text);
  const muted = (text: string) => theme.fg('muted', text);

  return {
    borderColor: text => theme.fg('borderMuted', text),
    selectList: {
      selectedPrefix: accent,
      selectedText: accent,
      description: muted,
      scrollInfo: muted,
      noMatch: muted,
    },
  };
}

export function getSelectionStyle(theme: Theme, text: string): string {
  return theme.bg('selectedBg', text);
}
