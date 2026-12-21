import type { Editor, TUI } from '@earendil-works/pi-tui';
import type { EditorHostServices } from '../editor/types';
import type { TimeBasedSequenceOpts } from '../key-sequencer/strategies/time-based-sequence';
import type { VimMode } from '../types';

export type LineMode = 'multi' | 'single';

export type VimEngineConfig = {
  readonly mouse?: boolean;
  readonly toNormalModeSequence: TimeBasedSequenceOpts;
  getModeColors(mode: VimMode): string;
};

export type NormalSequenceLeader = 'g' | 'd' | 'y' | 'f' | 'F' | 'r';
export type NormalSequenceMatch = {
  leader: NormalSequenceLeader;
  seqKey: string;
};

export type VimEngineHost = EditorHostServices & {
  editor: Editor;
  tui: TUI;
  fallback(data: string): void;
  submit(data: string): void;
  lineMode: LineMode;
  config: VimEngineConfig;
  onAction?: (key: string, opts: { leader: boolean; raw?: string }) => boolean;
  interceptNormalSequence?: (seq: NormalSequenceMatch) => boolean;
  leaderSequences?: TimeBasedSequenceOpts;
  onModeChange?: (mode: VimMode) => void;
  getSelectionStyle(text: string): string;
};
