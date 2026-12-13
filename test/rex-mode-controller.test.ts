import { describe, expect, mock, spyOn, test } from 'bun:test';
import { type RexRunResult, type RexStatusTheme, RexUtil } from '../src/rex-mode/rex.util';
import {
  createRexModeController,
  REX_PASTE_TIMEOUT_MS,
  RexModeController,
  type RexModeControllerOptions,
  type RexTimers,
} from '../src/rex-mode/rex-mode-controller';

const { SPINNER_FRAMES: REX_SPINNER_FRAMES, SPINNER_INTERVAL_MS: REX_SPINNER_INTERVAL_MS, STATUS_KEY: REX_STATUS_KEY } = RexUtil;

function fakeTimers() {
  const jobs = new Map<number, { callback: () => void; due: number; repeat?: number }>();
  let now = 0;
  let nextId = 0;
  function add(callback: () => void, ms: number, repeat?: number): number {
    jobs.set(++nextId, { callback, due: now + ms, repeat });
    return nextId;
  }

  const timers: RexTimers = {
    setInterval: (callback, ms) => add(callback, ms, ms) as unknown as ReturnType<typeof setInterval>,
    clearInterval: handle => {
      jobs.delete(Number(handle));
    },
    setTimeout: (callback, ms) => add(callback, ms) as unknown as ReturnType<typeof setTimeout>,
    clearTimeout: handle => {
      jobs.delete(Number(handle));
    },
  };

  function advance(ms: number): void {
    const end = now + ms;
    while (true) {
      const next = [...jobs].filter(([, job]) => job.due <= end).sort((a, b) => a[1].due - b[1].due)[0];
      if (!next) break;
      const [id, job] = next;
      now = job.due;
      if (job.repeat === undefined) jobs.delete(id);
      else job.due += job.repeat;
      job.callback();
    }
    now = end;
  }

  return { timers, advance, count: () => jobs.size };
}

function setup(options: Partial<Pick<RexModeControllerOptions, 'available' | 'alwaysShowStatus' | 'runRex'>> = {}) {
  const clock = fakeTimers();
  const setStatus = mock<RexModeControllerOptions['setStatus']>(() => {});
  const notify = mock<RexModeControllerOptions['notify']>(() => {});
  const runRex = mock(options.runRex ?? (async () => ({ exitCode: 0, stderr: '' })));
  const theme: RexStatusTheme = { fg: (_color, text) => text };
  const getTheme = mock(() => theme);
  const controller = new RexModeController({
    available: options.available ?? true,
    alwaysShowStatus: options.alwaysShowStatus ?? false,
    timers: clock.timers,
    setStatus,
    notify,
    getTheme,
    runRex,
  });

  return { controller, clock, setStatus, notify, runRex, getTheme };
}

const ON = '● 🦖 rex-mode';
const OFF = '○ 🦖 rex-mode';
const UNAVAILABLE = '\uEAD0  🦖 rex-mode';

const TOGGLED_ON: Parameters<RexModeControllerOptions['notify']> = ['rex-mode on', 'info'];
const TOGGLED_OFF: Parameters<RexModeControllerOptions['notify']> = ['rex-mode off', 'info'];

const STARTED: Parameters<RexModeControllerOptions['notify']> = ['Rex paste started (esc to cancel)', 'info'];

describe('createRexModeController client selection', () => {
  test.each(['cancel', 'dispose'] as const)('%s during owner lookup prevents a late paste', async action => {
    const owner = Promise.withResolvers<string | undefined>();
    const availability = spyOn(RexUtil, 'resolveAvailability').mockReturnValue({ available: true, rexBinary: '/rex/bin/rex' });
    const resolveBlockOwner = spyOn(RexUtil, 'resolveBlockOwner').mockReturnValue(owner.promise);
    const runPaste = spyOn(RexUtil, 'runPaste').mockResolvedValue({ exitCode: 0, stderr: '' });
    const notify = mock<RexModeControllerOptions['notify']>(() => {});
    const controller = createRexModeController({
      env: { REX_BLOCK: 'block:123' },
      setStatus: () => {},
      notify,
      getTheme: () => ({ fg: (_color, text) => text }),
      alwaysShowStatus: false,
    });

    try {
      controller.toggle();
      controller.requestPaste();
      const signal = resolveBlockOwner.mock.calls[0]?.[2];
      expect(signal?.aborted).toBe(false);
      if (action === 'cancel') controller.cancelPaste();
      else controller.dispose();
      expect(signal?.aborted).toBe(true);
      expect(controller.isPending()).toBe(false);

      // A new request must not make the cancelled lookup active again.
      if (action === 'cancel') {
        resolveBlockOwner.mockReturnValue(new Promise(() => {}));
        controller.requestPaste();
      }
      owner.resolve('client:123');
      await owner.promise;
      await Promise.resolve();
      expect(runPaste).not.toHaveBeenCalled();
      expect(notify.mock.calls.some(([, type]) => type === 'error')).toBe(false);
    } finally {
      controller.dispose();
      runPaste.mockRestore();
      resolveBlockOwner.mockRestore();
      availability.mockRestore();
    }
  });

  test.each([
    { label: 'REX_CLIENT overrides the owner', override: 'manual-client', owner: 'client:123', expectedClient: undefined },
    { label: 'uses the block owner', override: undefined, owner: 'client:123', expectedClient: 'client:123' },
    { label: 'falls back to the Rex default', override: undefined, owner: undefined, expectedClient: undefined },
  ])('$label', async ({ override, owner, expectedClient }) => {
    const rexBinary = '/rex/bin/rex';
    const env = { REX_BLOCK: 'block:123', REX_CLIENT: override };
    const availability = spyOn(RexUtil, 'resolveAvailability').mockReturnValue({ available: true, rexBinary });
    const resolveBlockOwner = spyOn(RexUtil, 'resolveBlockOwner').mockResolvedValue(owner);
    const runPaste = spyOn(RexUtil, 'runPaste').mockResolvedValue({ exitCode: 0, stderr: '' });
    const controller = createRexModeController({
      env,
      setStatus: () => {},
      notify: () => {},
      getTheme: () => ({ fg: (_color, text) => text }),
      alwaysShowStatus: false,
    });

    try {
      expect(resolveBlockOwner).not.toHaveBeenCalled();
      controller.toggle();
      controller.requestPaste();
      await Promise.resolve();
      expect(resolveBlockOwner.mock.calls).toEqual(override ? [] : [[rexBinary, env, expect.any(AbortSignal)]]);
      expect(runPaste.mock.calls).toEqual([[rexBinary, env, expectedClient, expect.any(AbortSignal)]]);
      if (!override) expect(resolveBlockOwner.mock.calls[0]?.[2]).toBe(runPaste.mock.calls[0]?.[3]);

      if (!override && owner) {
        controller.completePaste();
        resolveBlockOwner.mockResolvedValue('client:456');
        controller.requestPaste();
        await Promise.resolve();
        expect(resolveBlockOwner).toHaveBeenCalledTimes(2);
        expect(runPaste).toHaveBeenLastCalledWith(rexBinary, env, 'client:456', expect.any(AbortSignal));
      }
    } finally {
      controller.dispose();
      runPaste.mockRestore();
      resolveBlockOwner.mockRestore();
      availability.mockRestore();
    }
  });
});

describe('RexModeController', () => {
  test.each(['cancel', 'dispose', 'toggle', 'timeout'] as const)('%s aborts in-flight execution without reporting an abort error', async action => {
    const { controller, clock, notify, runRex } = setup({
      runRex: signal =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
        }),
    });
    controller.toggle();
    controller.requestPaste();
    const signal = runRex.mock.calls[0]?.[0];
    expect(signal?.aborted).toBe(false);

    if (action === 'cancel') controller.cancelPaste();
    else if (action === 'dispose') controller.dispose();
    else if (action === 'toggle') controller.toggle();
    else clock.advance(REX_PASTE_TIMEOUT_MS);
    await Promise.resolve();

    expect(signal?.aborted).toBe(true);
    expect(controller.isPending()).toBe(false);
    expect(clock.count()).toBe(0);
    const ending: Parameters<RexModeControllerOptions['notify']>[] =
      action === 'timeout'
        ? [['Rex paste timed out', 'warning']]
        : action === 'cancel'
          ? [['Rex paste cancelled', 'info']]
          : action === 'toggle'
            ? [TOGGLED_OFF]
            : [];
    expect(notify.mock.calls).toEqual([TOGGLED_ON, STARTED, ...ending]);
  });

  test('completePaste clears pending state and timers without aborting the in-flight signal', () => {
    const deferred = Promise.withResolvers<RexRunResult>();
    const { controller, clock, runRex } = setup({ runRex: () => deferred.promise });
    controller.toggle();
    controller.requestPaste();
    const signal = runRex.mock.calls[0]?.[0];
    expect(signal?.aborted).toBe(false);

    controller.completePaste();

    expect(signal?.aborted).toBe(false);
    expect(controller.isPending()).toBe(false);
    expect(clock.count()).toBe(0);
  });

  test('starts off, publishes initial status, and updates status when toggled', () => {
    const { controller, setStatus, runRex, notify } = setup({ alwaysShowStatus: true });
    expect(controller.isEnabled()).toBe(false);
    expect(setStatus.mock.calls).toEqual([[REX_STATUS_KEY, OFF]]);
    controller.requestPaste();
    expect(runRex).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();

    controller.toggle();
    expect(controller.isEnabled()).toBe(true);
    expect(setStatus).toHaveBeenLastCalledWith(REX_STATUS_KEY, ON);
    expect(notify.mock.calls).toEqual([TOGGLED_ON]);
    controller.toggle();
    expect(controller.isEnabled()).toBe(false);
    expect(setStatus).toHaveBeenLastCalledWith(REX_STATUS_KEY, OFF);
    expect(notify.mock.calls).toEqual([TOGGLED_ON, TOGGLED_OFF]);
  });

  test('warns without changing state or republishing when unavailable', () => {
    const { controller, setStatus, notify } = setup({ available: false, alwaysShowStatus: true });
    controller.toggle();
    expect(controller.isEnabled()).toBe(false);
    expect(controller.isPending()).toBe(false);
    expect(setStatus.mock.calls).toEqual([[REX_STATUS_KEY, UNAVAILABLE]]);
    expect(notify.mock.calls).toEqual([['rex-mode is not available in this terminal', 'warning']]);
  });

  test('starts once, advances and wraps the spinner, and stops on completion', () => {
    const { controller, clock, setStatus, runRex, getTheme, notify } = setup();
    expect(setStatus.mock.calls).toEqual([[REX_STATUS_KEY, undefined]]);
    controller.toggle();
    controller.requestPaste();
    controller.requestPaste();
    expect(runRex).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls).toEqual([TOGGLED_ON, STARTED]);
    expect(controller.isPending()).toBe(true);
    expect(setStatus).toHaveBeenLastCalledWith(REX_STATUS_KEY, `${ON} • ⠋ pasting (esc to cancel)`);
    expect(clock.count()).toBe(2);

    getTheme.mockReturnValue({ fg: (_color, text) => `[${text}]` });
    clock.advance(REX_SPINNER_INTERVAL_MS - 1);
    expect(setStatus).toHaveBeenLastCalledWith(REX_STATUS_KEY, `${ON} • ⠋ pasting (esc to cancel)`);
    clock.advance(1);
    expect(setStatus).toHaveBeenLastCalledWith(REX_STATUS_KEY, '[●] 🦖 [rex-mode] [•] [⠙] [pasting] [(esc to cancel)]');
    clock.advance(REX_SPINNER_INTERVAL_MS * (REX_SPINNER_FRAMES.length - 1));
    expect(setStatus).toHaveBeenLastCalledWith(REX_STATUS_KEY, '[●] 🦖 [rex-mode] [•] [⠋] [pasting] [(esc to cancel)]');

    controller.completePaste();
    expect(controller.isPending()).toBe(false);
    expect(clock.count()).toBe(0);
    expect(setStatus).toHaveBeenLastCalledWith(REX_STATUS_KEY, '[●] 🦖 [rex-mode]');
  });

  test('keeps the paste pending after a successful exit', async () => {
    const { controller, notify } = setup();
    controller.toggle();
    controller.requestPaste();
    await Promise.resolve();
    expect(controller.isPending()).toBe(true);
    expect(notify.mock.calls).toEqual([TOGGLED_ON, STARTED]);
  });

  test('ends pending and reports trimmed stderr on a nonzero exit', async () => {
    const { controller, clock, setStatus, notify } = setup({ runRex: async () => ({ exitCode: 1, stderr: '  no client\n' }) });
    controller.toggle();
    controller.requestPaste();
    await Promise.resolve();
    expect(controller.isPending()).toBe(false);
    expect(clock.count()).toBe(0);
    expect(setStatus).toHaveBeenLastCalledWith(REX_STATUS_KEY, ON);
    expect(notify.mock.calls).toEqual([TOGGLED_ON, STARTED, ['no client', 'error']]);
  });

  test('uses a generic error if invocation rejects', async () => {
    const { controller, clock, notify } = setup({ runRex: () => Promise.reject(new Error('spawn failed')) });
    controller.toggle();
    controller.requestPaste();
    await Promise.resolve();
    expect(controller.isPending()).toBe(false);
    expect(clock.count()).toBe(0);
    expect(notify.mock.calls).toEqual([TOGGLED_ON, STARTED, ['Rex paste failed', 'error']]);
  });

  test('ends pending and warns at the 30-second timeout', () => {
    const { controller, clock, setStatus, notify } = setup();
    controller.toggle();
    controller.requestPaste();
    clock.advance(REX_PASTE_TIMEOUT_MS - 1);
    expect(controller.isPending()).toBe(true);
    expect(notify.mock.calls).toEqual([TOGGLED_ON, STARTED]);
    clock.advance(1);
    expect(controller.isPending()).toBe(false);
    expect(clock.count()).toBe(0);
    expect(setStatus).toHaveBeenLastCalledWith(REX_STATUS_KEY, ON);
    expect(notify.mock.calls).toEqual([TOGGLED_ON, STARTED, ['Rex paste timed out', 'warning']]);
  });

  test('cancels pending on toggle-off without a separate cancellation notification', () => {
    const { controller, clock, setStatus, notify } = setup({ alwaysShowStatus: true });
    controller.toggle();
    controller.requestPaste();
    controller.toggle();
    clock.advance(REX_PASTE_TIMEOUT_MS);

    expect(controller.isPending()).toBe(false);
    expect(clock.count()).toBe(0);
    expect(setStatus).toHaveBeenLastCalledWith(REX_STATUS_KEY, OFF);
    expect(notify.mock.calls).toEqual([TOGGLED_ON, STARTED, TOGGLED_OFF]);
  });

  test('cancels a pending paste, clears timers and status hint, and ignores a late failure', async () => {
    const pending = Promise.withResolvers<RexRunResult>();
    const { controller, clock, setStatus, notify } = setup({ runRex: () => pending.promise });
    controller.toggle();
    controller.requestPaste();
    controller.cancelPaste();

    expect(controller.isEnabled()).toBe(true);
    expect(controller.isPending()).toBe(false);
    expect(clock.count()).toBe(0);
    expect(setStatus).toHaveBeenLastCalledWith(REX_STATUS_KEY, ON);
    clock.advance(REX_PASTE_TIMEOUT_MS);
    pending.resolve({ exitCode: 1, stderr: 'after cancellation' });
    await pending.promise;
    expect(notify.mock.calls).toEqual([TOGGLED_ON, STARTED, ['Rex paste cancelled', 'info']]);
  });

  test('does nothing when cancellation is requested while idle', () => {
    const { controller, clock, setStatus, notify } = setup();
    controller.toggle();
    setStatus.mockClear();

    controller.cancelPaste();

    expect(controller.isPending()).toBe(false);
    expect(clock.count()).toBe(0);
    expect(setStatus).not.toHaveBeenCalled();
    expect(notify.mock.calls).toEqual([TOGGLED_ON]);
  });

  test('ignores failures after completion or after a newer request starts', async () => {
    const first = Promise.withResolvers<RexRunResult>();
    const second = Promise.withResolvers<RexRunResult>();
    const third = Promise.withResolvers<RexRunResult>();
    const requests = [first, second, third];
    const { controller, notify } = setup({ runRex: () => requests.shift()?.promise ?? Promise.reject() });

    controller.toggle();
    controller.requestPaste();
    controller.completePaste();
    first.resolve({ exitCode: 1, stderr: 'already completed' });
    await first.promise;
    expect(notify.mock.calls).toEqual([TOGGLED_ON, STARTED]);

    controller.requestPaste();
    controller.completePaste();
    controller.requestPaste();
    second.resolve({ exitCode: 1, stderr: 'superseded' });
    await second.promise;
    expect(controller.isPending()).toBe(true);
    expect(notify.mock.calls).toEqual([TOGGLED_ON, STARTED, STARTED, STARTED]);
  });

  test('disposes timers and status, and makes later calls inert', async () => {
    const pending = Promise.withResolvers<RexRunResult>();
    const { controller, clock, setStatus, notify, runRex } = setup({ alwaysShowStatus: true, runRex: () => pending.promise });
    controller.toggle();
    controller.requestPaste();
    controller.dispose();

    expect(clock.count()).toBe(0);
    expect(setStatus).toHaveBeenLastCalledWith(REX_STATUS_KEY, undefined);
    setStatus.mockClear();

    controller.toggle();
    controller.requestPaste();
    controller.completePaste();
    controller.cancelPaste();
    controller.dispose();
    clock.advance(REX_PASTE_TIMEOUT_MS);
    pending.resolve({ exitCode: 1, stderr: 'after disposal' });
    await pending.promise;
    expect(controller.isEnabled()).toBe(false);
    expect(controller.isPending()).toBe(false);
    expect(runRex).toHaveBeenCalledTimes(1);
    expect(setStatus).not.toHaveBeenCalled();
    expect(notify.mock.calls).toEqual([TOGGLED_ON, STARTED]);
  });

  test.each(['Pi', 'pi-qol'])('separates Rex only while another visible status precedes it in %s', footer => {
    const { controller, setStatus } = setup({ alwaysShowStatus: true });
    const statuses = new Map([[REX_STATUS_KEY, OFF]]);
    const footerData = { getExtensionStatuses: () => statuses };
    const component = footer === 'Pi' ? { footerData } : { deps: { footerData } };
    const tui = { children: [{ children: [component] }] } as unknown as Parameters<typeof controller.syncStatusSeparator>[0];
    setStatus.mockImplementation((key, text) => {
      if (text === undefined) statuses.delete(key);
      else statuses.set(key, text);
    });

    controller.syncStatusSeparator(tui);
    expect(statuses.get(REX_STATUS_KEY)).toBe(OFF);
    statuses.set('status-demo', '🧠 codex-megamind');
    controller.syncStatusSeparator(tui);
    // Pi sorts by key and joins statuses with a space.
    const line = [...statuses]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, text]) => text)
      .join(' ');
    expect(line).toBe(`🧠 codex-megamind • ${OFF}`);
    controller.syncStatusSeparator(tui);
    expect(setStatus).toHaveBeenCalledTimes(2);

    controller.toggle();
    expect(statuses.get(REX_STATUS_KEY)).toBe(`• ${ON}`);
    statuses.delete('status-demo');
    controller.syncStatusSeparator(tui);
    expect(statuses.get(REX_STATUS_KEY)).toBe(ON);
    statuses.set('status-demo', '   ');
    controller.syncStatusSeparator(tui);
    expect(statuses.get(REX_STATUS_KEY)).toBe(ON);
    statuses.set('status-demo', '\x1b[2m   \x1b[0m');
    controller.syncStatusSeparator(tui);
    expect(statuses.get(REX_STATUS_KEY)).toBe(ON);
    controller.syncStatusSeparator({ children: [] });
    expect(statuses.get(REX_STATUS_KEY)).toBe(ON);
  });
});
