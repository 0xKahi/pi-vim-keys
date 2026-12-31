local context = require('pi-vim-keys.context')
local cwd = vim.fn.tempname()
local buffers = {}
local namespace = vim.api.nvim_create_namespace('pi-vim-keys-context-test')
local original = vim.api.nvim_get_current_buf()
local listed = {}
for _, bufnr in ipairs(vim.api.nvim_list_bufs()) do
  listed[bufnr] = vim.bo[bufnr].buflisted
  vim.bo[bufnr].buflisted = false
end

local function equal(expected, actual)
  assert(vim.deep_equal(expected, actual), vim.inspect({ expected = expected, actual = actual }))
end

local function buffer(name, options)
  local bufnr = vim.api.nvim_create_buf(true, false)
  buffers[#buffers + 1] = bufnr
  if name then
    vim.api.nvim_buf_set_name(bufnr, name)
  end
  vim.api.nvim_buf_set_lines(bufnr, 0, -1, false, {
    'PRIVATE SOURCE TEXT',
    'two',
    'three',
    'four',
    'five',
    'six',
    'seven',
    'eight',
    'nine',
    'ten',
    'eleven',
    'twelve',
  })
  for key, value in pairs(options or {}) do
    vim.bo[bufnr][key] = value
  end
  vim.api.nvim_set_current_buf(bufnr)
  return bufnr
end

local function normal()
  vim.cmd('normal! ' .. vim.api.nvim_replace_termcodes('<Esc>', true, false, true))
end

local function visual(mode, anchor, cursor)
  normal()
  vim.api.nvim_win_set_cursor(0, { anchor, 0 })
  vim.cmd('normal! ' .. mode)
  vim.api.nvim_win_set_cursor(0, { cursor, 0 })
  return context.capture(cwd)
end

local file = buffer(cwd .. '/src/main.lua')
vim.api.nvim_win_set_cursor(0, { 8, 2 })
local captured = context.capture(cwd)
equal('n', captured.mode)
equal({ 8, 2 }, captured.cursor)
equal(nil, captured.span)
equal('Explain src/main.lua:8', context.resolve(captured, 'Explain @this'))
equal('src/main.lua', context.resolve(captured, '@buffer'))
equal('(src/main.lua:8), src/main.lua.', context.resolve(captured, '(@this), @buffer.'))

for _, mode in ipairs({ 'v', 'V', '\22' }) do
  local selection = visual(mode, 12, 8)
  equal(mode, selection.mode)
  equal({ 8, 12 }, selection.span)
  normal()
  equal('Explain src/main.lua:8-12', context.resolve(selection, 'Explain @this'))
end
local get_mode = vim.api.nvim_get_mode
for _, mode in ipairs({ 'vs', 'Vs', '\22s' }) do
  visual(mode:sub(1, 1), 12, 8)
  vim.api.nvim_get_mode = function()
    return { mode = mode }
  end
  local submode = context.capture(cwd)
  equal(mode, submode.mode)
  equal({ 8, 12 }, submode.span)
  vim.api.nvim_get_mode = get_mode
  normal()
end
local selection = visual('v', 8, 12)
normal()
equal({ 8, 12 }, selection.span)

-- Resolution follows the source, not a later input window or changed cwd.
local other = buffer(cwd .. '-outside/other.lua')
equal('src/main.lua:8 / src/main.lua', context.resolve(captured, '@this / @buffer'))
equal(cwd .. '-outside/other.lua:1', context.resolve(context.capture(cwd), '@this'))
local hidden = buffer(cwd .. '/hidden.lua', { buflisted = false })
local special = buffer(cwd .. '/special', { buftype = 'nofile' })
local unnamed = buffer()
equal('src/main.lua\n' .. cwd .. '-outside/other.lua', context.resolve(captured, '@buffers'))
for _, bufnr in ipairs({ file, other, hidden, special, unnamed }) do
  vim.bo[bufnr].buflisted = false
end
equal('(no files)', context.resolve(captured, '@buffers'))

local nofile = context.capture(cwd)
equal('', context.resolve(nofile, ''))
for _, token in ipairs({ '@this', '@buffer' }) do
  local value, err = context.resolve(nofile, 'keep ' .. token)
  equal(nil, value)
  assert(err:find('no file location', 1, true))
end
equal('(no diagnostics)', context.resolve(nofile, '@diagnostics'))
equal(
  '@line @unknown @this_more user@this user+@buffer.com /@this @buffers/path @@buffer',
  context.resolve(nofile, '@line @unknown @this_more user@this user+@buffer.com /@this @buffers/path @@buffer')
)

vim.diagnostic.set(namespace, file, {
  { lnum = 11, col = 0, message = 'last' },
  { lnum = 2, end_lnum = 7, col = 0, message = 'overlaps start' },
  { lnum = 8, col = 5, message = 'later @buffer' },
  { lnum = 8, col = 0, message = 'earlier\27control' },
  { lnum = 0, col = 0, message = 'outside' },
}, {})
equal(
  'src/main.lua:3-8: overlaps start\nsrc/main.lua:9: earlier control\nsrc/main.lua:9: later @buffer\nsrc/main.lua:12: last',
  context.resolve(selection, '@diagnostics')
)
local all = context.resolve(captured, '@diagnostics')
assert(all:find('src/main.lua:1: outside', 1, true))
assert(not all:find('PRIVATE SOURCE TEXT', 1, true))

-- Each requested resolver is lazy and cached; generated tokens stay literal.
local get = vim.diagnostic.get
local calls = 0
vim.diagnostic.get = function(...)
  calls = calls + 1
  return get(...)
end
equal('plain @line', context.resolve(captured, 'plain @line'))
equal(0, calls)
local doubled = context.resolve(captured, '@diagnostics\n@diagnostics')
equal(all .. '\n' .. all, doubled)
equal(1, calls)
vim.diagnostic.get = function()
  return {
    { lnum = 8, end_lnum = 2, col = 0, message = 'reversed' },
    { lnum = 9, col = 0, message = 'é\194\128\194\133\194\155\194\159世界' },
  }
end
equal('src/main.lua:9: reversed\nsrc/main.lua:10: é    世界', context.resolve(selection, '@diagnostics'))
vim.diagnostic.get = get

vim.api.nvim_set_current_buf(file)
vim.api.nvim_win_set_cursor(0, { 1, 0 })
local one = context.capture(cwd)
equal('src/main.lua:1', context.resolve(one, '@this'))
vim.api.nvim_buf_set_name(file, cwd .. '/@this.lua')
equal('@this.lua:1 @this.lua', context.resolve(one, '@this @buffer'))
vim.api.nvim_buf_set_name(file, cwd .. '/src/main.lua')
vim.api.nvim_buf_set_lines(file, 1, -1, false, {})
local value, err = context.resolve(captured, '@this')
equal(nil, value)
assert(err:find('no longer available', 1, true))
-- A stale selection errors even when the diagnostic list would be empty.
vim.diagnostic.reset(namespace, file)
value, err = context.resolve(selection, '@diagnostics')
equal(nil, value)
assert(err:find('no longer available', 1, true))
equal('(no diagnostics)', context.resolve(captured, '@diagnostics'))
vim.api.nvim_buf_delete(file, { force = true })
for _, token in ipairs({ '@this', '@buffer', '@diagnostics' }) do
  value, err = context.resolve(captured, token)
  equal(nil, value)
  assert(err:find('no longer available', 1, true))
end
equal('nothing @line', context.resolve(captured, 'nothing @line'))

normal()
vim.api.nvim_set_current_buf(original)
vim.diagnostic.reset(namespace)
for _, bufnr in ipairs(buffers) do
  if vim.api.nvim_buf_is_valid(bufnr) then
    vim.api.nvim_buf_delete(bufnr, { force = true })
  end
end
for bufnr, was_listed in pairs(listed) do
  if vim.api.nvim_buf_is_valid(bufnr) then
    vim.bo[bufnr].buflisted = was_listed
  end
end
