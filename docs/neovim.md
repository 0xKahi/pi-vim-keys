# Neovim companion

Append notes to Pi’s draft from Neovim without submitting them. Review and submit in Pi, or use `u` and `U` in normal mode to undo and redo one note at a time.

## Requirements

- Neovim 0.11+
- Pi extension: `pi install npm:@0xkahi/pi-vim-keys`

## Supported Terminals
- rex
- tmux (TBD)

## Setup

For **lazy.nvim**, add this plugin spec:

```lua
return {
  '0xKahi/pi-vim-keys',
  lazy = (vim.env.PI_VIM_KEYS_SOCKET or '') == '', -- Load at startup when launched by Pi.
  dependencies = {
    { 'folke/snacks.nvim', opts = { input = { enabled = true } } },
  },
  keys = {
    { '<leader>oo', function() require('pi-vim-keys').open() end },
    { '<leader>op', function() require('pi-vim-keys').input() end },
    { '<leader>op', function() require('pi-vim-keys').input('@this ') end, mode = 'x' },
  },
  opts = { pane = 'right' }, -- supports 'left' or 'right'
}
```

Without lazy.nvim, enable [Snacks input](https://github.com/folke/snacks.nvim) and call `require('pi-vim-keys').setup({})` at startup.


| Option | Default | Description |
| --- | --- | --- |
| `pane` | `'right'` | Open Pi to the `'left'` or `'right'` of Neovim. |

To launch Neovim from Pi instead, configure [`pi.vimKeys.nvimOpen` and `neovim.pane`](configuration.md#neovim).

## Reference completions

Type a standalone `@` in the prompt. In the native menu, press **Tab** to cycle and **Enter** to insert a reference. With the menu closed, **Enter** appends the note to Pi’s draft and **Esc** cancels.

| Reference | Expands to | Example |
| --- | --- | --- |
| `@this` | Current file and cursor line or selected line range | `src/main.lua:8` or `src/main.lua:8-12` |
| `@buffer` | Current file path | `src/main.lua` |
| `@buffers` | Distinct listed files, one per line | `src/main.lua`<br>`src/util.lua` |
| `@diagnostics` | Diagnostics for the current buffer, limited to those overlapping a visual selection if present | `src/main.lua:8: Unused variable` |

References expand when you confirm. They don’t copy source code, so save changes before asking Pi to read the file.

**Optional blink.cmp previews:** Set `styles.input.b.completion = true` in Snacks (affects all Snacks inputs), allow blink in the prompt, and include the `lsp` source. Otherwise the prompt uses native completion.
