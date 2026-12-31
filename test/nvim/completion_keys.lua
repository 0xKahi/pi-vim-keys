-- Run with a real input loop, not -l: PI_TEST_MODE=native|detach|blink
local mode = vim.env.PI_TEST_MODE
vim.opt.runtimepath:prepend(vim.fn.getcwd())
vim.o.lines, vim.o.columns = 40, 120
local function runtime(name, env)
  vim.opt.runtimepath:append(vim.env[env] or vim.fn.expand('~/.local/share/nvim/lazy/' .. name))
end
runtime('snacks.nvim', 'SNACKS_RUNTIME')
require('snacks').setup({ input = { enabled = true }, styles = { input = { b = { completion = mode ~= 'native' } } } })
local blink
if mode ~= 'native' then
  runtime('blink.cmp', 'BLINK_RUNTIME')
  blink = require('blink.cmp')
  blink.setup({
    fuzzy = { implementation = 'lua' },
    sources = { default = { 'lsp' } },
    completion = { list = { selection = { preselect = true, auto_insert = false } } },
  })
end
local pair = require('pi-vim-keys.pair')
local sent = {}
pair.ensure = function()
  return { cwd = vim.fn.getcwd() }
end
pair.send = function(_, text, done)
  table.insert(sent, text)
  done()
end
local input = require('pi-vim-keys.input')
local buf = vim.api.nvim_get_current_buf()
vim.api.nvim_buf_set_name(buf, vim.fn.getcwd() .. '/keys.lua')
local ns = vim.api.nvim_create_namespace('pi-test')
local function diagnostics(message)
  vim.diagnostic.set(ns, buf, { { lnum = 0, col = 0, message = message } })
end
local function keys(s)
  vim.api.nvim_feedkeys(vim.keycode(s), 'mt', false)
end
local function clients()
  return vim.lsp.get_clients({ name = 'pi-references' })
end
local function pause()
  coroutine.yield()
end
local function test()
  diagnostics('old')
  for pass = 1, 2 do
    input.toggle()
    pause()
    if mode == 'detach' then
      vim.lsp.buf_detach_client(0, assert(clients()[1]).id)
      pause()
    end
    keys('@')
    pause()
    if mode == 'blink' then
      assert(blink.is_menu_visible() and vim.fn.pumvisible() == 0)
      assert(#blink.get_items() == 4)
      keys('di')
      pause()
      assert(#blink.get_items() == 1)
      blink.show_documentation()
      pause()
      assert(blink.is_documentation_visible())
    else
      assert(vim.fn.pumvisible() == 1 and #clients() == 0)
      keys('<Tab>')
      pause()
    end
    keys('<CR>')
    pause()
    local expected = mode == 'blink' and '@diagnostics' or '@buffer'
    assert(vim.api.nvim_get_current_line() == expected and #sent == 0)
    if pass == 1 then
      keys('<Esc>')
      pause()
      assert(#sent == 0 and #clients() == 0)
      vim.cmd('enew')
      buf = vim.api.nvim_get_current_buf()
      vim.api.nvim_buf_set_name(buf, vim.fn.getcwd() .. '/other.lua')
      diagnostics('old')
    else
      diagnostics('new')
      keys('<CR>')
      pause()
      assert(#sent == 1 and sent[1] == (mode == 'blink' and 'other.lua:1: new' or 'other.lua'))
      assert(#clients() == 0)
    end
  end
end
local co = coroutine.create(test)
local function step()
  local ok, err = coroutine.resume(co)
  if not ok then
    print(debug.traceback(co, err), vim.api.nvim_get_current_line(), vim.inspect(sent))
    vim.cmd('cquit')
  elseif coroutine.status(co) == 'dead' then
    print('PASS ' .. mode)
    vim.cmd('qa!')
  else
    vim.defer_fn(step, 150)
  end
end
vim.defer_fn(step, 100)
