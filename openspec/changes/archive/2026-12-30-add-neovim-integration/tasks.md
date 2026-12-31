# Tasks

## 1. Companion runtime and session data

- [x] 1.1 Add the Lua entry point, headless Neovim test runner and root stylua.toml from design.md. Verify StyLua checks pass and requiring the module on the repository runtime path loads neither Snacks nor a socket.
- [x] 1.2 Remove the Pi prompt FIFO, its capacity and count callbacks, and obsolete stack tests. Verify session teardown and editor replacement retain no pending delivery state.
- [x] 1.3 Update README.md and docs/neovim.md for direct draft editing and matched releases. Check the npm pack dry run excludes Lua runtime and includes Pi sources.

## 2. Rex pairing and local delivery

- [x] 2.1 Switch both protocol implementations to version 2 append requests and count-free replies. Exercise shared fixtures for partial, combined, malformed, oversized, legacy and forbidden submit frames in Bun and Neovim.
- [x] 2.2 Route requests to the paired session's current editor and acknowledge only successful edits. Test both launch directions with real sockets, rejection, session isolation, stale peers and cleanup.
- [x] 2.3 Wire Rex split/focus, invitation consumption, Lua open action and Pi nvim.open event to session lifecycle. Stub Rex to verify cwd, pane IDs, repeated opens, missing Rex, disconnect, shutdown and independence from clipboard mode.
- [x] 2.4 Add launch mappings, invited startup loading and troubleshooting to docs/neovim.md; check examples against exported actions and test that ordinary startup spawns nothing.

## 3. Snacks composition

- [x] 3.1 Implement source capture and the four lazy resolvers. Add headless tests for cursor and visual spans, listed files, diagnostic overlap, empty results, unnamed buffers, literal tokens and absence of source text.
- [x] 3.2 Replace stack wording with draft wording. Verify cursor-relative prefill, completion, highlighting, cancellation, focus-preserving auto-launch and one confirmation during startup with headless Neovim and Snacks.
- [x] 3.3 Update recovery messages and docs/neovim.md examples. Test launch failure, rejection, lost acknowledgements, original text taking priority over prefill and no automatic retry.

## 4. Pi editor integration

- [x] 4.1 Remove count rendering and the nvim.paste event listener. Verify normal borders and scroll indicators, no paste action and opt-in nvim.open behavior in render and host tests.
- [x] 4.2 Append each prompt as an independent paste-aware edit. Test empty and newline-terminated drafts, multiline prompts, consecutive appends, existing large paste markers, cursor, selection, mode, focus and separate undo/redo.
- [x] 4.3 Test editor replacement, active generation, unavailable editor, pending Rex paste and edit failure. Verify rejection leaves history and draft intact and delivery never submits, steers or queues follow-ups.
- [x] 4.4 Update docs/configuration.md and codemaps. Check only nvim.open is documented as an active integration binding and migration instructions cover the obsolete paste mapping.

## 5. End-to-end verification

- [x] 5.1 Run bun run lint, bun run type-check, bun test, the headless Neovim suite and StyLua checks across all Lua files; confirm all pass.
- [x] 5.2 Smoke-test both launch directions and input-first startup in Rex with two same-directory pairs. Verify isolated live drafts, focus reuse, one newline between prompts, per-note undo/redo, draft retention after Neovim closes and manual submission only.
