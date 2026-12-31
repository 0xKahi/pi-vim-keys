local context = require('pi-vim-keys.context')
local M = {}

local function items(buf, params)
  local pos = params.position
  if
    not vim.api.nvim_buf_is_loaded(buf)
    or not params.textDocument
    or params.textDocument.uri ~= vim.lsp.util.make_text_document_params(buf).uri
    or not pos
    or type(pos.line) ~= 'number'
    or pos.line < 0
    or pos.line % 1 ~= 0
    or pos.line >= vim.api.nvim_buf_line_count(buf)
    or type(pos.character) ~= 'number'
    or pos.character < 0
    or pos.character % 1 ~= 0
  then
    return {}
  end
  local line = vim.api.nvim_buf_get_lines(buf, pos.line, pos.line + 1, true)[1]
  local col = vim.str_byteindex(line, 'utf-16', pos.character, false)
  if vim.str_utfindex(line, 'utf-16', col) ~= pos.character then
    return {}
  end

  local first, matches = context.completions(line, col)
  local result = {}
  for _, token in ipairs(matches) do
    result[#result + 1] = {
      label = token,
      insertTextFormat = 1,
      textEdit = {
        newText = token,
        range = {
          start = { line = pos.line, character = vim.str_utfindex(line, 'utf-16', first - 1) },
          ['end'] = pos,
        },
      },
    }
  end
  return result
end

function M.start(buf, source, ready)
  local origin = vim.uv.hrtime()
  local issued = {}
  local function transport(dispatch)
    local serial, pending, closed = 0, {}, false
    local function terminate()
      if not closed then
        closed = true
        pending = {}
        vim.schedule(function()
          dispatch.on_exit(0, 0)
        end)
      end
    end

    local function request(method, params, reply, notify_reply)
      if closed then
        return false
      end
      serial = serial + 1
      local id = serial
      pending[id] = true
      vim.schedule(function()
        if closed then
          return
        end
        local cancelled = not pending[id]
        pending[id] = nil
        if notify_reply then
          notify_reply(id)
        end
        if cancelled then
          reply({ code = -32800, message = 'Request cancelled' })
        elseif method == 'initialize' then
          reply(nil, {
            capabilities = {
              positionEncoding = 'utf-16',
              completionProvider = { triggerCharacters = { '@' }, resolveProvider = true },
            },
          })
        elseif method == 'textDocument/completion' then
          local matches = items(buf, params)
          for _, item in ipairs(matches) do
            issued[item.label] = true
            item.data = { origin = origin, token = item.label }
          end
          reply(nil, matches)
        elseif method == 'completionItem/resolve' then
          local data = params.data
          if
            vim.api.nvim_buf_is_loaded(buf)
            and type(data) == 'table'
            and data.origin == origin
            and issued[data.token]
            and data.token == params.label
          then
            local ok, value = pcall(context.resolve, source, data.token)
            if ok and value then
              params.documentation = { kind = 'plaintext', value = value }
            end
          end
          reply(nil, params)
        elseif method == 'shutdown' then
          reply(nil, vim.NIL)
        else
          reply({ code = -32601, message = 'Unknown method' })
        end
      end)
      return true, id
    end

    return {
      request = request,
      notify = function(method, params)
        if method == '$/cancelRequest' then
          pending[params.id] = nil
        elseif method == 'exit' then
          terminate()
        end
        return true
      end,
      is_closing = function()
        return closed
      end,
      terminate = terminate,
    }
  end

  return vim.lsp.start({ name = 'pi-references', cmd = transport, on_attach = ready }, {
    bufnr = buf,
    reuse_client = function()
      return false
    end,
    silent = true,
  })
end

return M
