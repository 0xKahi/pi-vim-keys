import { describe, expect, mock, test } from 'bun:test';
import type { ExecFileException } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type RexStatusState, type RexStatusTheme, RexUtil } from '../src/rex-mode/rex.util';

const rexBinary = '/rex/bin/rex';
const env = { REX_BLOCK: 'block:123' };
type RexExecFile = NonNullable<Parameters<typeof RexUtil.resolveBlockOwner>[3]>;

function fakeExec(stdout: string, stderr = '', error: ExecFileException | null = null) {
  return mock<RexExecFile>((_file, _args, _options, callback) => callback(error, stdout, stderr));
}

describe('RexUtil.resolveBlockOwner', () => {
  test('passes the abort signal to inspect and handles cancellation', async () => {
    const controller = new AbortController();
    const exec = mock<RexExecFile>((_file, _args, options, callback) => {
      options.signal?.addEventListener('abort', () => callback(Object.assign(new Error('Aborted'), { code: 'ABORT_ERR' }), '', ''), { once: true });
    });
    const result = RexUtil.resolveBlockOwner(rexBinary, env, controller.signal, exec);
    expect(exec.mock.calls[0]?.[2]).toEqual({ env, shell: false, signal: controller.signal, timeout: 5_000 });
    controller.abort();
    expect(await result).toBeUndefined();
  });

  test('looks up the owner with a shell-free inspect and a five-second timeout', async () => {
    const exec = fakeExec('{"block":{"owner":"client:123"}}');

    expect(await RexUtil.resolveBlockOwner(rexBinary, env, undefined, exec)).toBe('client:123');
    expect(exec.mock.calls[0]?.slice(0, 3)).toEqual([
      rexBinary,
      ['block', 'inspect', 'block:123', '--json'],
      { env, shell: false, signal: undefined, timeout: 5_000 },
    ]);
  });

  test.each([
    '{"block":{}}',
    '{"block":{"owner":""}}',
    '{"block":{"owner":42}}',
    'not json',
  ])('returns undefined with unusable output: %s', async stdout => {
    expect(await RexUtil.resolveBlockOwner(rexBinary, env, undefined, fakeExec(stdout))).toBeUndefined();
  });

  test('ignores otherwise valid output on a nonzero exit', async () => {
    const exec = fakeExec('{"block":{"owner":"client:123"}}', '', { name: 'Error', message: 'failed', code: 1 });
    expect(await RexUtil.resolveBlockOwner(rexBinary, env, undefined, exec)).toBeUndefined();
  });

  test('returns undefined if exec throws', async () => {
    const exec: RexExecFile = () => {
      throw new Error('spawn failed');
    };
    expect(await RexUtil.resolveBlockOwner(rexBinary, env, undefined, exec)).toBeUndefined();
  });

  test('skips inspect without a block ID', async () => {
    const exec = fakeExec('');
    expect(await RexUtil.resolveBlockOwner(rexBinary, {}, undefined, exec)).toBeUndefined();
    expect(exec).not.toHaveBeenCalled();
  });
});

describe('RexUtil.runPaste', () => {
  test('passes the abort signal and timeout to paste and handles cancellation', async () => {
    const controller = new AbortController();
    const exec = mock<RexExecFile>((_file, _args, options, callback) => {
      options.signal?.addEventListener('abort', () => callback(Object.assign(new Error('Aborted'), { code: 'ABORT_ERR' }), '', ''), { once: true });
    });
    const result = RexUtil.runPaste(rexBinary, env, undefined, controller.signal, exec);
    expect(exec.mock.calls[0]?.[2]).toEqual({ env, shell: false, signal: controller.signal, timeout: 30_000 });
    controller.abort();
    expect(await result).toEqual({ exitCode: null, stderr: '' });
  });

  test('adds the optional client without a shell', async () => {
    const exec = fakeExec('');
    expect(await RexUtil.runPaste(rexBinary, env, 'client:123', undefined, exec)).toEqual({ exitCode: 0, stderr: '' });
    expect(exec.mock.calls[0]?.slice(0, 3)).toEqual([
      rexBinary,
      ['do', '-C', 'client:123', 'pane.paste'],
      { env, shell: false, signal: undefined, timeout: 30_000 },
    ]);
  });

  test('omits the client flag and strips repeated leading Rex error prefixes', async () => {
    const exec = fakeExec('', '  Error: Error: client target default is ambiguous\n', { name: 'Error', message: 'failed', code: 1 });
    expect(await RexUtil.runPaste(rexBinary, env, undefined, undefined, exec)).toEqual({ exitCode: 1, stderr: 'client target default is ambiguous' });
    expect(exec.mock.calls[0]?.slice(0, 3)).toEqual([rexBinary, ['do', 'pane.paste'], { env, shell: false, signal: undefined, timeout: 30_000 }]);
  });
});

describe('RexUtil.resolveAvailability', () => {
  test('prefers REX_BIN_DIR over PATH inside Rex', () => {
    const isExecutable = mock((_path: string) => true);
    const env = { REX_BLOCK: 'block', REX_BIN_DIR: '/rex/bin', PATH: '/usr/bin' };

    expect(RexUtil.resolveAvailability({ env, isExecutable })).toEqual({ available: true, rexBinary: '/rex/bin/rex' });
    expect(isExecutable.mock.calls).toEqual([['/rex/bin/rex']]);
  });

  test('falls back to the first executable on PATH', () => {
    const isExecutable = mock((path: string) => path === '/second/rex' || path === '/third/rex');
    const env = { REX_BLOCK: 'block', REX_BIN_DIR: '/rex/bin', PATH: '/first;/second;/third' };

    expect(RexUtil.resolveAvailability({ env, isExecutable, pathDelimiter: ';' })).toEqual({ available: true, rexBinary: '/second/rex' });
    expect(isExecutable.mock.calls).toEqual([['/rex/bin/rex'], ['/first/rex'], ['/second/rex']]);
  });

  test('does not look for a binary without a truthy REX_BLOCK', () => {
    const isExecutable = mock(() => true);
    for (const REX_BLOCK of [undefined, '']) {
      expect(RexUtil.resolveAvailability({ env: { REX_BLOCK, REX_BIN_DIR: '/rex/bin' }, isExecutable })).toEqual({ available: false });
    }
    expect(isExecutable).not.toHaveBeenCalled();
  });

  test('is unavailable when no binary is executable', () => {
    const env = { REX_BLOCK: 'block', REX_BIN_DIR: '/rex/bin', PATH: '/usr/bin' };
    expect(RexUtil.resolveAvailability({ env, isExecutable: () => false })).toEqual({ available: false });
    expect(RexUtil.resolveAvailability({ env: { REX_BLOCK: 'block' } })).toEqual({ available: false });
  });
});

test('isExecutable requires an executable file, not a directory', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pi-vim-keys-rex-'));
  try {
    const path = join(dir, 'rex');
    expect(RexUtil.isExecutable(path)).toBe(false);
    expect(RexUtil.isExecutable(dir)).toBe(false);
    writeFileSync(path, '', { mode: 0o600 });
    expect(RexUtil.isExecutable(path)).toBe(false);
    chmodSync(path, 0o700);
    expect(RexUtil.isExecutable(path)).toBe(true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const theme: RexStatusTheme = { fg: (color, text) => `<${color}:${text}>` };
const state: RexStatusState = { available: true, enabled: true, pending: false, frame: '⠙', alwaysShowStatus: false };

describe('RexUtil.renderStatus', () => {
  test('shows the accent icon and label with an uncolored dinosaur when on', () => {
    expect(RexUtil.renderStatus(state, theme)).toBe('<accent:●> 🦖 <accent:rex-mode>');
  });

  test('appends the formatted spinner and dim cancel hint while pending', () => {
    expect(RexUtil.renderStatus({ ...state, pending: true }, theme)).toBe(
      '<accent:●> 🦖 <accent:rex-mode> <dim:•> <accent:⠙> <muted:pasting> <dim:(esc to cancel)>',
    );
  });

  test('shows the off icon only with always-show enabled', () => {
    expect(RexUtil.renderStatus({ ...state, enabled: false }, theme)).toBeUndefined();
    expect(RexUtil.renderStatus({ ...state, enabled: false, alwaysShowStatus: true }, theme)).toBe('<dim:○> 🦖 <accent:rex-mode>');
  });

  test('shows the unavailable icon in error color only with always-show enabled', () => {
    const unavailable = { ...state, available: false, enabled: false };
    expect(RexUtil.renderStatus(unavailable, theme)).toBeUndefined();
    expect(RexUtil.renderStatus({ ...unavailable, alwaysShowStatus: true }, theme)).toBe('<error:\uEAD0 > 🦖 <accent:rex-mode>');
  });

  test('prepends a dim bullet when separator is true', () => {
    expect(RexUtil.renderStatus({ ...state, separator: true }, theme)).toBe('<dim:•> <accent:●> 🦖 <accent:rex-mode>');
  });
});
