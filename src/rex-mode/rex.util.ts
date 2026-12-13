import { type ExecFileException, execFile } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import { delimiter, resolve } from 'node:path';

export const REX_PASTE_TIMEOUT_MS = 30_000;

export interface RexAvailabilityOptions {
  env: NodeJS.ProcessEnv;
  isExecutable?: (path: string) => boolean;
  pathDelimiter?: string;
}

export type RexAvailabilityResult = { available: false } | { available: true; rexBinary: string };

export interface RexStatusTheme {
  fg(color: 'accent' | 'muted' | 'dim' | 'error', text: string): string;
}

export interface RexStatusState {
  available: boolean;
  enabled: boolean;
  pending: boolean;
  frame: string;
  alwaysShowStatus: boolean;
  separator?: boolean;
}

export interface RexRunResult {
  exitCode: number | null;
  stderr: string;
}

type RexExecFile = (
  file: string,
  args: string[],
  options: { env: NodeJS.ProcessEnv; shell: false; timeout?: number; signal?: AbortSignal },
  callback: (error: ExecFileException | null, stdout: string, stderr: string) => void,
) => void;

export class RexUtil {
  static readonly SPINNER_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'] as const;
  static readonly SPINNER_INTERVAL_MS = 80;
  // Pi sorts extension statuses with localeCompare; a leading U+FFFF sorts this key last so Rex renders after other statuses.
  static readonly STATUS_KEY = '\uffffpi-vim-keys.rex';

  static resolveAvailability({
    env,
    isExecutable: checkExecutable = RexUtil.isExecutable,
    pathDelimiter = delimiter,
  }: RexAvailabilityOptions): RexAvailabilityResult {
    if (!env.REX_BLOCK) return { available: false };

    if (env.REX_BIN_DIR) {
      const rexBinary = resolve(env.REX_BIN_DIR, 'rex');
      if (checkExecutable(rexBinary)) return { available: true, rexBinary };
    }

    for (const dir of env.PATH?.split(pathDelimiter) ?? []) {
      const rexBinary = resolve(dir, 'rex');
      if (checkExecutable(rexBinary)) return { available: true, rexBinary };
    }

    return { available: false };
  }

  static isExecutable(path: string): boolean {
    try {
      accessSync(path, constants.X_OK);
      return statSync(path).isFile();
    } catch {
      return false;
    }
  }

  static renderStatus(
    { available, enabled, pending, frame, alwaysShowStatus, separator }: RexStatusState,
    theme: RexStatusTheme,
  ): string | undefined {
    const on = available && enabled;
    if (!on && !alwaysShowStatus) return undefined;

    const icon = on ? '●' : available ? '○' : ' ';
    const color = on ? 'accent' : available ? 'dim' : 'error';
    const lead = separator ? `${theme.fg('dim', '•')} ` : '';
    const status = `${lead}${theme.fg(color, icon)} 🦖 ${theme.fg('accent', 'rex-mode')}`;
    if (!on || !pending) return status;

    return `${status} ${theme.fg('dim', '•')} ${theme.fg('accent', frame)} ${theme.fg('muted', 'pasting')} ${theme.fg('dim', '(esc to cancel)')}`;
  }

  static resolveBlockOwner(
    rexBinary: string,
    env: NodeJS.ProcessEnv,
    signal?: AbortSignal,
    exec: RexExecFile = execFile,
  ): Promise<string | undefined> {
    const block = env.REX_BLOCK;
    if (!block) return Promise.resolve(undefined);

    return new Promise(resolve => {
      try {
        exec(rexBinary, ['block', 'inspect', block, '--json'], { env, shell: false, signal, timeout: 5_000 }, (error, stdout) => {
          if (error) {
            resolve(undefined);
            return;
          }

          try {
            const result = JSON.parse(stdout) as { block?: { owner?: unknown } } | null;
            const owner = result?.block?.owner;
            resolve(typeof owner === 'string' ? owner.trim() || undefined : undefined);
          } catch {
            resolve(undefined);
          }
        });
      } catch {
        resolve(undefined);
      }
    });
  }

  static runPaste(
    rexBinary: string,
    env: NodeJS.ProcessEnv = process.env,
    client?: string,
    signal?: AbortSignal,
    exec: RexExecFile = execFile,
  ): Promise<RexRunResult> {
    const args = ['do', ...(client ? ['-C', client] : []), 'pane.paste'];
    return new Promise(resolve => {
      try {
        exec(rexBinary, args, { env, shell: false, signal, timeout: REX_PASTE_TIMEOUT_MS }, (error, _stdout, stderr) => {
          const exitCode = error ? (typeof error.code === 'number' ? error.code : null) : 0;
          resolve({ exitCode, stderr: stderr.trim().replace(/^(?:Error:\s*)+/, '') });
        });
      } catch {
        resolve({ exitCode: null, stderr: '' });
      }
    });
  }
}
