import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { createCommandRunner } from './command-runner';
import { ConfigLoader } from './config-loader';
import { createRexModeController, type RexModeController } from './rex-mode/rex-mode-controller';
import { VimModalEditor } from './vim-modal-editor';

export default function (pi: ExtensionAPI) {
  let cleanupEditor = () => {};
  let sessionRexMode: RexModeController | undefined;

  const emitEvent = (channel: string, data?: unknown) => {
    pi.events.emit(channel, data);
  };

  pi.on('session_start', (_event, ctx) => {
    sessionRexMode?.dispose();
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
    sessionRexMode = rexMode;

    const runCommand = createCommandRunner({
      getCommands: () => pi.getCommands(),
      sendUserMessage: (content, options) => pi.sendUserMessage(content, options),
      notify: (message, type) => ctx.ui.notify(message, type),
    });

    ctx.ui.setEditorComponent((tui, theme, kb) => {
      cleanupEditor();

      const editor = new VimModalEditor(tui, theme, kb, { config, getTheme: () => ctx.ui.theme, emitEvent, runCommand, rexMode });
      cleanupEditor = () => editor.cleanup();

      return editor;
    });
  });

  pi.on('session_shutdown', () => {
    sessionRexMode?.dispose();
    sessionRexMode = undefined;
    cleanupEditor();
    cleanupEditor = () => {};
  });
}
