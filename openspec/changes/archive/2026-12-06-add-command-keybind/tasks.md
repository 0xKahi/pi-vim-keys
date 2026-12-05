# Tasks

## 1. Config schema

- [x] 1.1 Add `CommandKeybindSchema` (`pi.vimKeys.command:` + non-empty name) to `src/schemas/keybind.schema.ts` and include it in `CombinedKeybindSchema`; verify with new cases in `test/config-schema.test.ts` (`command:mcp` and `command:mcp login` accepted, `command:` and `command:   ` rejected, `pi.vimKeys.unknown` still rejected)
- [x] 1.2 Regenerate `assets/config.schema.json` with `bun run buildSchema` and verify the diff shows the `pi.vimKeys.command:` pattern
- [x] 1.3 Update `src/schemas/codemap.md` and the root `codemap.md` target list to mention the command target; verify by grepping for `pi.vimKeys.command`

## 2. Command runner

- [x] 2.1 Create `src/command-runner.ts` with `createCommandRunner({ getCommands, sendUserMessage, notify })` that parses `<name>[ <args>]`, only accepts `source === 'extension'` commands, notifies an error for missing names without sending, and sends `/<name>[ <args>]` with `{ expandPromptTemplates: true }` otherwise (catching and notifying send failures); verify with a new `test/command-runner.test.ts` covering found, args, unknown, prompt/skill-only names, and late registration (lookup at call time)

## 3. Editor dispatch

- [x] 3.1 Add a `runCommand` option to `VimModalEditor` and a `CommandKeybindSchema` branch in `handleActionCommands` before the app-action and `emitEvent` fallback; verify with editor tests (e.g. in `test/vim-modal-editor-host.test.ts` or `test/alt-screen-mode.test.ts` style) that a bound command key in normal mode calls `runCommand` with the target, does not call `emitEvent`, leaves buffer/cursor/mode unchanged, and is not dispatched from insert mode
- [x] 3.2 Wire `createCommandRunner` in `src/index.ts` using `pi.getCommands`, `pi.sendUserMessage`, and `ctx.ui.notify`, passing it into the editor factory; verify `bun run type-check` passes and update existing test editor factories for the new option

## 4. Documentation and release

- [x] 4.1 Document `pi.vimKeys.command:<name>` in `docs/configuration.md` (extension commands only, args, error on unknown, no built-ins/prompts/skills) and add a `README.md` example (`"<leader>m": "pi.vimKeys.command:mcp"`); verify the examples validate against the schema
- [x] 4.2 Add a changeset (minor) describing the new target; verify `.changeset/` contains it

## 5. Integration check

- [x] 5.1 Run `bun run lint`, `bun run type-check`, and `bun test`, all passing; manually confirm in Pi that `<leader>m` bound to `pi.vimKeys.command:mcp` opens the MCP manager with the draft intact, and a bogus name shows an error without starting a turn
