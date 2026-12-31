vim.opt.runtimepath:prepend(vim.fn.getcwd())
local completion = require('pi-vim-keys.completion')
local buf = vim.api.nvim_create_buf(false, true)
local source = vim.api.nvim_create_buf(true, false)
vim.api.nvim_buf_set_name(source, vim.fn.getcwd() .. '/preview.lua')
vim.api.nvim_buf_set_lines(source, 0, -1, false, { 'secret', 'secret', 'secret' })
local captured = { bufnr = source, cwd = vim.fn.getcwd(), span = { 2, 3 } }
local client
local id = assert(completion.start(buf, captured, function(c)
  client = c
end))
assert(vim.wait(1000, function()
  return client ~= nil
end))
local provider = client.server_capabilities.completionProvider
assert(provider.resolveProvider and vim.deep_equal(provider.triggerCharacters, { '@' }))
local cancelled
local ok, request = client:request('textDocument/completion', {}, function(err)
  cancelled = err
end, buf)
assert(ok and client:cancel_request(request))
assert(vim.wait(500, function()
  return cancelled ~= nil
end) and cancelled.code == -32800)

local function list(line, character)
  vim.api.nvim_buf_set_lines(buf, 0, -1, false, { line })
  local response = assert(client:request_sync('textDocument/completion', {
    textDocument = { uri = vim.uri_from_bufnr(buf) },
    position = { line = 0, character = character },
  }, 500, buf))
  return assert(response.result)
end
local get, calls = vim.diagnostic.get, 0
vim.diagnostic.get = function(b)
  assert(b == source)
  calls = calls + 1
  return { { lnum = 0, message = 'outside' }, { lnum = 1, message = 'inside' } }
end
local all = list('@', 1)
assert(calls == 0 and not all[3].documentation)
local function preview(item)
  local result = assert(client:request_sync('completionItem/resolve', vim.deepcopy(item), 500, buf)).result
  if result.documentation then
    assert(result.documentation.kind == 'plaintext' and not result.documentation.value:find('secret'))
    return result.documentation.value
  end
end
assert(preview(all[4]) == 'preview.lua:2-3')
assert(preview(all[1]) == 'preview.lua')
assert(preview(all[2]):find('preview.lua', 1, true))
assert(preview(all[3]) == 'preview.lua:2: inside' and calls == 1)
local stale = vim.deepcopy(all[3])
stale.data.origin = -1
assert(not preview(stale) and calls == 1)
assert(not preview({ label = '@buffer @this', data = all[1].data }))
vim.diagnostic.get = get
vim.api.nvim_buf_delete(source, { force = true })
assert(not preview(all[4]))
assert(vim.deep_equal(
  vim.tbl_map(function(i)
    return i.label
  end, all),
  { '@buffer', '@buffers', '@diagnostics', '@this' }
))
for _, item in ipairs(all) do
  assert(item.textEdit.newText == item.label and item.textEdit.range.start.character == 0)
end
for _, case in ipairs({ { 'a@bu', 4 }, { '@this.org', 5 }, { '@', 2 }, { '😀@', 1 }, { '@', -1 } }) do
  assert(#list(unpack(case)) == 0)
end
for _, prefix in ipairs({ 'é (', '😀 (' }) do
  local matches = list(prefix .. '@bu)', vim.str_utfindex(prefix, 'utf-16') + 3)
  assert(#matches == 2 and matches[1].label == '@buffer' and matches[2].label == '@buffers')
  vim.lsp.util.apply_text_edits({ matches[1].textEdit }, buf, client.offset_encoding)
  assert(vim.api.nvim_buf_get_lines(buf, 0, 1, false)[1] == prefix .. '@buffer)')
end

client:stop()
assert(vim.wait(1000, function()
  return not vim.lsp.get_client_by_id(id)
end))
vim.api.nvim_buf_delete(buf, { force = true })
