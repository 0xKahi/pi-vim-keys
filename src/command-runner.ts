import type { ExtensionAPI, ExtensionUIContext } from '@earendil-works/pi-coding-agent';
import { COMMAND_KEYBIND_PREFIX } from './schemas/keybind.schema';

type SendUserMessage = ExtensionAPI['sendUserMessage'];

type CommandRunnerOptions = {
  getCommands: ExtensionAPI['getCommands'];
  // Pi's public API returns void; also handle rejections from async senders.
  sendUserMessage: (...args: Parameters<SendUserMessage>) => ReturnType<SendUserMessage> | Promise<void>;
  notify: ExtensionUIContext['notify'];
};

export function createCommandRunner({ getCommands, sendUserMessage, notify }: CommandRunnerOptions) {
  return (target: string): void => {
    const command = target.slice(COMMAND_KEYBIND_PREFIX.length);
    const separator = command.search(/\s/);
    const name = separator === -1 ? command : command.slice(0, separator);
    const args = separator === -1 ? '' : command.slice(separator).trim();

    if (!getCommands().find(c => c.name === name && c.source === 'extension')) {
      notify(`vim-keys: unknown extension command /${name}`, 'error');
      return;
    }

    const notifyFailure = (error: unknown) => {
      notify(`vim-keys: failed to run /${name}: ${error instanceof Error ? error.message : String(error)}`, 'error');
    };

    try {
      void Promise.resolve(sendUserMessage(args ? `/${name} ${args}` : `/${name}`, { expandPromptTemplates: true })).catch(notifyFailure);
    } catch (error) {
      notifyFailure(error);
    }
  };
}
