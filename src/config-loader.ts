import { readFileSync } from 'node:fs';
import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
import { z } from 'zod';
import { DEFAULT_KEY_TIMEOUT, DEFAULT_LEADER_KEY } from './constants';
import type { TimeBasedSequenceOpts } from './key-sequencer/strategies/time-based-sequence';
import { PartialPiVimKeysConfigSchema, type PiVimKeysConfig, PiVimKeysConfigSchema } from './schemas/config.schema';
import {
  type AppKeybindingId,
  AppKeybindingSchema,
  CommandKeybindSchema,
  type VimKeysEditorKeybindingId,
  VimKeysEditorKeybindSchema,
} from './schemas/keybind.schema';
import type { VimMode } from './types';
import { partitionVimKeybinds } from './utils/partition-keybinds';
import { PathUtil } from './utils/path.util';

export type ActionBinding =
  | { kind: 'editor'; target: VimKeysEditorKeybindingId }
  | { kind: 'command'; target: string }
  | { kind: 'app'; target: AppKeybindingId }
  | { kind: 'event'; target: string };

export class ConfigLoader {
  private config: PiVimKeysConfig;
  private keyToAppKeybindingMap = new Map<string, ActionBinding>();
  private leaderKeyToAppKeybindingMap = new Map<string, ActionBinding>();

  constructor() {
    this.config = this.defaultConfig;
    this.initializeAppKeybindingMaps();
  }

  get toNormalModeSequence(): TimeBasedSequenceOpts {
    if (this.config.normalModeRemap.type === 'single') {
      return {
        leader: this.config.normalModeRemap.key,
        sequences: [],
        timeout: DEFAULT_KEY_TIMEOUT,
      };
    }
    return {
      leader: this.config.normalModeRemap.firstKey,
      sequences: [this.config.normalModeRemap.secondKey],
      timeout: DEFAULT_KEY_TIMEOUT,
    };
  }

  get leaderKeyAppKeySequences(): TimeBasedSequenceOpts {
    const sequences: string[] = [];
    for (const key of this.leaderKeyToAppKeybindingMap.keys()) {
      sequences.push(key);
    }
    return {
      leader: DEFAULT_LEADER_KEY,
      sequences,
      timeout: DEFAULT_KEY_TIMEOUT,
    };
  }

  get defaultConfig(): PiVimKeysConfig {
    return PiVimKeysConfigSchema.parse({});
  }

  getModeColors(type: VimMode): string {
    return this.config.colors[type];
  }

  getRexModeConfig(): { alwaysShowStatus: boolean } {
    return this.config.rexMode;
  }

  get neovimPane(): PiVimKeysConfig['neovim']['pane'] {
    return this.config.neovim.pane;
  }

  get mouse(): boolean {
    return this.config.mouse;
  }

  getActionKeybindingForKey({ key, leaderKey }: { key: string; leaderKey: boolean }): ActionBinding | undefined {
    if (leaderKey) {
      return this.leaderKeyToAppKeybindingMap.get(key);
    }
    return this.keyToAppKeybindingMap.get(key);
  }

  initializeConfig(ctx: ExtensionContext): { success: boolean; error?: string } {
    try {
      const globalRes = PathUtil.findExtensionConfig({ type: 'global' });
      if (globalRes.exists) {
        const result = this.applyConfigLayer(globalRes.path);
        if (!result.success) return result;
      }

      const projectRes = PathUtil.findExtensionConfig({ type: 'project', cwd: ctx.cwd });
      if (projectRes.exists) return this.applyConfigLayer(projectRes.path);
      return { success: true };
    } finally {
      this.initializeAppKeybindingMaps();
    }
  }

  private applyConfigLayer(path: string): { success: boolean; error?: string } {
    try {
      const raw: unknown = JSON.parse(readFileSync(path, 'utf8'));
      const result = PartialPiVimKeysConfigSchema.safeParse(raw);
      if (!result.success) return { success: false, error: `at path => ${path} \n ${z.prettifyError(result.error)}` };
      const data = result.data;
      this.config = PiVimKeysConfigSchema.parse({
        ...this.config,
        ...data,
        colors: { ...this.config.colors, ...data.colors },
        keybinds: { ...this.config.keybinds, ...data.keybinds },
        neovim: { ...this.config.neovim, ...data.neovim },
        rexMode: { ...this.config.rexMode, ...data.rexMode },
      });
      return { success: true };
    } catch (error) {
      return { success: false, error: `at path => ${path} \n ${error instanceof Error ? error.message : String(error)}` };
    }
  }

  private initializeAppKeybindingMaps() {
    const { leaderMap, directMap } = partitionVimKeybinds(this.config.keybinds);
    const classify = (bindings: typeof directMap): Map<string, ActionBinding> =>
      new Map(
        [...bindings].map(([key, target]): [string, ActionBinding] => {
          const editor = VimKeysEditorKeybindSchema.safeParse(target);
          if (editor.success) return [key, { kind: 'editor', target: editor.data }];
          const command = CommandKeybindSchema.safeParse(target);
          if (command.success) return [key, { kind: 'command', target: command.data }];
          const app = AppKeybindingSchema.safeParse(target);
          if (app.success) return [key, { kind: 'app', target: app.data }];
          return [key, { kind: 'event', target }];
        }),
      );
    this.leaderKeyToAppKeybindingMap = classify(leaderMap);
    this.keyToAppKeybindingMap = classify(directMap);
  }
}
