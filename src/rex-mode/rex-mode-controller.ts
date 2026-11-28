import { type RexRunResult, type RexStatusTheme, RexUtil } from './rex.util';

export const REX_PASTE_TIMEOUT_MS = 30_000;

export interface RexTimers {
  setInterval(callback: () => void, ms: number): ReturnType<typeof setInterval>;
  clearInterval(handle: ReturnType<typeof setInterval>): void;
  setTimeout(callback: () => void, ms: number): ReturnType<typeof setTimeout>;
  clearTimeout(handle: ReturnType<typeof setTimeout>): void;
}

export interface RexModeControllerOptions {
  available: boolean;
  setStatus(key: string, text: string | undefined): void;
  notify(message: string, type: 'info' | 'warning' | 'error'): void;
  getTheme(): RexStatusTheme;
  runRex(): Promise<RexRunResult>;
  alwaysShowStatus: boolean;
  timers?: RexTimers;
}

export type RexModeFactoryOptions = Omit<RexModeControllerOptions, 'available' | 'runRex' | 'timers'> & { env: NodeJS.ProcessEnv };

export function createRexModeController({ env, ...options }: RexModeFactoryOptions): RexModeController {
  const availability = RexUtil.resolveAvailability({ env });
  return new RexModeController({
    ...options,
    available: availability.available,
    runRex: async () => {
      if (!availability.available) return { exitCode: null, stderr: '' };
      const { rexBinary } = availability;
      const client = env.REX_CLIENT ? undefined : await RexUtil.resolveBlockOwner(rexBinary, env);
      return RexUtil.runPaste(rexBinary, env, client);
    },
  });
}

export class RexModeController {
  private readonly timers: RexTimers;
  private enabled = false;
  private disposed = false;
  private request: symbol | undefined;
  private frame = 0;
  private spinner: ReturnType<typeof setInterval> | undefined;
  private timeout: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly options: RexModeControllerOptions) {
    this.timers = options.timers ?? globalThis;
    this.publishStatus();
  }

  toggle(): void {
    if (this.disposed) return;
    if (!this.options.available) {
      this.options.notify('rex-mode is not available in this terminal', 'warning');
      return;
    }

    this.enabled = !this.enabled;
    if (!this.enabled) this.clearPending();
    this.publishStatus();
    this.options.notify(this.enabled ? 'rex-mode on' : 'rex-mode off', 'info');
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  isPending(): boolean {
    return this.request !== undefined;
  }

  requestPaste(): void {
    if (this.disposed || !this.enabled || this.isPending()) return;

    const request = Symbol();
    this.request = request;
    this.frame = 0;
    this.spinner = this.timers.setInterval(() => {
      if (this.request !== request) return;
      this.frame = (this.frame + 1) % RexUtil.SPINNER_FRAMES.length;
      this.publishStatus();
    }, RexUtil.SPINNER_INTERVAL_MS);
    this.timeout = this.timers.setTimeout(() => {
      if (this.request !== request) return;
      this.completePaste();
      this.options.notify('Rex paste timed out', 'warning');
    }, REX_PASTE_TIMEOUT_MS);
    this.publishStatus();
    this.options.notify('Rex paste started (esc to cancel)', 'info');
    void this.invokeRex(request);
  }

  completePaste(): void {
    if (!this.isPending()) return;
    this.clearPending();
    this.publishStatus();
  }

  cancelPaste(): void {
    if (!this.isPending()) return;
    this.completePaste();
    this.options.notify('Rex paste cancelled', 'info');
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.enabled = false;
    this.clearPending();
    this.options.setStatus(RexUtil.STATUS_KEY, undefined);
  }

  private async invokeRex(request: symbol): Promise<void> {
    let result: RexRunResult;
    try {
      result = await this.options.runRex();
    } catch {
      result = { exitCode: null, stderr: '' };
    }

    if (this.request !== request || result.exitCode === 0) return;
    this.completePaste();
    this.options.notify(result.stderr.trim() || 'Rex paste failed', 'error');
  }

  private clearPending(): void {
    this.request = undefined;
    if (this.spinner !== undefined) this.timers.clearInterval(this.spinner);
    if (this.timeout !== undefined) this.timers.clearTimeout(this.timeout);
    this.spinner = undefined;
    this.timeout = undefined;
  }

  private publishStatus(): void {
    const { available, alwaysShowStatus, getTheme, setStatus } = this.options;
    setStatus(
      RexUtil.STATUS_KEY,
      RexUtil.renderStatus(
        {
          available,
          enabled: this.enabled,
          pending: this.isPending(),
          frame: RexUtil.SPINNER_FRAMES[this.frame] ?? RexUtil.SPINNER_FRAMES[0],
          alwaysShowStatus,
        },
        getTheme(),
      ),
    );
  }
}
