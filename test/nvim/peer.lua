vim.opt.runtimepath:prepend(vim.fn.getcwd())
local invited = vim.env.PI_VIM_KEYS_SOCKET
local calls = {}
vim.system = function(args, _, done)
  calls[#calls + 1] = args
  if args[2] == 'split' then
    assert(
      args[4] == 'block:nvim' and args[5] == '--split=right' and args[7] == vim.fn.getcwd() and args[#args] == 'pi'
    )
    local path = args[9]:match('^PI_VIM_KEYS_SOCKET=(.+)$')
    assert(vim.uv.fs_stat(vim.fs.dirname(path)).mode % 512 == 448)
    io.stdout:write(path .. '\n')
    io.stdout:flush()
    done({ code = 0, stdout = '{"block_ids":["block:pi"]}' })
  else
    assert(args[2] == 'focus' and args[3] == 'block:pi')
    done({ code = 0, stdout = '' })
  end
end
local plugin = require('pi-vim-keys')
assert(not vim.env.PI_VIM_KEYS_SOCKET)
local pair = require('pi-vim-keys.pair')
local starting = pair.ensure()
assert(starting and pair.ensure() == starting and not pair.connected())
plugin.open()
assert(#calls == (invited and 0 or 1))
local received = {}
for i, text in ipairs({ 'note 🌱', '  ', 'B' }) do
  pair.send(pair.ensure(), text, function(err)
    received[i] = err or true
  end)
  if i == 1 then
    assert(vim.wait(2500, function()
      return pair.connected() == starting
    end))
    plugin.open()
    assert(pair.ensure() == starting and #calls == (invited and 1 or 2))
  end
  assert(vim.wait(1500, function()
    return received[i] ~= nil
  end))
end
assert(received[1] == true and type(received[2]) == 'string' and received[3] == true)
assert(vim.wait(2500, function()
  return not pair.connected()
end))
