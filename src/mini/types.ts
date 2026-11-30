import type { VimMode } from '../types';

export type CommonOptions = {
  initialMode?: 'normal' | 'insert';
  initialText?: string;
  cursor?: 'start' | 'end';
  submit?: { trim?: boolean; clear?: boolean };
  onSubmit?(text: string): void;
  onChange?(text: string): void;
  onModeChange?(mode: VimMode): void;
};

export type MiniVimEditorOptions = CommonOptions & {
  border?: boolean;
  modeLabel?: 'border' | 'none';
  paddingX?: number;
};

export type MiniVimInputOptions = CommonOptions & {
  placeholder?: string;
};
