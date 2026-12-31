# src/nvim/

## Responsibility

Pair one Pi session with one Neovim instance in Rex. Ordinary startup needs no listener or process. This integration is independent of Rex clipboard mode and the mini editors.

## Flow

1. `src/index.ts` creates one `createNvimPair` instance per session. `pair.ts` consumes an invitation or waits for the `pi.vimKeys.nvimOpen` editor action to call `pair.open`. The initiating side listens in a private temporary directory and checks the new pane ID before accepting a peer. Subsequent opens focus the connected pane.
2. `protocol.ts` decodes bounded newline-delimited JSON. Only a version 2 Neovim hello and append requests are allowed. The peer implementation is in `lua/pi-vim-keys/pair.lua` and `protocol.lua`; `input.lua` and `context.lua` handle Snacks and reference expansion.
3. The session callback checks editor ownership and the Rex paste lock. Pi acknowledges only after a successful draft edit. No socket message can submit.
4. Disconnect closes the transport without changing the draft. Session disposal closes any pending connection. Cross-runtime tests live in `test/nvim-pair.test.ts` and `test/nvim/`; host lifecycle tests live in `test/vim-modal-editor-host.test.ts`.
