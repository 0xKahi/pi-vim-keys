vim.opt.runtimepath:prepend(vim.fn.getcwd())
vim.env.PI_VIM_KEYS_SOCKET = ''
assert(require('pi-vim-keys'))
assert(not vim.env.PI_VIM_KEYS_SOCKET)
assert(not package.loaded.snacks and not package.loaded['pi-vim-keys.pair'])
for _, file in ipairs(vim.fn.glob('test/nvim/*_test.lua', false, true)) do
  dofile(file)
end
