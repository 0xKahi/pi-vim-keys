import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { createCommandRunner } from './command-runner';
import { ConfigLoader } from './config-loader';
import { bindNvimPair } from './nvim/pair';
import { createRexModeController } from './rex-mode/rex-mode-controller';
import { VimModalEditor } from './vim-modal-editor';

export default function (pi: ExtensionAPI) {
  let session: { dispose: (quit?: boolean) => void } | undefined;

  const emitEvent = (channel: string, data?: unknown) => {
    pi.events.emit(channel, data);
  };

  pi.on('session_start', (_event, ctx) => {
    session?.dispose();
    const config = new ConfigLoader();

    const { error } = config.initializeConfig(ctx);
    if (error) {
      ctx.ui.notify(error, 'error');
    }

    const rexMode = createRexModeController({
      env: process.env,
      setStatus: (key, text) => ctx.ui.setStatus(key, text),
      notify: (message, type) => ctx.ui.notify(message, type),
      getTheme: () => ctx.ui.theme,
      alwaysShowStatus: config.getRexModeConfig().alwaysShowStatus,
    });
    let editor: VimModalEditor | undefined;
    const pair = bindNvimPair({
      pane: config.neovimPane,
      cwd: ctx.cwd,
      notify: message => ctx.ui.notify(message, 'warning'),
      append(text) {
        if (!editor || (ctx.ui.getEditorComponent && ctx.ui.getEditorComponent() !== createEditor)) return 'Pi editor unavailable';
        if (rexMode.isPending()) return 'Rex paste pending';
        return editor.appendNvimPrompt(text) ? undefined : 'Cannot append to the Pi draft';
      },
    });
    session = {
      dispose(quit = false) {
        pair.dispose(quit);
        rexMode.dispose();
        editor?.cleanup();
        editor = undefined;
      },
    };

    const runCommand = createCommandRunner({
      getCommands: () => pi.getCommands(),
      sendUserMessage: (content, options) => pi.sendUserMessage(content, options),
      notify: (message, type) => ctx.ui.notify(message, type),
    });

    const createEditor: NonNullable<ReturnType<typeof ctx.ui.getEditorComponent>> = (tui, theme, kb) => {
      editor?.cleanup();
      editor = new VimModalEditor(tui, theme, kb, { config, getTheme: () => ctx.ui.theme, emitEvent, runCommand, openNvim: pair.open, rexMode });

      return editor;
    };
    ctx.ui.setEditorComponent(createEditor);
  });

  pi.on('session_shutdown', event => {
    session?.dispose(event.reason === 'quit');
    session = undefined;
  });
}
