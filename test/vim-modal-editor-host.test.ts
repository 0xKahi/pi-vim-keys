import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { EventEmitter, once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import type { ExtensionAPI, Theme } from '@earendil-works/pi-coding-agent';
import { type EditorTheme, getKeybindings, KeybindingsManager, setKeybindings, type TUI, TUI_KEYBINDINGS } from '@earendil-works/pi-tui';
import extension from '../src';
import { ConfigLoader } from '../src/config-loader';
import { PiVimKeysConfigSchema } from '../src/schemas/config.schema';
import { VimModalEditor } from '../src/vim-modal-editor';

const identity = (text: string) => text;
const editorTheme: EditorTheme = {
  borderColor: identity,
  selectList: { selectedPrefix: identity, selectedText: identity, description: identity, scrollInfo: identity, noMatch: identity },
};

function makeEditor(keybindings = new KeybindingsManager(TUI_KEYBINDINGS), hardwareCursor = false, config = new ConfigLoader()) {
  const writes: string[] = [];
  const tui = {
    terminal: { rows: 24, columns: 80, write: (text: string) => writes.push(text) },
    getShowHardwareCursor: () => hardwareCursor,
    requestRender: () => {},
  } as unknown as TUI;
  setKeybindings(keybindings);
  const emitEvent = mock(() => {});
  const runCommand = mock((_target: string) => {});
  const editor = new VimModalEditor(tui, editorTheme, keybindings as ConstructorParameters<typeof VimModalEditor>[2], {
    config,
    getTheme: () => ({ bg: (_name: string, text: string) => text }) as Theme,
    emitEvent,
    runCommand,
  });
  return { editor, writes, tui, emitEvent, runCommand };
}

let previousKeybindings: KeybindingsManager;
beforeEach(() => {
  previousKeybindings = getKeybindings();
});
afterEach(() => {
  setKeybindings(previousKeybindings);
});

it('appends only to the live editor during generation and disconnects on session switch', async () => {
  const dir = mkdtempSync('/tmp/pi-vim-host-');
  const previous = { REX_BIN_DIR: process.env.REX_BIN_DIR, REX_BLOCK: process.env.REX_BLOCK, PI_VIM_KEYS_SOCKET: process.env.PI_VIM_KEYS_SOCKET };
  const lifecycle = new EventEmitter();
  const events = new EventEmitter();
  const { tui } = makeEditor();
  let factory: (...args: unknown[]) => VimModalEditor;
  const editor = () => factory(tui, editorTheme, getKeybindings());
  const sendUserMessage = mock();
  const sendMessage = mock();
  const ctx = {
    isIdle: () => false,
    cwd: dir,
    ui: {
      theme: { fg: (_: string, s: string) => s },
      notify: mock(),
      setStatus: mock(),
      getEditorComponent: () => factory,
      setEditorComponent(create: typeof factory) {
        factory = create;
      },
    },
  };
  try {
    writeFileSync(
      `${dir}/rex`,
      `#!/bin/sh
echo "$8" > "$REX_BIN_DIR/invitation"
echo '{"block_ids":["block:nvim"]}'
`,
      { mode: 0o700 },
    );
    process.env.REX_BIN_DIR = dir;
    process.env.REX_BLOCK = 'block:pi';
    delete process.env.PI_VIM_KEYS_SOCKET;
    extension({ events, sendUserMessage, sendMessage, on: lifecycle.on.bind(lifecycle) } as unknown as ExtensionAPI);
    lifecycle.emit('session_start', {}, ctx);
    const invitation = `${dir}/invitation`;
    expect(existsSync(invitation)).toBeFalse();
    events.emit('pi.vimKeys.event:nvim.open');
    for (let i = 0; i < 100 && !existsSync(invitation); i++) await Bun.sleep(10);
    const socket = createConnection(readFileSync(invitation, 'utf8').trim().slice('PI_VIM_KEYS_SOCKET='.length));
    socket.write('{"type":"hello","version":2,"role":"nvim","block":"block:nvim"}\n');
    await once(socket, 'data');
    const append = async (id: number, text: string) => {
      socket.write(`${JSON.stringify({ type: 'append', id, text })}\n`);
      const [reply] = await once(socket, 'data');
      return JSON.parse(reply.toString());
    };
    expect(await append(1, 'too early')).toMatchObject({ type: 'rejected', id: 1 });
    const first = editor();
    expect(await append(2, 'first')).toEqual({ type: 'accepted', id: 2 });
    expect(first.getText()).toBe('first');
    const second = editor();
    second.onSubmit = mock();
    expect(await append(3, 'unsafe\x1b[2J')).toMatchObject({ type: 'rejected', id: 3 });
    expect(await append(4, 'second')).toEqual({ type: 'accepted', id: 4 });
    expect(first.getText()).toBe('first');
    expect(second.getText()).toBe('second');
    factory = () => first;
    expect(await append(5, 'hidden')).toMatchObject({ type: 'rejected', id: 5 });
    expect(second.getText()).toBe('second');
    expect(second.onSubmit).not.toHaveBeenCalled();
    expect(sendUserMessage).not.toHaveBeenCalled();
    expect(sendMessage).not.toHaveBeenCalled();
    expect(events.listenerCount('pi.vimKeys.event:nvim.paste')).toBe(0);
    const closed = once(socket, 'close');
    lifecycle.emit('session_start', {}, ctx);
    await closed;
    const third = editor();
    expect(third.render(50)[0]).not.toContain('NVIM');
    events.emit('pi.vimKeys.event:nvim.paste');
    expect(third.getText()).toBe('');
    expect(events.listenerCount('pi.vimKeys.event:nvim.open')).toBe(1);
    lifecycle.emit('session_shutdown');
    rmSync(invitation);
    events.emit('pi.vimKeys.event:nvim.open');
    expect(existsSync(invitation)).toBeFalse();
  } finally {
    lifecycle.emit('session_shutdown');
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('Neovim event bindings', () => {
  class NvimConfig extends ConfigLoader {
    override get defaultConfig() {
      return PiVimKeysConfigSchema.parse({ keybinds: { '<leader>o': 'pi.vimKeys.event:nvim.open' } });
    }
  }

  it('only emits open when configured in normal mode', () => {
    for (const config of [new ConfigLoader(), new NvimConfig()]) {
      const { editor, emitEvent } = makeEditor(undefined, false, config);
      editor.handleInput(' ');
      editor.handleInput('o');
      if (config instanceof NvimConfig) expect(emitEvent).toHaveBeenCalledWith('pi.vimKeys.event:nvim.open', '');
      else expect(emitEvent).not.toHaveBeenCalled();
    }
  });
});

describe('normal-mode submit', () => {
  it('submits with Enter by default', () => {
    const { editor } = makeEditor();
    editor.setText('prompt');
    editor.onSubmit = mock(() => {});

    expect(editor.modeLabel).toBe(' NORMAL ');
    editor.handleInput('\r');

    expect(editor.onSubmit).toHaveBeenCalledTimes(1);
    expect(editor.onSubmit).toHaveBeenCalledWith('prompt');
  });

  it('submits with the configured key instead of Enter', () => {
    const { editor } = makeEditor(new KeybindingsManager(TUI_KEYBINDINGS, { 'tui.input.submit': 'ctrl+s' }));
    editor.setText('remapped prompt');
    editor.onSubmit = mock(() => {});

    expect(editor.modeLabel).toBe(' NORMAL ');
    editor.handleInput('\r');
    expect(editor.onSubmit).not.toHaveBeenCalled();
    editor.handleInput('\x13');

    expect(editor.onSubmit).toHaveBeenCalledTimes(1);
    expect(editor.onSubmit).toHaveBeenCalledWith('remapped prompt');
  });
});

describe('command keybind dispatch', () => {
  const target = 'pi.vimKeys.command:mcp login';
  class CommandConfig extends ConfigLoader {
    override get defaultConfig() {
      return PiVimKeysConfigSchema.parse({ keybinds: { 'ctrl+e': target, '<leader>m': target } });
    }
  }

  it.each([
    ['direct', ['\x05']],
    ['leader', [' ', 'm']],
  ])('runs a %s command binding in normal mode without changing the editor or emitting an event', (_binding, keys) => {
    const { editor, emitEvent, runCommand } = makeEditor(undefined, false, new CommandConfig());
    editor.setText('keep this draft');
    editor.handleInput('0');
    const cursor = editor.getCursor();

    for (const key of keys) editor.handleInput(key);

    expect(runCommand).toHaveBeenCalledTimes(1);
    expect(runCommand).toHaveBeenCalledWith(target);
    expect(emitEvent).not.toHaveBeenCalled();
    expect(editor.getText()).toBe('keep this draft');
    expect(editor.getCursor()).toEqual(cursor);
    expect(editor.modeLabel).toBe(' NORMAL ');
  });

  it('does not dispatch command bindings in insert mode', () => {
    const { editor, emitEvent, runCommand } = makeEditor(undefined, false, new CommandConfig());
    editor.handleInput('i');
    editor.handleInput('\x05');
    editor.handleInput(' ');
    editor.handleInput('m');

    expect(runCommand).not.toHaveBeenCalled();
    expect(emitEvent).not.toHaveBeenCalled();
    expect(editor.getText()).toBe(' m');
    expect(editor.modeLabel).toBe(' INSERT ');
  });
});

describe('insert-mode Escape', () => {
  function makeInterruptibleEditor(config?: ConfigLoader) {
    const keybindings = new KeybindingsManager({ ...TUI_KEYBINDINGS, 'app.interrupt': { defaultKeys: 'escape' } });
    const { editor } = makeEditor(keybindings, false, config);
    editor.onEscape = mock(() => {});
    editor.handleInput('i');
    expect(editor.modeLabel).toBe(' INSERT ');
    return editor;
  }

  it('still reaches CustomEditor with a kj remap', () => {
    const editor = makeInterruptibleEditor(
      new (class extends ConfigLoader {
        override get toNormalModeSequence(): ConfigLoader['toNormalModeSequence'] {
          return { ...super.toNormalModeSequence, leader: 'k', sequences: ['j'] };
        }
      })(),
    );

    editor.handleInput('\x1b');

    expect(editor.onEscape).toHaveBeenCalledTimes(1);
    expect(editor.modeLabel).toBe(' INSERT ');
  });

  it('leaves insert without invoking CustomEditor when Escape is the remap', () => {
    const editor = makeInterruptibleEditor();

    editor.handleInput('\x1b');

    expect(editor.onEscape).not.toHaveBeenCalled();
    expect(editor.modeLabel).toBe(' NORMAL ');
  });
});

it('main editor reclaims its cursor shape', () => {
  const { editor, writes, tui } = makeEditor(undefined, true);

  editor.focused = true;
  expect(editor.focused).toBe(true);
  editor.focused = false;
  expect(editor.focused).toBe(false);
  tui.terminal.write('\x1b[6 q');
  editor.focused = true;
  expect(editor.focused).toBe(true);

  expect(writes).toEqual(['\x1b[2 q', '\x1b[0 q', '\x1b[6 q', '\x1b[2 q']);
});
