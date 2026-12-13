import { stripVTControlCharacters } from 'node:util';
import type { TUI } from '@earendil-works/pi-tui';
import { REX_PASTE_TIMEOUT_MS, type RexRunResult, type RexStatusTheme, RexUtil } from './rex.util';

export { REX_PASTE_TIMEOUT_MS };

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
  runRex(signal: AbortSignal): Promise<RexRunResult>;
  alwaysShowStatus: boolean;
  timers?: RexTimers;
}

export type RexModeFactoryOptions = Omit<RexModeControllerOptions, 'available' | 'runRex' | 'timers'> & { env: NodeJS.ProcessEnv };

export function createRexModeController({ env, ...options }: RexModeFactoryOptions): RexModeController {
  const availability = RexUtil.resolveAvailability({ env });
  return new RexModeController({
    ...options,
    available: availability.available,
    runRex: async signal => {
      if (!availability.available) return { exitCode: null, stderr: '' };
      const { rexBinary } = availability;
      const client = env.REX_CLIENT ? undefined : await RexUtil.resolveBlockOwner(rexBinary, env, signal);
      if (signal.aborted) return { exitCode: null, stderr: '' };
      return RexUtil.runPaste(rexBinary, env, client, signal);
    },
  });
}

export class RexModeController {
  private readonly timers: RexTimers;
  private enabled = false;
  private disposed = false;
  private request: AbortController | undefined;
  private separator = false;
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
    if (!this.enabled) this.clearPending(true);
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

    const request = new AbortController();
    this.request = request;
    this.frame = 0;
    this.spinner = this.timers.setInterval(() => {
      if (this.request !== request) return;
      this.frame = (this.frame + 1) % RexUtil.SPINNER_FRAMES.length;
      this.publishStatus();
    }, RexUtil.SPINNER_INTERVAL_MS);
    this.timeout = this.timers.setTimeout(() => {
      if (this.request !== request) return;
      this.clearPending(true);
      this.publishStatus();
      this.options.notify('Rex paste timed out', 'warning');
    }, REX_PASTE_TIMEOUT_MS);
    this.publishStatus();
    this.options.notify('Rex paste started (esc to cancel)', 'info');
    void this.invokeRex(request);
  }

  completePaste(): void {
    if (!this.isPending()) return;
    this.clearPending(false);
    this.publishStatus();
  }

  cancelPaste(): void {
    if (!this.isPending()) return;
    this.clearPending(true);
    this.publishStatus();
    this.options.notify('Rex paste cancelled', 'info');
  }

  /** Reads the active footer's statuses (feature-detected, private API) and republishes when the leading bullet changes. */
  syncStatusSeparator(tui: Pick<TUI, 'children'>): void {
    if (this.disposed || (!this.enabled && !this.options.alwaysShowStatus)) return;
    const separator = RexModeController.hasOtherStatus(tui);
    if (separator === this.separator) return;
    this.separator = separator;
    this.publishStatus();
  }

  private static hasOtherStatus(tui: Pick<TUI, 'children'>): boolean {
    try {
      type FooterSource = { footerData?: { getExtensionStatuses?: () => unknown } };
      const container = tui.children?.at(-1) as { children?: (FooterSource & { deps?: FooterSource })[] } | undefined;
      const footer = container?.children?.[0];
      // Pi stores the provider directly; pi-qol's custom footer keeps it in deps.
      const provider = footer?.footerData ?? footer?.deps?.footerData;
      const statuses = provider?.getExtensionStatuses?.();
      if (!(statuses instanceof Map)) return false;
      for (const [key, text] of statuses) {
        if (typeof key !== 'string' || typeof text !== 'string' || key === RexUtil.STATUS_KEY) continue;
        if (key.localeCompare(RexUtil.STATUS_KEY) < 0 && stripVTControlCharacters(text).trim()) return true;
      }
    } catch {}
    return false;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.enabled = false;
    this.clearPending(true);
    this.options.setStatus(RexUtil.STATUS_KEY, undefined);
  }

  private async invokeRex(request: AbortController): Promise<void> {
    let result: RexRunResult;
    try {
      result = await this.options.runRex(request.signal);
    } catch {
      result = { exitCode: null, stderr: '' };
    }

    if (this.request !== request || request.signal.aborted || result.exitCode === 0) return;
    this.completePaste();
    this.options.notify(result.stderr.trim() || 'Rex paste failed', 'error');
  }

  private clearPending(abort: boolean): void {
    const request = this.request;
    this.request = undefined;
    if (abort) request?.abort();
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
          separator: this.separator,
        },
        getTheme(),
      ),
    );
  }
}
