local protocol = require('pi-vim-keys.protocol')
for _, fixture in ipairs(vim.json.decode(table.concat(vim.fn.readfile('test/nvim/frames.json')))) do
  local count = 0
  local read = protocol.decoder(function()
    count = count + 1
  end)
  local ok = pcall(function()
    for _, chunk in ipairs(fixture.nvimChunks or fixture.chunks) do
      read(chunk:gsub('ROLE', 'pi'):rep(fixture['repeat'] or 1))
    end
  end)
  assert(ok == (fixture.count ~= nil) and count == (fixture.count or 0))
end
