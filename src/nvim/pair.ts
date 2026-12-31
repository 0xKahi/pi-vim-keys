import { execFile } from 'node:child_process';
import { mkdtempSync, rmdirSync, unlinkSync } from 'node:fs';
import { createConnection, createServer, type Server, type Socket } from 'node:net';
import { promisify } from 'node:util';
import { RexUtil } from '../rex-mode/rex.util';
import { decoder } from './protocol';

const run = promisify(execFile);
const invitation = 'PI_VIM_KEYS_SOCKET';

export function createNvimPair({
  append,
  cwd,
  notify,
  pane = 'right',
  env = process.env,
  timeout = 15000,
  rex = async (args, signal) => {
    const availability = RexUtil.resolveAvailability({ env });
    if (!availability.available) throw new Error('Rex unavailable');
    return (await run(availability.rexBinary, args, { env, shell: false, signal, timeout })).stdout;
  },
}: {
  append: (text: string) => string | undefined;
  cwd: string;
  notify: (message: string) => void;
  pane?: 'left' | 'right';
  env?: NodeJS.ProcessEnv;
  timeout?: number;
  rex?: (args: string[], signal: AbortSignal) => Promise<string>;
}) {
  const block = env.REX_BLOCK;
  const invited = env[invitation];
  delete env[invitation];
  let disposePair: (() => void) | undefined;
  let focus: (() => void) | undefined;
  let disposed = false;

  function open(path?: string) {
    if (disposed) return;
    if (focus) return focus();
    if (disposePair) return;
    if (!block) return notify('Open Pi inside Rex to pair with Neovim');

    const controller = new AbortController();
    const { signal } = controller;
    let peer: string | undefined;
    let server: Server | undefined;
    let directory: string | undefined;
    let socket: Socket | undefined;
    let expected: string | undefined;
    const timer = setTimeout(() => close('Neovim pairing timed out'), timeout);
    disposePair = close;

    function stopListening() {
      server?.close();
      server = undefined;
      if (!directory) return;
      try {
        unlinkSync(`${directory}/s`);
      } catch {
        /* Node may already have unlinked it. */
      }
      try {
        rmdirSync(directory);
      } catch {
        /* Best effort on shutdown. */
      }
      directory = undefined;
    }

    function close(error?: string) {
      if (disposePair !== close) return;
      disposePair = undefined;
      focus = undefined;
      controller.abort();
      clearTimeout(timer);
      socket?.destroy();
      stopListening();
      if (error) notify(error);
    }

    function attach(stream: Socket) {
      if (socket || disposePair !== close) return void stream.destroy();
      socket = stream;
      const hello = () => stream.write(`${JSON.stringify({ type: 'hello', version: 2, role: 'pi', block })}\n`);
      stream.on('error', () => close('Neovim connection failed'));
      stream.on('close', () => close(peer ? undefined : 'Neovim disconnected during pairing'));
      if (path) stream.once('connect', hello);
      else if (!expected) stream.pause();

      let lastId = 0;
      const read = decoder(message => {
        if (disposePair !== close) return;
        if (!peer && message.type === 'hello' && message.block !== block && (path || message.block === expected)) {
          peer = message.block;
          focus = () => {
            void rex(['focus', message.block], signal).catch(() => {
              if (!signal.aborted) notify('Cannot focus Neovim in Rex');
            });
          };
          clearTimeout(timer);
          stopListening();
          if (!path) hello();
          return;
        }
        if (!peer || message.type !== 'append' || message.id <= lastId) return close('Unexpected Neovim message or block');
        lastId = message.id;
        let reason: string | undefined;
        try {
          reason = append(message.text);
        } catch {
          reason = 'Cannot append to the Pi draft';
        }
        if (disposePair !== close) return;
        const reply = reason !== undefined ? { type: 'rejected', id: lastId, reason } : { type: 'accepted', id: lastId };
        stream.write(`${JSON.stringify(reply)}\n`);
      });
      stream.on('data', chunk => {
        try {
          read(chunk);
        } catch {
          close('Invalid Neovim frame; update both plugins');
        }
      });
    }

    try {
      if (path) return attach(createConnection(path));
      directory = mkdtempSync('/tmp/pi-vim-');
      const address = `${directory}/s`;
      server = createServer(attach);
      server.on('error', () => close('Cannot listen for Neovim'));
      server.listen(address, async () => {
        if (disposePair !== close) return;
        try {
          const result = await rex(
            ['split', '-b', block, `--split=${pane}`, '-c', cwd, '--env', `${invitation}=${address}`, '--json', '--', 'nvim'],
            signal,
          );
          if (disposePair !== close) return;
          expected = JSON.parse(result).block_ids[0];
          if (typeof expected !== 'string' || !expected) throw new Error('Missing Rex pane');
          socket?.resume();
        } catch {
          close('Cannot launch Neovim; check Rex and nvim');
        }
      });
    } catch {
      close('Cannot set up Neovim socket');
    }
  }

  if (invited) open(invited);
  return {
    open: () => open(),
    dispose() {
      disposed = true;
      disposePair?.();
    },
  };
}
