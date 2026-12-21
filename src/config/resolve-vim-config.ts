import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { DEFAULT_KEY_TIMEOUT } from '../constants';
import type { TimeBasedSequenceOpts } from '../key-sequencer/strategies/time-based-sequence';
import { DEFAULT_MODE_COLORS, type PiVimKeysConfig } from '../schemas/config.schema';
import type { VimMode } from '../types';
import { PathUtil } from '../utils/path.util';
import { type MiniVimConfig, MiniVimConfigSchema } from './mini-vim-config.schema';

export type ResolvedMiniVimConfig = Readonly<{
  colors: Readonly<Record<VimMode, string>>;
  normalModeRemap: Readonly<PiVimKeysConfig['normalModeRemap']>;
  mouse: boolean;
}>;

type ResolveVimConfigOptions = { cwd?: string; overrides?: MiniVimConfig; agentDir?: string };
type ConfigError = { path: string; message: string };

export function resolveVimConfig({ cwd = process.cwd(), overrides, agentDir }: ResolveVimConfigOptions = {}): {
  config: ResolvedMiniVimConfig;
  errors: ConfigError[];
} {
  const config: { colors: Record<VimMode, string>; normalModeRemap: PiVimKeysConfig['normalModeRemap']; mouse: boolean } = {
    colors: { ...DEFAULT_MODE_COLORS },
    normalModeRemap: { type: 'single', key: 'escape' },
    mouse: true,
  };
  const errors: ConfigError[] = [];

  function apply(layer: MiniVimConfig) {
    for (const [mode, color] of Object.entries(layer.colors ?? {})) {
      if (color !== undefined) config.colors[mode as VimMode] = color;
    }
    if (layer.normalModeRemap !== undefined) config.normalModeRemap = layer.normalModeRemap;
    if (layer.mouse !== undefined) config.mouse = layer.mouse;
  }

  const files = [PathUtil.findExtensionConfig({ type: 'global', agentDir }), PathUtil.findExtensionConfig({ type: 'project', cwd })];
  for (const file of files) {
    if (!file.exists) continue;
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(file.path, 'utf8'));
    } catch (error) {
      errors.push({ path: file.path, message: error instanceof Error ? error.message : String(error) });
      continue;
    }

    const layer = MiniVimConfigSchema.safeParse(raw);
    if (layer.success) apply(layer.data);
    else errors.push({ path: file.path, message: z.prettifyError(layer.error) });
  }

  if (overrides !== undefined) apply(MiniVimConfigSchema.parse(overrides));
  return {
    config: Object.freeze({
      colors: Object.freeze({ ...config.colors }),
      normalModeRemap: Object.freeze({ ...config.normalModeRemap }),
      mouse: config.mouse,
    }),
    errors,
  };
}

export function normalModeRemapToSequence(remap: ResolvedMiniVimConfig['normalModeRemap']): TimeBasedSequenceOpts {
  return remap.type === 'single'
    ? { leader: remap.key, sequences: [], timeout: DEFAULT_KEY_TIMEOUT }
    : { leader: remap.firstKey, sequences: [remap.secondKey], timeout: DEFAULT_KEY_TIMEOUT };
}

export function toVimEngineConfig(resolved: ResolvedMiniVimConfig): {
  readonly mouse: boolean;
  readonly toNormalModeSequence: TimeBasedSequenceOpts;
  getModeColors(mode: VimMode): string;
} {
  const colors = { ...resolved.colors };
  return {
    mouse: resolved.mouse,
    toNormalModeSequence: normalModeRemapToSequence(resolved.normalModeRemap),
    getModeColors: mode => colors[mode],
  };
}
