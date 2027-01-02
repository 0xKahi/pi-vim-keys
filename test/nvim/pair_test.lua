local pair = require('pi-vim-keys.pair')
local system, notify, block = vim.system, vim.notify, vim.env.REX_BLOCK
vim.env.REX_BLOCK = 'block:nvim'
local calls, errors, dir = 0, {}
vim.notify = function(message)
  table.insert(errors, message)
end

local plugin = require('pi-vim-keys')
local function check_pane(pane)
  for _, background in ipairs({ false, true }) do
    local launched = false
    vim.system = function(args)
      launched = true
      assert(args[5] == '--split=' .. pane)
      assert(args[11] == (background and '--focus=false' or '--focus=true'))
    end
    if background then
      assert(pair.ensure())
    else
      plugin.open()
    end
    assert(launched)
    pair.dispose()
  end
end

-- No setup is required, including when input starts a background pairing.
check_pane('right')
plugin.setup({ pane = 'left' })
check_pane('left')
for _, pane in ipairs({ 'up', '', false, 1 }) do
  local ok, err = pcall(plugin.setup, { pane = pane })
  assert(not ok and err:find("pane must be 'left' or 'right'", 1, true))
end
check_pane('left')
plugin.setup({ pane = 'right' })
check_pane('right')
plugin.setup({ pane = 'left' })
plugin.setup({})
check_pane('right')
plugin.setup()

vim.system = function(args, _, done)
  calls = calls + 1
  dir = vim.fs.dirname(args[9]:match('=(.+)'))
  done({ code = 0, stdout = '{"block_ids":["block:pi"]}' })
end
pair.open(nil, 30)
assert(vim.wait(500, function()
  return #errors == 1
end))
assert(not vim.uv.fs_stat(dir) and calls == 1 and errors[1]:find('timed out'))
vim.system = function()
  error('missing Rex')
end
pair.open()
assert(#errors == 2 and errors[2]:find('Cannot launch'))
vim.env.REX_BLOCK = ''
pair.open()
assert(errors[3]:find('inside Rex'))
vim.env.REX_BLOCK = 'block:nvim'

local bin_dir = vim.env.REX_BIN_DIR
local tmp = vim.fn.tempname()
vim.fn.mkdir(tmp)
vim.fn.writefile({ '#!/bin/sh' }, tmp .. '/rex')
vim.fn.setfperm(tmp .. '/rex', 'rwx------')
vim.env.REX_BIN_DIR = tmp
local killed = false
vim.system = function(args)
  assert(args[1] == tmp .. '/rex')
  return {
    is_closing = function()
      return false
    end,
    kill = function(_, signal)
      killed = signal == 15
    end,
  }
end
pair.open()
pair.dispose()
assert(killed)
vim.env.REX_BIN_DIR = bin_dir
vim.fn.delete(tmp, 'rf')

local function connect(role, id)
  local client = assert(vim.uv.new_pipe(false))
  local split
  local connected = false
  vim.system = function(args, _, done)
    split = done
    client:connect(args[9]:match('=(.+)'), function(err)
      assert(not err)
      local generation = role == 'pi' and 1 or nil
      local hello = { type = 'hello', version = 3, generation = generation, role = role, block = id }
      client:write(vim.json.encode(hello) .. '\n')
      connected = true
    end)
  end
  pair.open()
  assert(vim.wait(500, function()
    return connected
  end))
  assert(not pair.connected())
  split({ code = 0, stdout = '{"block_ids":["block:pi"]}' })
  return client
end

for _, hello in ipairs({ { 'pi', 'block:other' }, { 'nvim', 'block:pi' } }) do
  local before = #errors
  local client = connect(hello[1], hello[2])
  assert(vim.wait(500, function()
    return #errors > before
  end))
  assert(errors[#errors]:find('versions') and not pair.connected())
  client:close()
end

for _, failure in ipairs({ 'timeout', 'malformed' }) do
  local client = connect('pi', 'block:pi')
  assert(vim.wait(500, function()
    return pair.connected() ~= nil
  end))
  local defer = vim.defer_fn
  vim.defer_fn = function(callback, ms)
    assert(ms == 5000)
    return defer(callback, failure == 'timeout' and 30 or 1000)
  end
  local warning
  pair.send(pair.connected(), 'note', function(err)
    warning = err
  end)
  vim.defer_fn = defer
  if failure == 'malformed' then
    client:write('{}\n')
  end
  assert(vim.wait(500, function()
    return warning ~= nil
  end))
  assert(warning:find('uncertain') and not pair.connected())
  if failure == 'malformed' then
    assert(warning:find('versions'))
  end
  client:close()
end
-- Announcements must strictly increase, and every new attempt starts at 1 again.
for _, stale in ipairs({ 1, 2 }) do
  local client = connect('pi', 'block:pi')
  assert(vim.wait(500, function()
    return pair.connected() ~= nil
  end))
  assert(pair.connected().generation == 1)
  client:write('{"type":"generation","generation":2}\n')
  assert(vim.wait(500, function()
    return pair.connected().generation == 2
  end))
  local before = #errors
  client:write('{"type":"generation","generation":' .. stale .. '}\n')
  assert(vim.wait(500, function()
    return #errors > before
  end))
  assert(errors[#errors]:find('versions') and not pair.connected())
  client:close()
end
pair.dispose()
vim.system, vim.notify, vim.env.REX_BLOCK = system, notify, block
