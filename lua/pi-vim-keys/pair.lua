local protocol = require('pi-vim-keys.protocol')
local uv = vim.uv
local M = {}
local current
local uncertain = 'Delivery uncertain; check the Pi draft before manually retrying'

local function warn(message)
  vim.notify(message, vim.log.levels.WARN)
end

local function stop(timer)
  if timer and not timer:is_closing() then
    timer:stop()
    timer:close()
  end
end

local function cleanup(pair)
  stop(pair.timer)
  if pair.server and not pair.server:is_closing() then
    pair.server:close()
    pair.server = nil
  end
  if pair.dir then
    uv.fs_unlink(pair.dir .. '/s')
    uv.fs_rmdir(pair.dir)
    pair.dir = nil
  end
end

local function close(pair, message)
  if current ~= pair then
    return
  end
  current = nil
  cleanup(pair)
  if pair.job and not pair.job:is_closing() then
    pair.job:kill(15)
  end
  if pair.socket and not pair.socket:is_closing() then
    pair.socket:close()
  end
  if pair.pending then
    stop(pair.pending.timer)
    if pair.pending.timer then
      pair.pending.done(message and (message .. '. ' .. uncertain) or uncertain)
    else
      pair.pending.done(message or 'Pi disconnected before sending')
    end
  elseif message then
    warn(message)
  end
end

local function write(pair, frame)
  local ok = pair.socket:write(
    frame .. '\n',
    vim.schedule_wrap(function(err)
      if err then
        close(pair, 'Pi connection failed')
      end
    end)
  )
  if not ok then
    close(pair, 'Pi connection failed')
  end
end

-- A prompt confirmed during startup belongs only to this pairing attempt.
local function flush(pair)
  local pending = pair.pending
  if not pending or not pair.peer then
    return
  end
  pending.timer = vim.defer_fn(function()
    if pair.pending == pending then
      close(pair)
    end
  end, 5000)
  write(pair, pending.frame)
end

local function start_read(pair)
  local function hello()
    write(pair, vim.json.encode({ type = 'hello', role = 'nvim', version = 3, block = pair.block }))
  end
  local read = protocol.decoder(function(message)
    assert(current == pair)
    if not pair.peer then
      assert(message.type == 'hello' and message.block ~= pair.block)
      assert(pair.invited or message.block == pair.expected)
      pair.peer = message.block
      cleanup(pair)
      if not pair.invited then
        hello()
      end
      if current == pair then
        flush(pair)
      end
      return
    end
    if message.type == 'generation' then
      assert(message.generation > pair.generation)
      pair.generation = message.generation
      return
    end
    local pending = pair.pending
    assert(pending and pending.timer and pending.id == message.id)
    pair.pending = nil
    stop(pending.timer)
    pending.done(message.reason)
  end)
  if pair.invited then
    hello()
  end
  pair.socket:read_start(vim.schedule_wrap(function(err, chunk)
    if current ~= pair then
      return
    end
    if err or not chunk then
      close(pair, not pair.peer and 'Pi disconnected during pairing' or nil)
    elseif not pcall(read, chunk) then
      close(pair, 'Unexpected Pi frame or pane; check versions of both plugins')
    end
  end))
end

local function rex(pair, args, done)
  if pair.job then
    return
  end
  local dir = vim.env.REX_BIN_DIR
  local binary = dir and dir ~= '' and vim.fs.joinpath(dir, 'rex')
  table.insert(args, 1, binary and vim.fn.executable(binary) == 1 and binary or 'rex')
  local ok, job = pcall(
    vim.system,
    args,
    { timeout = 15000 },
    vim.schedule_wrap(function(result)
      if current == pair then
        pair.job = nil
        done(result.code == 0 and result.stdout or nil)
      end
    end)
  )
  if ok then
    pair.job = job
  else
    done(nil)
  end
end

local function listen(pair, background)
  pair.dir = assert(uv.fs_mkdtemp('/tmp/pi-vim-XXXXXX'))
  local address = pair.dir .. '/s'
  pair.server = assert(uv.new_pipe(false))
  assert(pair.server:bind(address))
  assert(pair.server:listen(
    1,
    vim.schedule_wrap(function(err)
      if current ~= pair or not pair.server then
        return
      end
      if err then
        return close(pair, 'Pi listener failed')
      end
      local socket = assert(uv.new_pipe(false))
      if not pair.server:accept(socket) or pair.socket then
        socket:close()
        return
      end
      pair.socket = socket
      if pair.expected then
        start_read(pair)
      end
    end)
  ))
  rex(pair, {
    'split',
    '-b',
    pair.block,
    '--split=' .. require('pi-vim-keys.config').pane,
    '-c',
    pair.cwd,
    '--env',
    'PI_VIM_KEYS_SOCKET=' .. address,
    '--json',
    background and '--focus=false' or '--focus=true',
    '--',
    'pi',
  }, function(output)
    local ok, id = pcall(function()
      return vim.json.decode(output).block_ids[1]
    end)
    if not ok or type(id) ~= 'string' or id == '' then
      return close(pair, 'Cannot launch Pi; check Rex and pi')
    end
    pair.expected = id
    if pair.socket then
      start_read(pair)
    end
  end)
end

function M.open(invitation, timeout, background)
  if current then
    if not background and current.peer then
      rex(current, { 'focus', current.peer }, function(output)
        if not output then
          warn('Cannot focus Pi in Rex')
        end
      end)
    end
    return
  end
  if not vim.env.REX_BLOCK or vim.env.REX_BLOCK == '' then
    return warn('Open Neovim inside Rex to pair with Pi')
  end
  local pair = { block = vim.env.REX_BLOCK, cwd = vim.fn.getcwd(), invited = invitation, id = 0, generation = 1 }
  current = pair
  pair.timer = vim.defer_fn(function()
    if not pair.peer then
      close(pair, 'Pi pairing timed out')
    end
  end, timeout or 15000)
  local ok = pcall(function()
    if not invitation then
      return listen(pair, background)
    end
    pair.socket = assert(uv.new_pipe(false))
    assert(pair.socket:connect(
      invitation,
      vim.schedule_wrap(function(err)
        if current ~= pair then
          return
        end
        if err then
          return close(pair, 'Cannot connect to Pi')
        end
        start_read(pair)
      end)
    ))
  end)
  if not ok then
    close(pair, 'Cannot set up Pi socket')
  end
end

function M.ensure()
  if not current then
    M.open(nil, nil, true)
  end
  return current
end

function M.connected()
  return current and current.peer and current
end

function M.send(pair, text, done)
  if not pair or pair ~= current then
    return done('Pi disconnected')
  end
  if pair.pending then
    return done('Waiting for Pi acknowledgement')
  end
  pair.id = pair.id + 1
  local ok, frame = pcall(vim.json.encode, { type = 'append', generation = pair.generation, id = pair.id, text = text })
  if not ok then
    return done('Cannot encode prompt')
  end
  if #frame > protocol.limit then
    return done('Prompt exceeds 256 KiB frame limit')
  end
  pair.pending = { id = pair.id, done = done, frame = frame }
  flush(pair)
end

function M.dispose()
  if current then
    close(current)
  end
end

vim.api.nvim_create_autocmd('VimLeavePre', {
  group = vim.api.nvim_create_augroup('PiVimKeysPair', { clear = true }),
  callback = M.dispose,
})
return M
