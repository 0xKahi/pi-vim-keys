local plugin = require('pi-vim-keys')
local pair = require('pi-vim-keys.pair')
local notify, ensure, send = vim.notify, pair.ensure, pair.send
local warnings = {}
vim.notify = function(msg)
  warnings[#warnings + 1] = msg
end
local peer = { cwd = vim.fn.getcwd() }
local attempts = 0
pair.ensure = function()
  attempts = attempts + 1
  return peer
end
local calls, finish, confirm, default, closed = 0, nil, nil, nil, false
pair.send = function(target, text, done)
  assert(target == peer and text == 'note')
  calls = calls + 1
  finish = done
end
package.preload.snacks = function()
  error('missing')
end
plugin.input()
assert(warnings[1]:find('Snacks'))
package.preload.snacks = nil
package.loaded.snacks = {}
plugin.input()
package.loaded.snacks = { config = { input = { enabled = false } }, input = function() end }
plugin.input()
assert(attempts == 0, 'unavailable Snacks input must not launch Pi')
local options
package.loaded.snacks = {
  input = function(opts, callback)
    options = opts
    confirm = callback
    default = opts.default
    assert(opts.win.keys.i_esc[2] == 'cancel')
    return {
      valid = function()
        return true
      end,
      close = function()
        closed = true
      end,
    }
  end,
}
plugin.input('@this ')
assert(default == '@this ')
assert(options.win.relative == 'cursor' and options.win.row == -3 and options.win.col == 0)
assert(vim.deep_equal(options.highlight('é @this (@buffers) @buffer! a@this @this.org @line'), {
  { 3, 8, 'PiVimKeysReference' },
  { 10, 18, 'PiVimKeysReference' },
  { 20, 27, 'PiVimKeysReference' },
}))
local context = require('pi-vim-keys.context')
local first, matches = context.completions('é (@bu)', 7)
assert(first == 5 and vim.deep_equal(matches, { '@buffer', '@buffers' }))
first, matches = context.completions('@', 1)
assert(first == 1 and vim.deep_equal(matches, { '@buffer', '@buffers', '@diagnostics', '@this' }))
assert(not context.completions('a@bu', 4))
assert(not context.completions('@this.org', 5))
plugin.input()
assert(closed)
confirm('ignored')
plugin.input()
confirm(nil)
plugin.input()
confirm('  ')
assert(calls == 0)
plugin.input()
confirm('note')
confirm('note')
plugin.input()
assert(calls == 1)
finish(nil)
for _, message in ipairs({ 'rejected', 'Delivery uncertain', 'Pi disconnected' }) do
  plugin.input()
  confirm('note')
  finish(message)
  assert(warnings[#warnings]:find(message))
  plugin.input('@this ')
  assert(default == 'note')
  confirm(nil)
end
plugin.input()
confirm('@this')
plugin.input()
assert(default == '@this')
confirm(nil)
-- A synchronous transport failure must release pending and retain the draft.
pair.send = function()
  error('synchronous send failure')
end
plugin.input()
confirm('note')
assert(warnings[#warnings]:find('synchronous send failure'))
plugin.input()
assert(default == 'note')
confirm(nil)
plugin.input()
assert(default == nil) -- Escape/cancel discards recovered text.
confirm(nil)

plugin.input()
confirm('note')
plugin.input()
assert(default == 'note')
plugin.input() -- Toggling closed discards recovery just like Escape.
confirm('ignored')
plugin.input()
assert(default == nil)
confirm(nil)

local input = package.loaded.snacks.input
for _, window in ipairs({ {}, {
  valid = function()
    return false
  end,
} }) do
  package.loaded.snacks.input = function(_, callback)
    confirm = callback
    return window
  end
  plugin.input()
  plugin.input() -- Missing valid method or an invalid window is safe to cancel.
  confirm('ignored')
end
package.loaded.snacks.input = function(_, callback)
  plugin.input() -- Reentrant toggle before Snacks has returned a window.
  callback('ignored')
  return {}
end
plugin.input()
package.loaded.snacks.input = input
plugin.input()
assert(default == nil)
confirm(nil)
pair.ensure, pair.send = ensure, send
local system, block = vim.system, vim.env.REX_BLOCK
vim.env.REX_BLOCK = 'block:nvim'
local launches, split = 0, nil
vim.system = function(args, _, done)
  assert(args[2] == 'split' and vim.tbl_contains(args, '--focus=false'))
  launches = launches + 1
  split = done
end
plugin.input('@this ')
assert(default == '@this ' and launches == 1)
confirm('early note')
split({ code = 1 })
assert(vim.wait(500, function()
  return warnings[#warnings]:find('Cannot launch') ~= nil
end))
assert(not warnings[#warnings]:find('uncertain'))
plugin.input()
assert(default == 'early note' and launches == 2)
confirm(nil)
pair.dispose()
vim.system, vim.env.REX_BLOCK = system, block
package.loaded.snacks = nil
vim.notify = notify
