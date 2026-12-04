import { afterEach, beforeEach, expect, it, spyOn } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import * as mini from '@0xkahi/pi-vim-keys/mini';
import type { Theme } from '@earendil-works/pi-coding-agent';
import { getKeybindings, KeybindingsManager, setKeybindings, TUI_KEYBINDINGS, TuiMainScreen } from '@earendil-works/pi-tui';
import { crayon } from '../src/utils/crayon.util';

const { PiMiniVim, MiniVimConfigSchema, VimKeybindSchema } = mini;
const theme = {
  fg: (_name: string, text: string) => text,
  bg: (_name: string, text: string) => text,
} as unknown as Theme;
let root: string;
let cwd: string;
let globalPath: string;
let projectPath: string;
let priorAgentDir: string | undefined;
let priorKeybindings: ReturnType<typeof getKeybindings>;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'mini-vim-factory-'));
  cwd = join(root, 'project');
  const agentDir = join(root, 'agent');
  globalPath = join(agentDir, 'extensions', 'pi-vim-keys', 'config.json');
  projectPath = join(cwd, '.pi', 'extensions', 'pi-vim-keys', 'config.json');
  mkdirSync(dirname(globalPath), { recursive: true });
  mkdirSync(dirname(projectPath), { recursive: true });
  priorAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;
  priorKeybindings = getKeybindings();
  setKeybindings(new KeybindingsManager(TUI_KEYBINDINGS));
});

afterEach(() => {
  if (priorAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = priorAgentDir;
  setKeybindings(priorKeybindings);
  rmSync(root, { recursive: true, force: true });
});

function context() {
  const terminal = { rows: 8, columns: 80, write() {}, on() {}, off() {}, hideCursor() {}, showCursor() {} };
  const tui = new TuiMainScreen(terminal as unknown as ConstructorParameters<typeof TuiMainScreen>[0], false);
  return { tui, theme, cwd };
}

function coloredLabel(label: string, color: string) {
  return crayon.reverseVideo(crayon.colorize(label, { fg: color }));
}

it('creates an editor and input from the same context and resolved settings', () => {
  const remap = { type: 'sequence', firstKey: 'k', secondKey: 'j' } as const;
  writeFileSync(globalPath, JSON.stringify({ colors: { insert: '#111111', normal: '#123456' } }));
  writeFileSync(projectPath, JSON.stringify({ colors: { insert: '#222222' }, normalModeRemap: remap }));
  const config = MiniVimConfigSchema.parse({ colors: { insert: '#345678' } });
  const factory: mini.MiniVimFactory = PiMiniVim.create({ ...context(), config });
  expect(factory.configErrors).toEqual([]);
  expect(factory.config.colors.normal).toBe('#123456');
  expect(factory.config.colors.insert).toBe('#345678');
  expect(factory.config.normalModeRemap).toEqual(remap);

  const editor = factory.createEditor({ initialMode: 'insert' });
  const input = factory.createInput({ initialMode: 'insert' });
  expect(editor.render(40).at(-1)).toContain(coloredLabel(' INSERT ', '#345678'));
  for (const control of [editor, input]) {
    expect(control.handleEscape()).toBe(false);
    expect(control.handleInput('k')).toBe(true);
    expect(control.handleInput('j')).toBe(true);
    expect(control.getMode()).toBe('normal');
    expect(control.getExpandedText()).toBe('');
  }
});

it('resolves config per factory and defaults cwd to process.cwd()', () => {
  const { tui, theme } = context();
  const currentDir = spyOn(process, 'cwd').mockReturnValue(cwd);
  try {
    writeFileSync(projectPath, JSON.stringify({ colors: { normal: '#111111' } }));
    const before = PiMiniVim.create({ tui, theme });
    writeFileSync(projectPath, JSON.stringify({ colors: { normal: '#222222' } }));
    const after = PiMiniVim.create({ tui, theme });

    expect(before.config.colors.normal).toBe('#111111');
    expect(after.config.colors.normal).toBe('#222222');
    expect(before.createEditor().render(40).at(-1)).toContain(coloredLabel(' NORMAL ', '#111111'));
    expect(after.createEditor().render(40).at(-1)).toContain(coloredLabel(' NORMAL ', '#222222'));
  } finally {
    currentDir.mockRestore();
  }
});

it('throws for invalid developer overrides', () => {
  expect(() => PiMiniVim.create({ ...context(), config: { colors: { insert: 'not-a-color' } } })).toThrow(/Invalid color format/);
});

it('exposes project config errors and falls back to the valid global layer', () => {
  writeFileSync(globalPath, JSON.stringify({ colors: { normal: '#123456' } }));
  writeFileSync(projectPath, '{');
  const factory = PiMiniVim.create(context());

  expect(factory.configErrors).toEqual([{ path: projectPath, message: expect.stringMatching(/.+/) }]);
  expect(factory.config.colors.normal).toBe('#123456');
});

it('imports through the package subpath without an extension registration export', () => {
  expect(Object.keys(mini).sort()).toEqual(['MiniVimConfigSchema', 'MiniVimEditor', 'MiniVimInput', 'PiMiniVim', 'VimKeybindSchema']);
});

it('validates keybinds through the exported schema', () => {
  expect(VimKeybindSchema.safeParse('<leader>s').success).toBe(true);
  expect(VimKeybindSchema.safeParse('<leader>gc').success).toBe(true);
  expect(VimKeybindSchema.safeParse('ctrl+k').success).toBe(true);
  expect(VimKeybindSchema.safeParse('gg').success).toBe(false);
  expect(VimKeybindSchema.safeParse('<leader>').success).toBe(false);
});
