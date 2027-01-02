# src/nvim/

## Responsibility

Pair one Pi process with one Neovim instance in Rex. Ordinary startup needs no listener or process. This integration is independent of Rex clipboard mode and the mini editors.

## Flow

1. `src/index.ts` calls `bindNvimPair` to attach the current draft to a versioned process slot. A verified pair survives new, resume, fork and reload across directories. Only a new launch uses the current cwd and pane setting. `pair.ts` consumes an invitation or waits for the `pi.vimKeys.nvimOpen` editor action to call `pair.open`. The initiating side listens in a private temporary directory and checks the new pane ID before accepting a peer. Subsequent opens focus the connected pane.
2. `protocol.ts` decodes bounded newline-delimited JSON. Version 3 starts each connection at generation 1. Pi announces each rebind; Neovim tags appends at confirmation. Detached or stale requests are rejected for manual recovery, never replayed. The peer implementation is in `lua/pi-vim-keys/pair.lua` and `protocol.lua`; `input.lua` and `context.lua` handle Snacks and reference expansion.
3. The session callback checks editor ownership and the Rex paste lock. Pi acknowledges only after a successful draft edit. No socket message can submit.
4. Disconnect closes the transport without changing the draft. Detach cancels unverified attempts and unreferences a verified socket. Quit closes the pair and clears the slot. Cross-runtime tests live in `test/nvim-pair.test.ts` and `test/nvim/`; host lifecycle tests live in `test/vim-modal-editor-host.test.ts`.
