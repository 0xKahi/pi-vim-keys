import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { MiniVimConfigSchema } from '../src/config/mini-vim-config.schema';
import { normalModeRemapToSequence, resolveVimConfig, toVimEngineConfig } from '../src/config/resolve-vim-config';
import { DEFAULT_KEY_TIMEOUT } from '../src/constants';
import { DEFAULT_MODE_COLORS, PartialPiVimKeysConfigSchema, PiVimKeysConfigSchema } from '../src/schemas/config.schema';

const defaults = PiVimKeysConfigSchema.parse({});
const escapeRemap = { type: 'single', key: 'escape' } as const;
const kj = { type: 'sequence', firstKey: 'k', secondKey: 'j' } as const;

function writeConfig(path: string, value: unknown) {
  writeFileSync(path, JSON.stringify(value));
}

describe('resolveVimConfig', () => {
  let root: string;
  let agentDir: string;
  let cwd: string;
  let globalPath: string;
  let projectPath: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'mini-vim-config-'));
    agentDir = join(root, 'agent');
    cwd = join(root, 'project');
    globalPath = join(agentDir, 'extensions', 'pi-vim-keys', 'config.json');
    projectPath = join(cwd, '.pi', 'extensions', 'pi-vim-keys', 'config.json');
    mkdirSync(dirname(globalPath), { recursive: true });
    mkdirSync(dirname(projectPath), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('uses defaults on a fresh install', () => {
    expect(resolveVimConfig({ cwd, agentDir })).toEqual({
      config: { colors: defaults.colors, normalModeRemap: escapeRemap, mouse: true },
      errors: [],
    });
  });

  it('does not mutate shared defaults when applying sparse parsed overrides', () => {
    const original = { ...DEFAULT_MODE_COLORS };
    const overrides = PartialPiVimKeysConfigSchema.parse({ colors: { normal: '#445566' } });
    writeConfig(globalPath, { colors: { insert: '#112233' } });
    expect(resolveVimConfig({ cwd, agentDir, overrides }).config.colors).toEqual({ ...original, insert: '#112233', normal: '#445566' });
    expect(DEFAULT_MODE_COLORS).toEqual(original);
    rmSync(globalPath);
    expect(resolveVimConfig({ cwd, agentDir }).config.colors).toEqual(original);
  });

  it('uses the global remap and adapts it to the engine', () => {
    writeConfig(globalPath, { normalModeRemap: kj });
    const { config, errors } = resolveVimConfig({ cwd, agentDir });
    expect(errors).toEqual([]);
    expect(config.normalModeRemap).toEqual(kj);
    const engine = toVimEngineConfig(config);
    expect(engine.toNormalModeSequence).toEqual({ leader: 'k', sequences: ['j'], timeout: DEFAULT_KEY_TIMEOUT });
    expect(engine.getModeColors('insert')).toBe(defaults.colors.insert);
  });

  it('lets project settings override global settings', () => {
    writeConfig(globalPath, { colors: { insert: '#111111' } });
    writeConfig(projectPath, { colors: { insert: '#222222' } });
    expect(resolveVimConfig({ cwd, agentDir }).config.colors.insert).toBe('#222222');
  });

  it('uses the explicit cwd instead of the process cwd when provided', () => {
    const otherCwd = join(root, 'other');
    const otherPath = join(otherCwd, '.pi', 'extensions', 'pi-vim-keys', 'config.json');
    mkdirSync(dirname(otherPath), { recursive: true });
    writeConfig(projectPath, { colors: { insert: '#222222' } });
    writeConfig(otherPath, { colors: { insert: '#111111' } });

    const processCwd = spyOn(process, 'cwd').mockReturnValue(otherCwd);
    try {
      expect(resolveVimConfig({ cwd, agentDir }).config.colors.insert).toBe('#222222');
      expect(resolveVimConfig({ agentDir }).config.colors.insert).toBe('#111111');
    } finally {
      processCwd.mockRestore();
    }
  });

  it('uses developer overrides over both user layers', () => {
    writeConfig(globalPath, { colors: { normal: '#111111' } });
    writeConfig(projectPath, { colors: { normal: '#222222' } });
    expect(resolveVimConfig({ cwd, agentDir, overrides: { colors: { normal: '#333333' } } }).config.colors.normal).toBe('#333333');
  });

  it.each([
    { keybinds: { '<leader>m': 'app.model.select' }, rexMode: { alwaysShowStatus: true } },
    { keybinds: false, rexMode: { alwaysShowStatus: 'invalid' }, extra: true },
  ])('ignores settings that do not apply to mini controls: %j', unrelated => {
    writeConfig(globalPath, { ...unrelated, colors: { insert: '#111111' }, normalModeRemap: kj });
    expect(resolveVimConfig({ cwd, agentDir })).toEqual({
      config: { colors: { ...defaults.colors, insert: '#111111' }, normalModeRemap: kj, mouse: true },
      errors: [],
    });
  });

  it('merges partial colors mode by mode', () => {
    writeConfig(globalPath, { colors: { visual: '#111111' } });
    const { config } = resolveVimConfig({ cwd, agentDir, overrides: { colors: { insert: '#333333', visual: undefined } } });
    expect(config.colors).toEqual({ ...defaults.colors, visual: '#111111', insert: '#333333' });
  });

  it('replaces the whole remap when a single key overrides a sequence', () => {
    writeConfig(globalPath, { normalModeRemap: kj });
    const { config } = resolveVimConfig({ cwd, agentDir, overrides: { normalModeRemap: escapeRemap } });
    expect(config.normalModeRemap).toEqual(escapeRemap);
    expect(normalModeRemapToSequence(config.normalModeRemap)).toEqual({ leader: 'escape', sequences: [], timeout: DEFAULT_KEY_TIMEOUT });
  });

  it('skips broken project JSON and returns its error without a UI dependency', () => {
    writeConfig(globalPath, { colors: { insert: '#111111' } });
    writeFileSync(projectPath, '{');
    const { config, errors } = resolveVimConfig({ cwd, agentDir });
    expect(config.colors.insert).toBe('#111111');
    expect(errors).toEqual([{ path: projectPath, message: expect.stringMatching(/.+/) }]);
  });

  it('skips whole invalid layers, reports validation errors, and still applies overrides', () => {
    writeConfig(globalPath, { colors: { normal: 'green', insert: '#111111' } });
    writeConfig(projectPath, { colors: { insert: '#222222' }, normalModeRemap: { type: 'sequence', firstKey: 'k' } });
    const { config, errors } = resolveVimConfig({ cwd, agentDir, overrides: { colors: { normal: '#333333' } } });
    expect(config).toEqual({ colors: { ...defaults.colors, normal: '#333333' }, normalModeRemap: escapeRemap, mouse: true });
    expect(errors).toEqual([
      { path: globalPath, message: expect.stringMatching(/Invalid color format[\s\S]*colors\.normal/) },
      { path: projectPath, message: expect.stringMatching(/normalModeRemap/) },
    ]);
  });

  it('throws a descriptive error for invalid developer overrides', () => {
    expect(() => resolveVimConfig({ cwd, agentDir, overrides: { colors: { insert: 'green' } } })).toThrow(/Invalid color format/);
  });

  it('rereads config files on each resolution without mutating earlier results', () => {
    writeConfig(projectPath, { colors: { insert: '#111111' } });
    const first = resolveVimConfig({ cwd, agentDir });
    writeConfig(projectPath, { colors: { insert: '#222222' } });
    const second = resolveVimConfig({ cwd, agentDir });
    expect(first.config.colors.insert).toBe('#111111');
    expect(second.config.colors.insert).toBe('#222222');
  });

  it('exports a schema with sparse output suitable for use as overrides', () => {
    const settings = { colors: { insert: '#00FF00' }, normalModeRemap: kj };
    const overrides = MiniVimConfigSchema.parse(settings);
    expect(overrides).toEqual(settings);
    writeConfig(globalPath, { colors: { normal: '#111111' } });
    expect(resolveVimConfig({ cwd, agentDir, overrides })).toEqual({
      config: { colors: { ...defaults.colors, normal: '#111111', insert: '#00FF00' }, normalModeRemap: kj, mouse: true },
      errors: [],
    });
  });

  it('defaults mouse to true and keeps layers sparse', () => {
    expect(resolveVimConfig({ cwd, agentDir }).config.mouse).toBe(true);
    expect(MiniVimConfigSchema.parse({})).toEqual({});
    writeConfig(globalPath, { mouse: false });
    writeConfig(projectPath, { colors: { insert: '#222222' } });
    expect(resolveVimConfig({ cwd, agentDir }).config.mouse).toBe(false);
  });

  it('applies mouse with project and override precedence', () => {
    writeConfig(globalPath, { mouse: true });
    writeConfig(projectPath, { mouse: false });
    expect(resolveVimConfig({ cwd, agentDir }).config.mouse).toBe(false);
    expect(resolveVimConfig({ cwd, agentDir, overrides: { mouse: true } }).config.mouse).toBe(true);
    writeConfig(globalPath, { mouse: false });
    writeConfig(projectPath, {});
    expect(resolveVimConfig({ cwd, agentDir, overrides: {} }).config.mouse).toBe(false);
  });

  it('skips layers with invalid mouse values and rejects invalid overrides', () => {
    writeConfig(globalPath, { mouse: false });
    writeConfig(projectPath, { mouse: 'true', colors: { insert: '#222222' } });
    const { config, errors } = resolveVimConfig({ cwd, agentDir });
    expect(config.mouse).toBe(false);
    expect(config.colors.insert).toBe(defaults.colors.insert);
    expect(errors).toEqual([{ path: projectPath, message: expect.stringMatching(/mouse/) }]);
    expect(MiniVimConfigSchema.safeParse({ mouse: 'false' }).success).toBe(false);
    expect(MiniVimConfigSchema.parse({ mouse: false })).toEqual({ mouse: false });
    expect(() => resolveVimConfig({ cwd, agentDir, overrides: { mouse: 'no' } as never })).toThrow();
  });

  it('freezes the resolved config and snapshots colors in toVimEngineConfig', () => {
    const { config } = resolveVimConfig({ cwd, agentDir, overrides: { colors: { insert: '#111111' } } });
    expect(Object.isFrozen(config)).toBe(true);
    expect(Object.isFrozen(config.colors)).toBe(true);
    expect(Object.isFrozen(config.normalModeRemap)).toBe(true);

    const mutable = {
      colors: { ...config.colors },
      normalModeRemap: { ...config.normalModeRemap },
      mouse: config.mouse,
    };
    const engineConfig = toVimEngineConfig(mutable);
    mutable.colors.insert = '#999999';
    expect(engineConfig.getModeColors('insert')).toBe('#111111');
  });
});
