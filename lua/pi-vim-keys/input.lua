local pair = require('pi-vim-keys.pair')
local context = require('pi-vim-keys.context')
local M = {}
local active, recovery
local pending = false

local function warn(message)
  vim.notify(message, vim.log.levels.WARN)
end

local function candidates()
  return context.completions(vim.api.nvim_get_current_line(), vim.api.nvim_win_get_cursor(0)[2])
end

-- Snacks maps Tab to user completion when the popup is closed.
function M.complete(findstart)
  if not active or active.buf ~= vim.api.nvim_get_current_buf() or active.blink then
    return findstart == 1 and -3 or {}
  end
  local first, matches = candidates()
  if findstart == 1 then
    return first and first - 1 or -3
  end
  return matches
end

-- Probe blink only after setup, in the prompt buffer (including lazy InsertEnter).
local function frontend()
  local blink = package.loaded['blink.cmp']
  if
    blink
    and package.loaded['blink.cmp.completion']
    and blink.is_menu_visible
    and blink.select_and_accept
    and require('blink.cmp.config').enabled()
    and require('blink.cmp.sources.lib').get_enabled_providers('default').lsp
  then
    return blink
  end
end

local function stop(request)
  local client = request.id and vim.lsp.get_client_by_id(request.id)
  request.id, request.blink, request.finished = nil, nil, true
  if client and not client:is_stopped() then
    client:stop(true)
  end
end

local function setup_completion(win, request, source)
  if request.buf then
    return
  end
  request.buf = win.buf
  local function activate()
    if active ~= request or request.finished or request.id or vim.api.nvim_get_current_buf() ~= win.buf then
      return
    end
    local ok, blink = pcall(frontend)
    if not ok or not blink then
      return
    end
    local started, id = pcall(require('pi-vim-keys.completion').start, win.buf, source, function(client)
      if active == request and request.id == client.id and vim.api.nvim_buf_is_loaded(request.buf) then
        local eligible, current = pcall(vim.api.nvim_buf_call, request.buf, frontend)
        if eligible and current == blink and vim.fn.pumvisible() == 0 then
          request.blink = blink
        else
          stop(request)
        end
      end
    end)
    if not started or not id then
      return stop(request)
    end
    request.id = id
    vim.defer_fn(function()
      if request.id == id and not request.blink then
        stop(request)
      end
    end, 500)
  end
  vim.api.nvim_create_autocmd('InsertEnter', { buffer = win.buf, callback = vim.schedule_wrap(activate) })
  vim.api.nvim_create_autocmd('LspDetach', {
    buffer = win.buf,
    callback = function(event)
      if request.id == event.data.client_id then
        stop(request)
      end
    end,
  })
  vim.api.nvim_create_autocmd('BufWipeout', {
    buffer = win.buf,
    callback = function()
      stop(request)
      -- Snacks schedules confirmation before closing its window.
      vim.schedule(function()
        if active == request then
          active = nil
        end
      end)
    end,
  })
  vim.schedule(activate)
  -- Snacks reapplies its buffer options when the prompt resizes.
  win.opts.bo.completefunc = "v:lua.require'pi-vim-keys.input'.complete"
  vim.bo[win.buf].completefunc = win.opts.bo.completefunc
  local completed
  vim.api.nvim_create_autocmd('CompleteDone', {
    buffer = win.buf,
    callback = function()
      if active ~= request or request.blink then
        return
      end
      completed = vim.api.nvim_get_current_line()
    end,
  })
  vim.api.nvim_create_autocmd('TextChangedI', {
    buffer = win.buf,
    callback = function()
      if active ~= request or request.blink then
        return
      end
      -- Accepting or dismissing the menu can itself fire TextChangedI.
      local previous = completed
      completed = nil
      if previous == vim.api.nvim_get_current_line() then
        return
      end
      local first, matches = candidates()
      if first and #matches > 0 then
        vim.fn.complete(first, matches)
      end
    end,
  })
end

function M.toggle(initial)
  if pending then
    return warn('Waiting for Pi acknowledgement')
  end
  if active then
    local window = active.window
    stop(active)
    active = nil
    recovery = nil
    if window and window.valid and window:valid() then
      window:close()
    end
    return
  end
  local available, input = pcall(function()
    local snacks = require('snacks')
    if snacks.config and snacks.config.input and snacks.config.input.enabled == false then
      return nil
    end
    return snacks.input
  end)
  if not available or not input or not vim.is_callable(input) then
    return warn('Cannot open Snacks input; install and enable snacks.nvim input')
  end
  local peer = pair.ensure()
  if not peer then
    return
  end
  local source = context.capture(peer.cwd)
  local request = {}
  active = request
  local function confirm(text)
    if active ~= request then
      return
    end
    stop(request)
    active = nil
    recovery = nil
    if not text or vim.trim(text) == '' then
      return
    end
    local function finish(err)
      pending = false
      if err then
        recovery = text
        warn(err .. '. Reopen input to recover your text')
      end
    end
    local resolved, err = context.resolve(source, text)
    if not resolved then
      return finish(err)
    end
    pending = true
    local sent, send_err = pcall(pair.send, peer, resolved, finish)
    if not sent then
      finish(tostring(send_err))
    end
  end
  local ok, window = pcall(function()
    vim.api.nvim_set_hl(0, 'PiVimKeysReference', { default = true, link = 'Special' })
    return input({
      prompt = 'Add to Pi draft',
      default = recovery or initial,
      highlight = context.highlight,
      win = {
        relative = 'cursor',
        row = -3,
        col = 0,
        title_pos = 'left',
        bo = { completeopt = 'menuone,noinsert,noselect' },
        on_buf = function(win)
          setup_completion(win, request, source)
        end,
        actions = {
          pi_accept = function()
            if request.blink and request.blink.is_menu_visible() then
              request.blink.select_and_accept()
              return true
            end
          end,
        },
        keys = {
          i_esc = { '<esc>', 'cancel', mode = 'i' },
          i_cr = { '<cr>', { 'pi_accept', 'cmp_accept', 'confirm' }, mode = { 'i', 'n' }, expr = true },
        },
      },
    }, confirm)
  end)
  if not ok or not window then
    stop(request)
    active = nil
    return warn('Cannot open Snacks input; install and enable snacks.nvim input')
  end
  request.window = window
end
return M
