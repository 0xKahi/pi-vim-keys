# Repository Atlas: pi-vim-keys

## Project Responsibility

`@0xkahi/pi-vim-keys` is a Pi extension that replaces the host editor component with a Vim-style modal editor. It provides normal, insert, visual, visual-line, and alt-screen transcript-navigation modes; Vim movement/edit commands; configurable insert-to-normal sequences; leader-key application commands; visual selection rendering; fullscreen mouse gestures; and mode-aware terminal cursor behavior.

The repository's core responsibility is to bridge Pi's extension lifecycle and TUI editor APIs with a typed modal-editing layer. Pi runtime code lives under `src/`, the optional Neovim companion under `lua/pi-vim-keys/`, generated/user-facing configuration artifacts live under `assets/`, and development-time schema generation lives under `scripts/`.

## System Entry Points

| Path | Role |
|------|------|
| `src/index.ts` | Extension entry point. Registers `session_start` / `session_shutdown`, initializes `ConfigLoader` and a session-scoped `RexModeController`, installs the `VimModalEditor` factory with `ctx.ui.setEditorComponent`, and restores editor resources on shutdown. |
| `src/mini/index.ts` (`./mini`) | Side-effect-free `PiMiniVim` factory and config schema for extensions that embed Vim controls. |
| `src/vim-modal-editor.ts` | Main editor shell. Extends Pi's `CustomEditor`, delegates Vim behavior to the shared engine, and owns Rex paste, alt-screen, and app/extension actions. |
| `src/editor/mouse-controller.ts` | Per-control fullscreen mouse capture and gesture dispatch using hit testing from the last render. |
| `src/editor/alt-screen-controller.ts` | Fullscreen transcript adapter: public `TuiAltScreen` scrolling plus feature-detected private APIs for half-page sizing and search. |
| `src/config-loader.ts` | Runtime configuration pipeline. Loads global/project extension config files, validates and merges them with Zod schemas, then exposes normalized getters for colors, remaps, keybindings, and rex-mode settings. |
| `package.json` | Package manifest, Pi extension declaration (`pi.extensions: ["./src/index.ts"]`), npm publish whitelist, dependency list, and development scripts (`lint`, `type-check`, `test`, `buildSchema`). |
| `scripts/build-schema.ts` | Build-time CLI that writes the generated Draft 7 JSON Schema to `assets/config.schema.json`. |
| `assets/config.schema.json` | Published JSON Schema mirror of the runtime Zod config schema for IDE/user validation. |

## Repository Directory Map

| Directory | Responsibility Summary | Detailed Map |
|-----------|------------------------|--------------|
| `src/` | Runtime extension layer: Pi lifecycle integration, modal editor orchestration, config loading, shared constants, and domain types. | [src/codemap.md](src/codemap.md) |
| `src/config/` | Layered mini config resolver and override schema. | [Resolver](src/config/resolve-vim-config.ts) |
| `src/engine/` | Shared Vim modes and command dispatch for the main editor and mini controls. | [src/engine/codemap.md](src/engine/codemap.md) |
| `src/mini/` | Embeddable multiline Vim editor and single-row Vim input. | [src/mini/codemap.md](src/mini/codemap.md) |
| `src/editor/` | Low-level editor adapter layer for movement, text mutation, visual selection anchoring, visual highlight rendering, and terminal hardware cursor control. | [src/editor/codemap.md](src/editor/codemap.md) |
| `src/key-sequencer/` | Stateful multi-key sequence detection for mode-specific Vim chords and configured leader/app keybindings. | [src/key-sequencer/codemap.md](src/key-sequencer/codemap.md) |
| `src/key-sequencer/strategies/` | Concrete `KeySequenceStrategy` implementations for fixed multi-character, timeout-based, and schema-validated sequence families. | [src/key-sequencer/strategies/codemap.md](src/key-sequencer/strategies/codemap.md) |
| `src/nvim/` | Live draft delivery, local socket protocol and Rex pairing. | [src/nvim/codemap.md](src/nvim/codemap.md) |
| `lua/pi-vim-keys/` | Optional Neovim companion: Rex launch, Snacks input and location-only references. | [Companion](docs/neovim.md) |
| `src/rex-mode/` | Session-scoped Rex paste routing, availability checks, CLI invocation, and footer status. | [src/rex-mode/codemap.md](src/rex-mode/codemap.md) |
| `src/schemas/` | Zod source-of-truth schemas for valid keys, keybinding targets, and the full pi-vim-keys configuration object. | [src/schemas/codemap.md](src/schemas/codemap.md) |
| `src/utils/` | Stateless utilities for ANSI styling, input debugging, config path discovery, Vim mode labels, and child editor utilities. | [src/utils/codemap.md](src/utils/codemap.md) |
| `src/utils/editor/` | Runtime-safe local copy of Pi TUI word wrapping plus a test-only Pi internals bridge for parity verification. | [src/utils/editor/codemap.md](src/utils/editor/codemap.md) |
| `scripts/` | Bun-based schema generation scripts that convert the runtime Zod config schema into the published JSON Schema artifact. | [scripts/codemap.md](scripts/codemap.md) |
| `assets/` | Static package artifacts: generated config schema and README/demo media. | [assets/codemap.md](assets/codemap.md) |

## Runtime Control Flow

1. Pi loads `src/index.ts` through `package.json#pi.extensions`.
2. On `session_start`, the extension constructs `ConfigLoader` and calls `initializeConfig(ctx)`.
3. `ConfigLoader` resolves global and project config paths, parses JSON files when present, validates partial layers with `PartialPiVimKeysConfigSchema`, merges them over `PiVimKeysConfigSchema.parse({})`, and indexes direct/leader app keybindings.
4. The extension creates a Rex-mode controller that starts off each session, then installs a custom editor factory. Each `VimModalEditor` receives the active TUI, theme, keybindings manager, resolved config, theme getter, event emitter, command runner, and the shared session controller.
5. `VimModalEditor.handleInput` forwards a pending Rex bracketed paste to the base editor without changing modes; otherwise it routes raw input to the current mode handler. Each handler first asks its mode-specific `KeySequencer` to resolve pending/completed chord state, then dispatches movement, editing, visual selection, app-command, or fallback insert behavior.
6. Editor operations are delegated to controllers in `src/editor/`: movement updates cursor internals, text edits transact buffer/undo/register state, visual compass produces anchored ranges, and visual highlighting overlays selection styling onto Pi's rendered rows. `AltScreenController` adapts fullscreen transcript navigation and search for alt-screen mode, entered only from normal mode via a `keybinds` target of `pi.vimKeys.altScreenMode`, with no default binding.
7. Pi renders the base editor first. The extension then strips fake-cursor styling when hardware cursor mode is active, overlays visual selection using the hidden-line count captured by the `renderTopBorder` hook, and composes the mode/pending-key label inside the `renderBottomBorder` override (calling `super` so Pi's border color and scroll indicators survive). Alt-screen mode shows `ALT-S` in the bottom border using configurable `colors.altScreen` (default `#ED7892`), while retaining the normal block cursor shape.
8. Fullscreen left clicks move the active cursor, drags start character selections, and double/triple clicks select words/logical lines. The main editor and mini controls share the same Vim visual operations, including `c` to change a selection. Set `mouse: false` for native handling.
9. The opt-in `pi.vimKeys.nvimOpen` editor action launches or focuses Neovim. Each confirmed note appends directly to the paired editor as one undoable edit without submitting.
10. Session shutdown or replacement detaches the draft from the process-owned Neovim pair (closed on quit), disposes the Rex-mode controller and calls `VimModalEditor.cleanup()` to restore terminal cursor state.

## Build and Configuration Flow

1. Source configuration contracts are defined in `src/schemas/` with Zod and consumed at runtime by `ConfigLoader`. Action targets union `VimKeysEditorKeybindSchema`, `AppKeybindingSchema`, `ExternalExtensionKeybindSchema` (renamed from `ExtensionKeybindSchema`, retaining the `pi.vimKeys.event:` prefix), and `CommandKeybindSchema` (`pi.vimKeys.command:<name>` with optional arguments).
2. `bun run buildSchema` executes `scripts/build-schema.ts`, which calls `createConfigJsonSchema()` from `scripts/build-schema-document.ts`.
3. The generator converts `PiVimKeysConfigSchema` into Draft 7 JSON Schema and writes `assets/config.schema.json`.
4. `package.json#files` publishes `src/`, docs, `assets/config.schema.json`, `assets/example.gif`, `README.md`, and `LICENSE`.

## Integration Points

- **Pi host API**: `@earendil-works/pi-coding-agent` supplies `ExtensionAPI`, `ExtensionContext`, and `CustomEditor` for lifecycle and editor replacement.
- **Terminal UI**: `@earendil-works/pi-tui` supplies key parsing/matching, TUI rendering primitives, terminal cursor behavior, text measurement, and theme/keybinding services.
- **Schema/runtime validation**: `zod` validates JSON configuration at runtime and generates the public JSON Schema artifact at build time.
- **Filesystem configuration**: global config is resolved below the Pi agent directory; project config is resolved below `.pi/extensions/<EXTENSION_ID>/config.json` in the current working directory.
- **App/extension events**: configured normal-mode keybindings map Vim keys to built-in editor actions (`pi.vimKeys.altScreenMode`, `pi.vimKeys.toggleRexMode`, `pi.vimKeys.rexPaste`, and `pi.vimKeys.nvimOpen`), Pi app actions, namespaced external extension events (`pi.vimKeys.event:*`), or extension-registered slash commands (`pi.vimKeys.command:<name>`). Only the external events are emitted through the host event bus.
- **Rex CLI**: when Rex-mode is enabled, `pi.vimKeys.rexPaste` runs `rex do pane.paste` and shows pending state in Pi's footer until a bracketed paste arrives or the request ends. When off, the action uses Pi's native clipboard handler.

## Excluded From Codemap Scope

Tests, documentation prose, translations, dependency folders, build outputs, `.pi/` private/runtime folders, and generated logs are intentionally excluded from hash tracking. Consult `test/` for behavior verification and `docs/` / `README.md` for user-facing command documentation.
