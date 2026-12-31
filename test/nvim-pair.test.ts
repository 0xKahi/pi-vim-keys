import { expect, test } from 'bun:test';
import { existsSync, statSync } from 'node:fs';
import { createConnection } from 'node:net';
import { dirname } from 'node:path';
import { createNvimPair } from '../src/nvim/pair';

test('disposal aborts a pending split and ignores a late completion', async () => {
  const started = Promise.withResolvers<AbortSignal>();
  let split: string[] = [];
  const errors: string[] = [];
  const pair = createNvimPair({
    append: () => undefined,
    cwd: '.',
    env: { REX_BLOCK: 'block:pi' },
    notify: m => errors.push(m),
    pane: 'left',
    rex: async (args, signal) => {
      split = args;
      started.resolve(signal);
      await new Promise(resolve => signal.addEventListener('abort', resolve));
      throw new Error('aborted');
    },
  });
  pair.open();
  const signal = await started.promise;
  pair.dispose();
  expect(split).toContain('--split=left');
  expect(signal.aborted).toBeTrue();
  await Bun.sleep(0);
  expect(errors).toEqual([]);
});

test('early connection cannot append until Rex confirms its block', async () => {
  const accepted = Promise.withResolvers<void>();
  const notes: string[] = [];
  const append = (text: string) => {
    notes.push(text);
    accepted.resolve();
    return undefined;
  };
  const release = Promise.withResolvers<string>();
  const connected = Promise.withResolvers<void>();
  const pair = createNvimPair({
    append,
    cwd: '.',
    env: { REX_BLOCK: 'block:pi' },
    notify: () => {},
    rex: async args => {
      const socket = createConnection(args[7]?.slice('PI_VIM_KEYS_SOCKET='.length) ?? '');
      socket.resume();
      socket.write('{"type":"hello","version":2,"role":"nvim","block":"block:nvim"}\n{"type":"append","id":1,"text":"early"}\n', () =>
        connected.resolve(),
      );
      return release.promise;
    },
  });
  try {
    pair.open();
    await connected.promise;
    await Bun.sleep(10);
    expect(notes).toHaveLength(0);
    release.resolve('{"block_ids":["block:nvim"]}');
    await accepted.promise;
    expect(notes).toEqual(['early']);
  } finally {
    pair.dispose();
  }
});

function nvim(path?: string) {
  return Bun.spawn(['nvim', '--headless', '-u', 'NONE', '-l', 'test/nvim/peer.lua'], {
    env: { ...process.env, REX_BLOCK: 'block:nvim', PI_VIM_KEYS_SOCKET: path },
    stderr: 'inherit',
    stdout: 'pipe',
  });
}

for (const initiator of ['pi', 'nvim']) {
  test(`${initiator} initiates an exclusive pair with real sockets`, async () => {
    const calls: string[][] = [];
    let child: ReturnType<typeof nvim> | undefined;
    let path: string | undefined;
    if (initiator === 'nvim') {
      child = nvim();
      const reader = child.stdout.getReader();
      path = new TextDecoder().decode((await reader.read()).value).trim();
      reader.releaseLock();
    }
    const env = { REX_BLOCK: 'block:pi', PI_VIM_KEYS_SOCKET: path };
    const errors: string[] = [];
    const notes: string[] = [];
    const append = (text: string) => {
      if (!text.trim()) return 'Blank prompt';
      notes.push(text);
    };
    const pair = createNvimPair({
      append,
      cwd: process.cwd(),
      env,
      notify: m => errors.push(m),
      rex: async args => {
        calls.push(args);
        if (args[0] === 'split') {
          path = args[7]?.slice('PI_VIM_KEYS_SOCKET='.length) ?? '';
          expect(statSync(dirname(path)).mode & 0o777).toBe(0o700);
          child = nvim(path);
          return JSON.stringify({ block_ids: ['block:nvim'] });
        }
        return '';
      },
    });
    expect(env.PI_VIM_KEYS_SOCKET).toBeUndefined();
    if (initiator === 'pi') {
      pair.open();
      pair.open();
    }
    try {
      for (let i = 0; i < 200 && notes.length < 2 && !errors.length; i++) await Bun.sleep(10);
      expect(errors).toEqual([]);
      expect(notes).toEqual(['note 🌱', 'B']);
      expect(existsSync(dirname(path ?? '/tmp'))).toBeFalse();
      pair.open();
      expect(calls.pop()).toEqual(['focus', 'block:nvim']);
      if (initiator === 'pi')
        expect(calls.shift()).toEqual([
          'split',
          '-b',
          'block:pi',
          '--split=right',
          '-c',
          process.cwd(),
          '--env',
          `PI_VIM_KEYS_SOCKET=${path}`,
          '--json',
          '--',
          'nvim',
        ]);
      expect(calls).toHaveLength(0);
      await Bun.sleep(30);
    } finally {
      pair.dispose();
    }
    expect(await child?.exited).toBe(0);
  });
}

for (const failure of ['wrong block', 'wrong role', 'timeout', 'missing Rex', 'invalid block ID']) {
  test(`cleans up after ${failure}`, async () => {
    let path = '';
    const errors: string[] = [];
    const notes: string[] = [];
    const append = (text: string) => {
      if (!text.trim()) return 'Blank prompt';
      notes.push(text);
    };
    let launches = 0;
    const pair = createNvimPair({
      append,
      cwd: '.',
      env: { REX_BLOCK: 'block:pi' },
      timeout: 80,
      notify: m => errors.push(m),
      rex: async args => {
        launches++;
        path = args[7]?.slice('PI_VIM_KEYS_SOCKET='.length) ?? '';
        if (failure === 'missing Rex') throw Error();
        if (failure === 'invalid block ID') return '{"block_ids":[42]}';
        if (failure.startsWith('wrong')) {
          const socket = createConnection(path);
          socket.write(
            JSON.stringify({ type: 'hello', role: failure === 'wrong role' ? 'pi' : 'nvim', block: 'block:other', version: 2 }) +
              '\n' +
              '{"type":"append","id":1,"text":"oops"}\n',
          );
        }
        return '{"block_ids":["block:nvim"]}';
      },
    });
    pair.open();
    await Bun.sleep(160);
    expect(errors.length).toBe(1);
    if (failure === 'invalid block ID') expect(errors[0]).toContain('Cannot launch');
    expect(launches).toBe(1);
    expect(existsSync(dirname(path))).toBeFalse();
    expect(notes).toHaveLength(0);
    pair.dispose();
  });
}

async function waitFor(predicate: () => boolean) {
  for (let i = 0; i < 200; i++) {
    if (predicate()) return;
    await Bun.sleep(5);
  }
  throw new Error('Socket outcome timed out');
}

async function rawPeer(append: (text: string) => string | undefined) {
  let socket: ReturnType<typeof createConnection> | undefined;
  const replies: Record<string, unknown>[] = [];
  const errors: string[] = [];
  let partial = '';
  const pair = createNvimPair({
    append,
    cwd: '.',
    env: { REX_BLOCK: 'block:pi' },
    notify: message => errors.push(message),
    rex: async args => {
      socket = createConnection(args[7]?.slice('PI_VIM_KEYS_SOCKET='.length) ?? '');
      socket.on('error', () => {}); // A stale peer may write after session disposal.
      socket.on('data', chunk => {
        partial += chunk.toString();
        for (;;) {
          const end = partial.indexOf('\n');
          if (end < 0) break;
          replies.push(JSON.parse(partial.slice(0, end)));
          partial = partial.slice(end + 1);
        }
      });
      socket.write('{"type":"hello","version":2,"role":"nvim","block":"block:nvim"}\n');
      return '{"block_ids":["block:nvim"]}';
    },
  });
  pair.open();
  await waitFor(() => replies.length === 1);
  expect(replies[0]).toEqual({ type: 'hello', version: 2, role: 'pi', block: 'block:pi' });
  return {
    pair,
    replies,
    errors,
    send(id: number, text: string) {
      socket?.write(`${JSON.stringify({ type: 'append', id, text })}\n`);
    },
    disconnect() {
      socket?.destroy();
    },
  };
}

test('replies follow edits, preserve rejection reasons and recover after callback failure', async () => {
  const notes: string[] = [];
  const peer = await rawPeer(text => {
    if (text === 'locked') return 'Editor locked';
    if (text === 'empty reason') return '';
    if (text === 'throws') throw new Error('edit failed');
    expect(peer.replies).toHaveLength(4);
    notes.push(text);
  });
  try {
    for (const [index, text] of ['locked', 'empty reason', 'throws', 'note'].entries()) {
      peer.send(index + 1, text);
      await waitFor(() => peer.replies.length === index + 2);
    }
    expect(peer.replies.slice(1)).toEqual([
      { type: 'rejected', id: 1, reason: 'Editor locked' },
      { type: 'rejected', id: 2, reason: '' },
      { type: 'rejected', id: 3, reason: 'Cannot append to the Pi draft' },
      { type: 'accepted', id: 4 },
    ]);
    expect(notes).toEqual(['note']);
    peer.send(4, 'duplicate');
    await waitFor(() => peer.errors.length > 0);
    expect(notes).toEqual(['note']);
  } finally {
    peer.pair.dispose();
  }
});

test('same-directory sessions stay isolated and resolve the current append target', async () => {
  const old: string[] = [];
  const replacement: string[] = [];
  const other: string[] = [];
  let current = old;
  const first = await rawPeer(text => {
    current.push(text);
  });
  const second = await rawPeer(text => {
    other.push(text);
  });
  try {
    first.send(1, 'A');
    await waitFor(() => old.length === 1);
    current = replacement;
    first.send(2, 'B');
    second.send(1, 'C');
    await waitFor(() => replacement.length === 1 && other.length === 1);
    expect(old).toEqual(['A']);
    expect(replacement).toEqual(['B']);
    expect(other).toEqual(['C']);
    first.pair.dispose();
    first.send(3, 'stale');
    await Bun.sleep(10);
    expect(replacement).toEqual(['B']);
    second.disconnect();
    await Bun.sleep(10);
    expect(other).toEqual(['C']);
  } finally {
    first.pair.dispose();
    second.pair.dispose();
  }
});

test('disposal inside append never acknowledges into a disposed session', async () => {
  const peer = await rawPeer(() => {
    peer.pair.dispose();
  });
  peer.send(1, 'note');
  await Bun.sleep(20);
  expect(peer.replies).toHaveLength(1);
  peer.pair.dispose();
});
