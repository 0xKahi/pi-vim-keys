# Tasks

## 1. Prompt-local completion provider

- [x] 1.1 Add an in-process Lua LSP transport under lua/pi-vim-keys/ and verify initialization, @ trigger, resolve capability, cancellation and shutdown with a headless Neovim client.
- [x] 1.2 Adapt context.completions to LSP text edits. Extend test/nvim/ coverage for all four tokens, email/domain exclusions, punctuation and multibyte offsets; applying an edit must preserve surrounding text and insert exactly one @.
- [x] 1.3 Resolve known items lazily against the captured context. Test selection ranges, listed files, filtered diagnostics, unavailable sources and stale items; verify no source lines or sends and no diagnostic lookup during candidate listing.

## 2. Automatic selection and fallback

- [x] 2.1 Give input.lua a per-prompt completion owner. Test active and lazy-loaded blink.cmp, absent or disabled frontend and disabled LSP source; verify a single Pi suggestion path and no changes to other buffers.
- [x] 2.2 Guard startup, timeout, resize, detach and cleanup. Extend test/nvim/snacks_test.lua to verify native Tab/Enter recovery, no duplicate callbacks, no client leaks on close and no late results after reopening from a different source.
- [x] 2.3 Integrate menu acceptance with Snacks confirmation. Test that accepting a reference keeps the note editable, cancellation sends nothing and later confirmation sends one freshly resolved note after diagnostics change.
- [x] 2.4 Update docs/neovim.md with blink.cmp eligibility, frontend mappings, preview behavior and native fallback; check the instructions against both prompt modes.

## 3. End-to-end verification

- [x] 3.1 Run the Neovim companion suite and exercise real Snacks input with and without blink.cmp on supported Neovim. Record versions and verify one menu, literal insertion, optional documentation, Escape, separate confirmation and reopening without stale state.
