# Design

## Context

- `src/vim-modal-editor.ts` `handleActionCommands()` resolves a bound target through `ConfigLoader.getActionKeybindingForKey()` and dispatches in order: vim-keys editor action -> Pi app action -> otherwise `emitEvent(bind, '')`. Any new target type must be checked before that catch-all fallback.
- `VimModalEditor` has no access to `ExtensionAPI` (`pi`) or the session `ctx`; `src/index.ts` injects session capabilities (`emitEvent`, `rexMode`) through constructor options.
- Pi's `sendUserMessage(text, { expandPromptTemplates: true })` goes through `AgentSession.prompt()`: it runs a matching **extension** command (`_tryExecuteExtensionCommand`), otherwise expands skills/prompt templates and **sends the text to the model**. Built-in TUI commands (`/model`, `/tree`, ...) are handled only by interactive mode's editor submit handler, so they would leak to the model through this path.
- `pi.getCommands()` returns `SlashCommandInfo[]` with `source: "extension" | "prompt" | "skill"`. Pi's own `/mcp` is a built-in *extension* and reports `source: "extension"`.

## Goals / Non-Goals

**Goals:**
- Run extension commands from a keybind without touching the editor draft.
- Guarantee an unknown name never reaches the model.

**Non-Goals:**
- Built-in TUI commands, prompt templates, skills.
- Mini editor (`./mini`) support.
- Config-load-time validation that a command exists.

## Decisions

### 1. Target format: `pi.vimKeys.command:<name>[ <args>]`
Schema: `z.templateLiteral([z.literal('pi.vimKeys.command:'), z.string().min(1)])` (or an equivalent refinement if the template literal cannot carry `min`), exported as `CommandKeybindSchema` and added to `CombinedKeybindSchema`. Parsing at dispatch: strip the prefix, `name` = text up to the first whitespace, `args` = the rest trimmed. A whitespace-only name is treated as empty.
- *Alternative:* a separate `{ command, args }` object value. Rejected: every other target is a string, and config/JSON Schema would need a second value shape.

### 2. Dispatch through `pi.sendUserMessage`, guarded by `pi.getCommands()`
A small factory `createCommandRunner({ getCommands, sendUserMessage, notify })` (new module, e.g. `src/command-runner.ts`, so it can be unit-tested without Pi) returns `runCommand(target)`; `src/index.ts` wires it per session with `pi` and `ctx`:
1. Look up `pi.getCommands().find(c => c.name === name && c.source === 'extension')`.
2. Missing -> `ctx.ui.notify(\`vim-keys: unknown extension command /${name}\`, 'error')` and return.
3. Found -> `pi.sendUserMessage(args ? \`/${name} ${args}\` : \`/${name}\`, { expandPromptTemplates: true })`, with a `.catch` that notifies the error.

The guard makes the `sendUserMessage` path safe: since the name is a registered extension command, `prompt()` always takes the extension-command branch and never builds a model turn.
- *Alternative:* call the editor's `onSubmit('/name')`. Rejected: it supports built-ins, which are out of scope, and built-in handlers clear the draft and push to history.
- *Alternative:* allow `prompt`/`skill` sources. Rejected by the user: a keypress must not start a model turn.

### 3. Inject a callback, not `pi`
Add `runCommand: (target: string) => void` to `VimModalEditor` options (alongside `emitEvent`). The editor only recognizes the prefix and delegates, which keeps Pi API usage in `index.ts` and makes the editor testable with a mock.
- `handleActionCommands` order becomes: editor action -> `CommandKeybindSchema` -> app action -> `emitEvent`. Command targets return `true` (consumed) whether or not the command exists.

### 4. Existence checked at trigger time
Extensions may register commands after `session_start` handlers run, so the lookup happens on every keypress. `getCommands()` is a cheap in-memory list.

## Risks / Trade-offs

- [Command name shadowed by a built-in, e.g. an extension registers `tree`] -> `prompt()` dispatches the extension command, which is what the guard verified; built-in handling is never involved on this path.
- [Command runs while the agent is streaming] -> extension commands execute immediately in `prompt()` regardless of streaming; no queueing concerns.
- [Pi changes `sendUserMessage` semantics] -> covered by an editor-level test with a mocked runner plus an `index.ts`-level test of the guard; behavior is anchored to the public `ExtensionAPI` types.
- [Error notification vs. silent ignore] -> chose `notify(..., 'error')`, consistent with config errors surfaced in `src/index.ts`.
