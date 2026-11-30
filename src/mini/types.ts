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

/** Mode letters for the input's mode prefix. Modes you omit use the default letter. */
export type MiniVimModePrefixLabels = Partial<Record<Exclude<VimMode, 'altScreen'>, string>>;

export type MiniVimInputOptions = CommonOptions & {
  placeholder?: string;
  /**
   * Show a mode letter before the value (`N`, `I`, `V`, `L`, `R`), colored with the resolved
   * mode color. Pass an object to change letters. Defaults to `false`.
   */
  modePrefix?: boolean | MiniVimModePrefixLabels;
};
