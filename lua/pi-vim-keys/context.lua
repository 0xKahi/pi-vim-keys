local M = {}

---Capture before opening the input; never copy source contents.
function M.capture(cwd)
  local mode = vim.api.nvim_get_mode().mode
  local cursor = vim.api.nvim_win_get_cursor(0)
  local context = {
    cwd = vim.fs.normalize(cwd),
    bufnr = vim.api.nvim_get_current_buf(),
    mode = mode,
    cursor = cursor,
  }
  local visual_mode = mode:sub(1, 1)
  if visual_mode == 'v' or visual_mode == 'V' or visual_mode == '\22' then
    local anchor = vim.fn.getpos('v')[2]
    context.span = { math.min(anchor, cursor[1]), math.max(anchor, cursor[1]) }
  end
  return context
end

local function source(context)
  if not vim.api.nvim_buf_is_valid(context.bufnr) or not vim.api.nvim_buf_is_loaded(context.bufnr) then
    return nil, 'The source buffer is no longer available'
  end
  return context.bufnr
end

local function path(context, bufnr)
  local name = vim.api.nvim_buf_get_name(bufnr)
  if name == '' or vim.bo[bufnr].buftype ~= '' then
    return nil, 'The source buffer has no file location'
  end
  name = vim.fs.normalize(name)
  local prefix = context.cwd == '/' and '/' or context.cwd:gsub('/+$', '') .. '/'
  if name:sub(1, #prefix) == prefix then
    return name:sub(#prefix + 1)
  end
  return name
end

local function location(name, first, last)
  return name .. ':' .. first .. (last ~= first and '-' .. last or '')
end

local resolvers = {}

resolvers.buffer = function(context)
  local bufnr, err = source(context)
  if not bufnr then
    return nil, err
  end
  return path(context, bufnr)
end

resolvers.this = function(context)
  local name, err = resolvers.buffer(context)
  if not name then
    return nil, err
  end
  local first = context.span and context.span[1] or context.cursor[1]
  local last = context.span and context.span[2] or first
  if last > vim.api.nvim_buf_line_count(context.bufnr) then
    return nil, 'The captured source location is no longer available'
  end
  return location(name, first, last)
end

resolvers.buffers = function(context)
  local buffers = vim.api.nvim_list_bufs()
  table.sort(buffers)
  local paths, seen = {}, {}
  for _, bufnr in ipairs(buffers) do
    if vim.bo[bufnr].buflisted then
      local name = path(context, bufnr)
      if name and not seen[name] then
        paths[#paths + 1] = name
        seen[name] = true
      end
    end
  end
  return #paths > 0 and table.concat(paths, '\n') or '(no files)'
end

resolvers.diagnostics = function(context)
  local bufnr, err = source(context)
  if not bufnr then
    return nil, err
  end
  if context.span and context.span[2] > vim.api.nvim_buf_line_count(bufnr) then
    return nil, 'The captured source location is no longer available'
  end
  local diagnostics = {}
  for _, diagnostic in ipairs(vim.diagnostic.get(bufnr)) do
    local first = diagnostic.lnum + 1
    local last = math.max(diagnostic.end_lnum or diagnostic.lnum, diagnostic.lnum) + 1
    if not context.span or (first <= context.span[2] and last >= context.span[1]) then
      diagnostics[#diagnostics + 1] = diagnostic
    end
  end
  table.sort(diagnostics, function(a, b)
    if a.lnum ~= b.lnum then
      return a.lnum < b.lnum
    end
    if (a.col or 0) ~= (b.col or 0) then
      return (a.col or 0) < (b.col or 0)
    end
    return a.message < b.message
  end)
  if #diagnostics == 0 then
    return '(no diagnostics)'
  end
  local name, path_err = path(context, bufnr)
  if not name then
    return nil, path_err
  end
  local lines = {}
  for _, diagnostic in ipairs(diagnostics) do
    -- Keep diagnostic data inert, including terminal controls and token-looking text.
    local message = diagnostic.message:gsub('[%z\1-\31\127]', ' '):gsub('\194[\128-\159]', ' ')
    local last = math.max(diagnostic.end_lnum or diagnostic.lnum, diagnostic.lnum) + 1
    lines[#lines + 1] = location(name, diagnostic.lnum + 1, last) .. ': ' .. message
  end
  return table.concat(lines, '\n')
end

local function standalone(text, first, after)
  local before = first > 1 and text:sub(first - 1, first - 1) or ''
  local following = text:sub(after, after)
  local domain = following == '.' and text:sub(after + 1, after + 1):match('[%w_]')
  return not (before:match('[%w_@.+/%-]') or following:match('[%w_@/%-]') or domain)
end

local reference = '()@([%w_]+)()'

function M.highlight(text)
  local spans = {}
  for first, token, after in text:gmatch(reference) do
    if resolvers[token] and standalone(text, first, after) then
      spans[#spans + 1] = { first - 1, after - 1, 'PiVimKeysReference' }
    end
  end
  return spans
end

---Return a one-based byte column and matching references at the insert cursor.
---@return integer? first, string[] matches
function M.completions(text, col)
  local first, prefix = text:sub(1, col):match('()@([%w_]*)$')
  if not first or not standalone(text, first, col + 1) then
    return nil, {}
  end
  local matches = {}
  for token in pairs(resolvers) do
    if vim.startswith(token, prefix) then
      matches[#matches + 1] = '@' .. token
    end
  end
  table.sort(matches)
  return first, matches
end

---Expand standalone known tokens once, resolving each kind only when requested.
function M.resolve(context, text)
  local cache, failure = {}, nil
  local expanded = text:gsub(reference, function(first, token, after)
    if not resolvers[token] or not standalone(text, first, after) then
      return '@' .. token
    end
    if cache[token] == nil and not failure then
      local value, err = resolvers[token](context)
      cache[token] = value
      failure = err
    end
    return cache[token] or ('@' .. token)
  end)
  if failure then
    return nil, failure
  end
  return expanded
end

return M
