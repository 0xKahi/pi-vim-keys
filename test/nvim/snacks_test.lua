-- Exercise the installed Snacks implementation, not a stand-in input window.
local runtime = vim.env.SNACKS_RUNTIME or vim.fn.expand('~/.local/share/nvim/lazy/snacks.nvim')
if vim.fn.isdirectory(runtime) ~= 1 then
  print('SKIP real Snacks: set SNACKS_RUNTIME to snacks.nvim')
  return
end
vim.opt.runtimepath:append(runtime)
vim.o.lines, vim.o.columns = 40, 120
local snacks = require('snacks')
snacks.setup({ input = { enabled = true } })
local input = snacks.input
local window
snacks.input = setmetatable({}, {
  __call = function(_, ...)
    window = input(...)
    return window
  end,
  __index = input,
})
local plugin = require('pi-vim-keys')
local pair = require('pi-vim-keys.pair')
local system, notify, block = vim.system, vim.notify, vim.env.REX_BLOCK
local warnings, launches, split, client, frames = {}, 0, nil, nil, {}
vim.notify = function(message)
  warnings[#warnings + 1] = message
end
vim.env.REX_BLOCK = 'block:nvim'
vim.system = function(args, _, done)
  assert(args[2] == 'split' and vim.tbl_contains(args, '--focus=false'))
  launches = launches + 1
  split = done
  local address = args[9]:match('=(.+)')
  client = assert(vim.uv.new_pipe(false))
  client:connect(
    address,
    vim.schedule_wrap(function(err)
      assert(not err)
      -- The rebind announcement shares the handshake chunk, after any launch-time confirmation.
      client:write(
        '{"type":"hello","version":3,"generation":1,"role":"pi","block":"block:pi"}\n'
          .. '{"type":"generation","generation":2}\n'
      )
      local partial = ''
      client:read_start(vim.schedule_wrap(function(read_err, chunk)
        assert(not read_err)
        if not chunk then
          return
        end
        partial = partial .. chunk
        while true do
          local last = partial:find('\n', 1, true)
          if not last then
            return
          end
          frames[#frames + 1] = vim.json.decode(partial:sub(1, last - 1))
          partial = partial:sub(last + 1)
        end
      end))
    end)
  )
end
local function wait(predicate)
  assert(vim.wait(1000, predicate), 'Snacks/socket outcome timed out')
end
local function settle()
  vim.wait(20, function()
    return false
  end)
end
local function set(text)
  vim.api.nvim_buf_set_lines(window.buf, 0, -1, false, { text })
  vim.api.nvim_win_set_cursor(window.win, { 1, #text })
end
local function confirm(text)
  set(text)
  window:execute('confirm')
  settle()
end
local function cancel()
  window:execute('cancel')
  settle()
end
local source = vim.api.nvim_create_buf(true, false)
vim.api.nvim_set_current_buf(source)
vim.api.nvim_buf_set_name(source, vim.fn.getcwd() .. '/snacks-source.lua')
vim.api.nvim_buf_set_lines(source, 0, -1, false, { 'secret one', 'secret two', 'secret three', 'secret four' })
vim.api.nvim_win_set_cursor(0, { 2, 0 })
vim.cmd('normal! Vj')
local source_win = vim.api.nvim_get_current_win()
plugin.input('@this ')
assert(launches == 1 and window:valid() and window:text() == '@this ')
assert(vim.api.nvim_get_current_win() == window.win)
assert(window.opts.relative == 'cursor' and window.opts.row == -3 and window.opts.col == 0)
assert(vim.bo[window.buf].completefunc == "v:lua.require'pi-vim-keys.input'.complete")
assert(vim.inspect(window.opts.title):find('Add to Pi draft'))
local marks = vim.api.nvim_buf_get_extmarks(window.buf, vim.api.nvim_create_namespace('snacks.input'), 0, -1, {})
assert(#marks == 1)
set('@bu')
local complete = require('pi-vim-keys.input').complete
assert(complete(1) == 0 and vim.deep_equal(complete(0), { '@buffer', '@buffers' }))
confirm('Review @this')
assert(vim.api.nvim_get_current_win() == source_win)
assert(#frames == 0 and launches == 1)
plugin.input('ignored while waiting')
assert(launches == 1 and warnings[#warnings]:find('Waiting'))
split({ code = 0, stdout = '{"block_ids":["block:pi"]}' })
wait(function()
  return #frames == 2
end)
assert(frames[1].version == 3 and frames[1].generation == nil and frames[2].type == 'append')
assert(frames[2].generation == 1 and pair.connected().generation == 2)
assert(frames[2].text == 'Review snacks-source.lua:2-3')
client:write('{"type":"accepted","id":1}\n')
settle()
assert(#frames == 2 and launches == 1)

-- Whitespace, Escape's cancel action and toggle-close never send or focus Pi.
plugin.input('   ')
confirm('   ')
plugin.input('escape')
assert(window.opts.keys.i_esc[2] == 'cancel')
cancel()
plugin.input('toggle')
plugin.input()
settle()
assert(not window:valid() and #frames == 2 and launches == 1)

-- Probe eligibility in the prompt, never in the captured source.
local modules = { 'blink.cmp', 'blink.cmp.completion', 'blink.cmp.config', 'blink.cmp.sources.lib' }
local function mock(enabled, lsp)
  package.loaded[modules[1]] = {
    is_menu_visible = function()
      return false
    end,
    select_and_accept = function() end,
  }
  package.loaded[modules[2]] = {}
  package.loaded[modules[3]] = {
    enabled = function()
      assert(vim.api.nvim_get_current_buf() == window.buf)
      return enabled
    end,
  }
  package.loaded[modules[4]] = {
    get_enabled_providers = function()
      return { lsp = lsp }
    end,
  }
end
local function reset()
  for _, name in ipairs(modules) do
    package.loaded[name] = nil
  end
end
local function clients(buf)
  return vim.lsp.get_clients({ bufnr = buf, name = 'pi-references' })
end
for _, opts in ipairs({ { false, true }, { true, false } }) do
  mock(unpack(opts))
  plugin.input('@bu')
  settle()
  assert(#clients(window.buf) == 0 and #complete(0) == 2)
  cancel()
end
reset()
for _, lazy in ipairs({ true, false }) do
  if not lazy then
    mock(true, true)
  end
  plugin.input('@bu')
  if lazy then
    settle()
    assert(#complete(0) == 2)
    mock(true, true)
    vim.api.nvim_exec_autocmds('InsertEnter', { buffer = window.buf })
  end
  wait(function()
    return #clients(window.buf) == 1
  end)
  assert(#clients(source) == 0 and complete(1) == -3 and #complete(0) == 0)
  local id = clients(window.buf)[1].id
  local function callbacks()
    return #vim.api.nvim_get_autocmds({ buffer = window.buf, event = 'TextChangedI' })
  end
  local count = callbacks()
  window:update()
  assert(callbacks() == count and complete(1) == -3)
  if lazy then
    vim.lsp.buf_detach_client(window.buf, id)
    settle()
    assert(complete(1) == 0 and #complete(0) == 2)
  end
  cancel()
  assert(not vim.lsp.get_client_by_id(id))
  reset()
end

mock(true, true)
local provider = require('pi-vim-keys.completion')
local start, late = provider.start
provider.start = function()
  error('failed startup')
end
plugin.input('@bu')
settle()
assert(#complete(0) == 2)
cancel()
provider.start = function(_, _, ready)
  late = ready
  return 999999
end
plugin.input('@bu')
settle()
vim.wait(550)
late({ id = 999999 })
assert(#complete(0) == 2)
plugin.input()
settle()
local other = vim.api.nvim_create_buf(true, false)
vim.api.nvim_set_current_buf(other)
provider.start = start
reset()
plugin.input('@bu')
late({ id = 999999 })
assert(#complete(0) == 2 and #clients(window.buf) == 0)
cancel()
vim.api.nvim_set_current_buf(source)
vim.api.nvim_buf_delete(other, { force = true })

plugin.input('original @buffer')
confirm('original @buffer')
wait(function()
  return #frames == 3
end)
assert(frames[3].generation == 2 and frames[3].id == 2)
-- A rebind while pending updates the pair without retagging or resending.
client:write('{"type":"generation","generation":3}\n')
wait(function()
  return pair.connected().generation == 3
end)
assert(#frames == 3)
client:write('{"type":"rejected","id":2,"reason":"Editor locked"}\n')
wait(function()
  return warnings[#warnings]:find('Editor locked') ~= nil
end)
plugin.input('@this ')
assert(window:text() == 'original @buffer')
settle()
assert(#frames == 3)
-- Only an explicit confirmation resends, with the new generation and next ID.
confirm('original @buffer')
wait(function()
  return #frames == 4
end)
assert(frames[4].generation == 3 and frames[4].id == 3 and frames[4].text == frames[3].text)
client:write('{"type":"accepted","id":3}\n')
settle()

plugin.input('uncertain @buffer')
confirm('uncertain @buffer')
wait(function()
  return #frames == 5
end)
client:close()
wait(function()
  return warnings[#warnings]:find('check the Pi draft before manually retrying') ~= nil
end)
assert(not pair.connected())
-- Opening recovery may launch a new pair but must never replay it.
plugin.input('@this ')
assert(window:text() == 'uncertain @buffer' and launches == 2)
cancel()
split({ code = 1 })
settle()
if client and not client:is_closing() then
  client:close()
end
-- A confirmation during a failed launch is unsent, recoverable and never uncertain.
plugin.input('unsent original @buffer')
assert(launches == 3)
confirm('unsent original @buffer')
local before, warning_count = #frames, #warnings
split({ code = 1 })
wait(function()
  return #warnings > warning_count and warnings[#warnings]:find('Cannot launch') ~= nil
end)
assert(not warnings[#warnings]:find('uncertain') and #frames == before)
if client and not client:is_closing() then
  client:close()
end
plugin.input('@this ')
assert(window:text() == 'unsent original @buffer' and launches == 4)
cancel()
split({ code = 1 })
settle()
if client and not client:is_closing() then
  client:close()
end
assert(#frames == before)
pair.dispose()
vim.system, vim.notify, vim.env.REX_BLOCK = system, notify, block
snacks.input = input
vim.cmd.stopinsert()
print('PASS real Snacks: startup, visual prefill, completion, highlighting, cancel and recovery')
