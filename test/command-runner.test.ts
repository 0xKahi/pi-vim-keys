import { describe, expect, it, mock } from 'bun:test';
import type { SlashCommandInfo } from '@earendil-works/pi-coding-agent';
import { createCommandRunner } from '../src/command-runner';

function command(name: string, source: SlashCommandInfo['source'] = 'extension'): SlashCommandInfo {
  return { name, source, sourceInfo: { path: '/test', source: 'local', scope: 'project', origin: 'top-level' } };
}

function setup(commands: SlashCommandInfo[] = []) {
  const getCommands = mock(() => commands);
  const sendUserMessage = mock<Parameters<typeof createCommandRunner>[0]['sendUserMessage']>(() => {});
  const notify = mock<Parameters<typeof createCommandRunner>[0]['notify']>(() => {});
  return { runCommand: createCommandRunner({ getCommands, sendUserMessage, notify }), sendUserMessage, notify, getCommands };
}

describe('command runner', () => {
  it('sends a registered extension command with prompt expansion enabled', () => {
    const { runCommand, sendUserMessage, notify } = setup([command('mcp')]);
    runCommand('pi.vimKeys.command:mcp');
    expect(sendUserMessage).toHaveBeenCalledTimes(1);
    expect(sendUserMessage).toHaveBeenCalledWith('/mcp', { expandPromptTemplates: true });
    expect(notify).not.toHaveBeenCalled();
  });

  it('trims the args and preserves their internal spacing', () => {
    const { runCommand, sendUserMessage } = setup([command('mcp')]);
    runCommand('pi.vimKeys.command:mcp\t  login  example  ');
    expect(sendUserMessage).toHaveBeenCalledWith('/mcp login  example', { expandPromptTemplates: true });
  });

  it('notifies without sending an unknown command', () => {
    const { runCommand, sendUserMessage, notify } = setup([command('mcp')]);
    runCommand('pi.vimKeys.command:nope arg');
    expect(sendUserMessage).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith('vim-keys: unknown extension command /nope', 'error');
  });

  it.each([command('review', 'prompt'), command('skill:review', 'skill')])('rejects a $source-only command', info => {
    const { runCommand, sendUserMessage, notify } = setup([info]);
    runCommand(`pi.vimKeys.command:${info.name}`);
    expect(sendUserMessage).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith(`vim-keys: unknown extension command /${info.name}`, 'error');
  });

  it('looks up commands at trigger time, including after late registration', () => {
    const commands: SlashCommandInfo[] = [];
    const { runCommand, sendUserMessage, notify, getCommands } = setup(commands);
    expect(getCommands).not.toHaveBeenCalled();
    runCommand('pi.vimKeys.command:late');
    expect(sendUserMessage).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledTimes(1);
    commands.push(command('late'));
    runCommand('pi.vimKeys.command:late');
    expect(getCommands).toHaveBeenCalledTimes(2);
    expect(sendUserMessage).toHaveBeenCalledWith('/late', { expandPromptTemplates: true });
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('notifies when sending throws synchronously', () => {
    const { runCommand, sendUserMessage, notify } = setup([command('mcp')]);
    sendUserMessage.mockImplementation(() => {
      throw new Error('send failed');
    });
    runCommand('pi.vimKeys.command:mcp');
    expect(notify).toHaveBeenCalledWith('vim-keys: failed to run /mcp: send failed', 'error');
  });

  it('notifies when an async sender rejects', async () => {
    const { runCommand, sendUserMessage, notify } = setup([command('mcp')]);
    sendUserMessage.mockImplementation(async () => {
      throw new Error('send failed');
    });
    runCommand('pi.vimKeys.command:mcp');
    await Promise.resolve();
    expect(notify).toHaveBeenCalledWith('vim-keys: failed to run /mcp: send failed', 'error');
  });
});
