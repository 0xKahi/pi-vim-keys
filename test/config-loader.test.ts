import { afterEach, describe, expect, it, spyOn } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
import { ConfigLoader } from '../src/config-loader';
import { DEFAULT_MODE_COLORS } from '../src/schemas/config.schema';
import { PathUtil } from '../src/utils/path.util';

const ctx = { cwd: '/project' } as ExtensionContext;
let configDir: string | undefined;
let findFileSpy: ReturnType<typeof spyOn<typeof PathUtil, 'findFile'>> | undefined;

function prepareLayers(globalConfig: string, projectConfig: string) {
  configDir = mkdtempSync(join(tmpdir(), 'pi-vim-keys-config-'));
  const globalPath = join(configDir, 'global.json');
  const projectPath = join(configDir, 'project.json');
  writeFileSync(globalPath, globalConfig);
  writeFileSync(projectPath, projectConfig);
  findFileSpy = spyOn(PathUtil, 'findFile')
    .mockReturnValueOnce({ exists: true, path: globalPath })
    .mockReturnValueOnce({ exists: true, path: projectPath });
  return { loader: new ConfigLoader(), globalPath, projectPath };
}

function loadLayers(globalConfig: unknown, projectConfig: unknown): ConfigLoader {
  const { loader } = prepareLayers(JSON.stringify(globalConfig), JSON.stringify(projectConfig));
  expect(loader.initializeConfig(ctx)).toEqual({ success: true });
  return loader;
}

afterEach(() => {
  findFileSpy?.mockRestore();
  findFileSpy = undefined;
  if (configDir) rmSync(configDir, { recursive: true, force: true });
  configDir = undefined;
});

describe('ConfigLoader layering and failures', () => {
  it('keeps sparse project colors from resetting global colors', () => {
    const loader = loadLayers({ colors: { insert: '#112233' } }, { colors: { normal: '#445566' } });
    for (const mode of Object.keys(DEFAULT_MODE_COLORS) as (keyof typeof DEFAULT_MODE_COLORS)[]) {
      expect(loader.getModeColors(mode)).toBe(mode === 'insert' ? '#112233' : mode === 'normal' ? '#445566' : DEFAULT_MODE_COLORS[mode]);
    }
  });

  it.each(['global', 'project'] as const)('reports malformed %s JSON without throwing', layer => {
    const { loader, globalPath, projectPath } = prepareLayers(layer === 'global' ? '{' : '{}', layer === 'project' ? '{' : '{}');
    const result = loader.initializeConfig(ctx);
    expect(result.success).toBe(false);
    expect(result.error).toContain(layer === 'global' ? globalPath : projectPath);
    expect(loader.getModeColors('insert')).toBe(DEFAULT_MODE_COLORS.insert);
  });

  it('reports read errors without throwing', () => {
    const { loader, globalPath } = prepareLayers('{}', '{}');
    rmSync(globalPath);
    const result = loader.initializeConfig(ctx);
    expect(result.success).toBe(false);
    expect(result.error).toContain(globalPath);
  });

  it.each(['{', '{"colors":{"normal":"invalid"}}'])('retains global bindings after a broken project layer: %s', project => {
    const { loader, projectPath } = prepareLayers(
      JSON.stringify({ keybinds: { 'ctrl+w': 'app.interrupt', '<leader>e': 'pi.vimKeys.event:test' } }),
      project,
    );
    const result = loader.initializeConfig(ctx);
    expect(result.success).toBe(false);
    expect(result.error).toContain(projectPath);
    expect(loader.getActionKeybindingForKey({ key: 'ctrl+w', leaderKey: false })).toEqual({ kind: 'app', target: 'app.interrupt' });
    expect(loader.getActionKeybindingForKey({ key: 'e', leaderKey: true })).toEqual({ kind: 'event', target: 'pi.vimKeys.event:test' });
    expect(loader.leaderKeyAppKeySequences.sequences).toEqual(['e']);
  });

  it('preclassifies command bindings', () => {
    const loader = loadLayers({}, { keybinds: { '<leader>m': 'pi.vimKeys.command:mcp login' } });
    expect(loader.getActionKeybindingForKey({ key: 'm', leaderKey: true })).toEqual({ kind: 'command', target: 'pi.vimKeys.command:mcp login' });
  });
});

describe('ConfigLoader Neovim pane', () => {
  it('defaults to right and merges explicit settings by layer', () => {
    expect(new ConfigLoader().neovimPane).toBe('right');
    const global = { neovim: { pane: 'left' } };
    expect(loadLayers(global, { neovim: {} }).neovimPane).toBe('left');
    expect(loadLayers(global, { neovim: { pane: 'right' } }).neovimPane).toBe('right');
  });
});

describe('ConfigLoader rex-mode config', () => {
  it('defaults alwaysShowStatus to false', () => {
    expect(new ConfigLoader().getRexModeConfig()).toEqual({ alwaysShowStatus: false });
  });

  it.each([{}, { rexMode: {} }])('retains the global status option with project config %j', projectConfig => {
    const loader = loadLayers({ rexMode: { alwaysShowStatus: true } }, projectConfig);
    expect(loader.getRexModeConfig()).toEqual({ alwaysShowStatus: true });
  });

  it('lets the project explicitly disable the global status option', () => {
    const loader = loadLayers({ rexMode: { alwaysShowStatus: true } }, { rexMode: { alwaysShowStatus: false } });
    expect(loader.getRexModeConfig()).toEqual({ alwaysShowStatus: false });
  });
});

describe('ConfigLoader mouse config', () => {
  it('defaults to true when missing from layers', () => {
    expect(new ConfigLoader().mouse).toBe(true);
    expect(loadLayers({}, {}).mouse).toBe(true);
  });

  it('keeps an explicit false through a layer that omits it', () => {
    expect(loadLayers({ mouse: false }, {}).mouse).toBe(false);
  });

  it('lets the project override the global value', () => {
    expect(loadLayers({ mouse: true }, { mouse: false }).mouse).toBe(false);
    expect(loadLayers({ mouse: false }, { mouse: true }).mouse).toBe(true);
  });

  it('rejects non-boolean values', () => {
    const { loader, globalPath } = prepareLayers('{"mouse":"false"}', '{}');
    const result = loader.initializeConfig(ctx);
    expect(result.success).toBe(false);
    expect(result.error).toContain(globalPath);
    expect(loader.mouse).toBe(true);
  });
});

describe('ConfigLoader editor keybindings', () => {
  it('has no default bindings or injected leader sequences', () => {
    const loader = new ConfigLoader();
    expect(loader.getActionKeybindingForKey({ key: 'ctrl+w', leaderKey: false })).toBeUndefined();
    expect(loader.leaderKeyAppKeySequences.sequences).toEqual([]);
  });

  it('lets project keybinds override global bindings', () => {
    const loader = loadLayers({ keybinds: { 'ctrl+w': 'app.model.select' } }, { keybinds: { 'ctrl+w': 'pi.vimKeys.altScreenMode' } });
    expect(loader.getActionKeybindingForKey({ key: 'ctrl+w', leaderKey: false })).toEqual({ kind: 'editor', target: 'pi.vimKeys.altScreenMode' });
  });

  it('retains global bindings when the project omits them', () => {
    const loader = loadLayers({ keybinds: { 'alt+s': 'pi.vimKeys.altScreenMode' } }, {});
    expect(loader.getActionKeybindingForKey({ key: 'alt+s', leaderKey: false })).toEqual({ kind: 'editor', target: 'pi.vimKeys.altScreenMode' });
  });

  it('registers leader sequences for editor actions alongside app actions', () => {
    const loader = loadLayers({}, { keybinds: { '<leader>oe': 'pi.vimKeys.altScreenMode', '<leader>n': 'app.session.new' } });
    expect(loader.leaderKeyAppKeySequences.leader).toBe('space');
    expect(loader.leaderKeyAppKeySequences.sequences).toEqual(['oe', 'n']);
    expect(loader.getActionKeybindingForKey({ key: 'oe', leaderKey: true })).toEqual({ kind: 'editor', target: 'pi.vimKeys.altScreenMode' });
  });
});
