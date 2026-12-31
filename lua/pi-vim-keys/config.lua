local M = { pane = 'right' }

function M.setup(opts)
  opts = opts or {}
  assert(type(opts) == 'table', 'pi-vim-keys: options must be a table')
  local pane = opts.pane
  if pane == nil then
    pane = 'right'
  end
  assert(pane == 'left' or pane == 'right', "pi-vim-keys: pane must be 'left' or 'right'")
  M.pane = pane
end

return M
