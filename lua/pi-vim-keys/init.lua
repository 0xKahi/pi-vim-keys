local M = {}

---@param opts? { pane?: 'left'|'right' }
function M.setup(opts)
  require('pi-vim-keys.config').setup(opts)
end

local invitation = vim.env.PI_VIM_KEYS_SOCKET
vim.env.PI_VIM_KEYS_SOCKET = nil
if invitation and invitation ~= '' then
  require('pi-vim-keys.pair').open(invitation)
end

function M.open()
  require('pi-vim-keys.pair').open()
end

---@param initial? string Initial prompt text, e.g. '@this ' for a visual selection.
function M.input(initial)
  require('pi-vim-keys.input').toggle(initial)
end

return M
