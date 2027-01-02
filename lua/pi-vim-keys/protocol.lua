local M = { limit = 256 * 1024 }

local function positive(n)
  return type(n) == 'number' and n > 0 and n <= 9007199254740991 and n % 1 == 0
end

local function validate(m)
  assert(type(m) == 'table')
  if m.type == 'hello' then
    assert(vim.tbl_count(m) == 5 and m.version == 3 and m.generation == 1 and m.role == 'pi')
    assert(type(m.block) == 'string' and m.block:match('^block:[%w_%-]+$'))
  elseif m.type == 'generation' then
    assert(vim.tbl_count(m) == 2 and positive(m.generation))
  else
    assert(positive(m.id))
    assert(
      (m.type == 'accepted' and vim.tbl_count(m) == 2)
        or (m.type == 'rejected' and vim.tbl_count(m) == 3 and type(m.reason) == 'string')
    )
  end
  return m
end

function M.decoder(receive)
  local partial = ''
  return function(chunk)
    local data = partial .. chunk
    local start = 1
    while true do
      local last = data:find('\n', start, true)
      assert((last or #data + 1) - start <= M.limit, 'Frame too large')
      if not last then
        partial = data:sub(start)
        return
      end
      receive(validate(vim.json.decode(data:sub(start, last - 1))))
      start = last + 1
    end
  end
end

return M
