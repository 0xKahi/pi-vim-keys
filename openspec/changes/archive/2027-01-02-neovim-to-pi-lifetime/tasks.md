# Tasks

## 1. Identify the intended draft

- [x] 1.1 Revise both protocol codecs and shared frames for generation announcements and tagged appends. Verify TypeScript and Lua protocol tests accept valid frames and reject malformed or incompatible versions.
- [x] 1.2 Update both pair handlers and test peers to preserve the generation at confirmation. Test launch-time confirmation, delayed frames after rebind, rejection recovery without replay, and ordered acknowledgements in both launch directions.
- [x] 1.3 Document the coordinated update and restart in `docs/neovim.md`; verify the instructions cover both components and mixed-version failure.

## 2. Preserve verified pairs across Pi lifecycles

- [x] 2.1 Separate the process owner from replaceable session bindings in `src/nvim/`. Test detached rejection, stale cleanup, cancelled launches, idle startup, peer loss, relaunch with current settings and idempotent quit in `test/nvim-pair.test.ts`.
- [x] 2.2 Wire reason-aware detach, rebind and quit in `src/index.ts`. Replace the disconnect expectation in `test/vim-modal-editor-host.test.ts` with fresh extension instances for new, resume, fork and reload. Assert same-peer focus without a split, current-editor-only delivery, paste locks and unavailable-editor rejection.
- [x] 2.3 Update `docs/neovim.md` and affected codemaps. Verify they distinguish cross-directory pairing from launch settings and explain manual recovery during switches.

## 3. Integration checks

- [x] 3.1 Run Bun tests, headless Neovim tests, type checking and lint; confirm all pass.
- [x] 3.2 Exercise two independent Rex pairs from opposite launch directions. Switch sessions, resume across projects, fork and reload. Verify original pane IDs, isolated drafts, no duplicate panes, and clean disconnect when either partner exits.
