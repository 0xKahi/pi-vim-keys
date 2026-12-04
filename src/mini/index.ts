import type { Theme } from '@earendil-works/pi-coding-agent';
import type { TUI } from '@earendil-works/pi-tui';
import type { MiniVimConfig } from '../config/mini-vim-config.schema';
import { type ResolvedMiniVimConfig, resolveVimConfig, toVimEngineConfig } from '../config/resolve-vim-config';
import { MiniVimEditor } from './mini-vim-editor';
import { MiniVimInput } from './mini-vim-input';
import type { MiniVimEditorOptions, MiniVimInputOptions } from './types';

export { type MiniVimConfig, MiniVimConfigSchema } from '../config/mini-vim-config.schema';
export type { ResolvedMiniVimConfig } from '../config/resolve-vim-config';
export type { NormalSequenceLeader, NormalSequenceMatch } from '../engine/types';
export type { PendingKey } from '../key-sequencer';
export { type VimKeybind, VimKeybindSchema } from '../schemas/key.schema';
export type { VimMode } from '../types';
export type {
  CommonOptions,
  MiniVimEditorOptions,
  MiniVimInputOptions,
  MiniVimKeybindHandler,
  MiniVimKeybinds,
  MiniVimModePrefixLabels,
} from './types';
export { MiniVimEditor, MiniVimInput };

export type MiniVimFactory = {
  readonly config: ResolvedMiniVimConfig;
  readonly configErrors: { path: string; message: string }[];
  createEditor(opts?: MiniVimEditorOptions): MiniVimEditor;
  createInput(opts?: MiniVimInputOptions): MiniVimInput;
};

export const PiMiniVim = {
  create({ tui, theme, cwd, config: overrides }: { tui: TUI; theme: Theme; cwd?: string; config?: MiniVimConfig }): MiniVimFactory {
    // The resolver validates the developer overrides and throws if they are invalid.
    const { config, errors: configErrors } = resolveVimConfig({ cwd, overrides });
    const engineConfig = toVimEngineConfig(config);
    return {
      config,
      configErrors,
      createEditor: opts => new MiniVimEditor(tui, theme, engineConfig, opts),
      createInput: opts => new MiniVimInput(tui, theme, engineConfig, opts),
    };
  },
};
